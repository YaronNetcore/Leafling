import type { Entity, Mutation } from "../shared/types.ts";
import { HttpError, logEvent } from "./http.ts";
import { planBatch, type StoredRecord } from "./merge.ts";

// Atomic, idempotent server write of ANY number of record patches for ONE user (collection operations).
// - All rows go through json_each(...) so a write is always 4 SQL statements in ONE D1 batch (one transaction),
//   whatever the number of plants — within the Free plan's query limit, and all-or-nothing.
// - Idempotent: every patch has a mutation id derived from the operation id; a repeated operation finds its
//   marker row and writes nothing (the caller returns the stored result).
// - Same record store, revisions and pull as client sync, so the result reaches every device of the user.
// - OWNERSHIP: `userId` comes only from the verified identity; every statement is bound to it.

export interface BulkItem { entity: Entity; id: string; patch: Record<string, unknown>; mutationId: string }

export async function isApplied(db: D1Database, userId: string, mutationId: string): Promise<boolean> {
  const r = await db.prepare(`SELECT 1 AS x FROM user_mutations WHERE user_id = ? AND mutation_id = ?`).bind(userId, mutationId).first();
  return Boolean(r);
}

export async function loadRecords(db: D1Database, userId: string, keys: { entity: string; id: string }[]): Promise<Map<string, StoredRecord>> {
  const out = new Map<string, StoredRecord>();
  if (!keys.length) return out;
  const rows = (await db.prepare(
    `SELECT entity, id, data, field_revs, rev FROM user_records WHERE user_id = ?1 AND (entity || '|' || id) IN (SELECT value FROM json_each(?2))`,
  ).bind(userId, JSON.stringify([...new Set(keys.map((k) => `${k.entity}|${k.id}`))])).all<{ entity: string; id: string; data: string; field_revs: string; rev: number }>()).results;
  for (const r of rows) out.set(`${r.entity}|${r.id}`, { data: JSON.parse(r.data), fieldRevs: JSON.parse(r.field_revs), rev: r.rev });
  return out;
}

/** Writes all items atomically. Returns false when `markerId` was already applied (nothing written). */
export async function applyAtomic(db: D1Database, userId: string, items: BulkItem[], markerId: string): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    if (await isApplied(db, userId, markerId)) return false;
    const now = new Date().toISOString();
    const current = await loadRecords(db, userId, items);
    const maxRow = await db.prepare(`SELECT COALESCE(MAX(seq), 0) AS s FROM user_changes WHERE user_id = ?`).bind(userId).first<{ s: number }>();
    // Server writes win (baseRev above every revision → no conflict records).
    const muts: Mutation[] = items.map((i) => ({ mutationId: i.mutationId, entity: i.entity, recordId: i.id, patch: { ...i.patch, updatedAt: now }, baseRev: 2 ** 31, clientTime: now, deviceId: "server" }));
    const plan = planBatch(muts, current, (maxRow?.s ?? 0) + 1);
    const changes: unknown[] = [], records: unknown[] = [], mutRows: unknown[] = [];
    for (const p of plan) {
      const m = p.mutation;
      if (p.seq == null || !p.next) { mutRows.push([m.mutationId, null, "noop"]); continue; }
      changes.push([p.seq, m.entity, m.recordId, m.mutationId]);
      records.push([m.entity, m.recordId, JSON.stringify(p.next.data), JSON.stringify(p.next.fieldRevs), p.seq]);
      mutRows.push([m.mutationId, p.seq, "applied"]);
    }
    const stmts = [
      db.prepare(`INSERT INTO user_changes (user_id, seq, entity, id, mutation_id, at)
        SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), ?2 FROM json_each(?3)`).bind(userId, now, JSON.stringify(changes)),
      db.prepare(`INSERT INTO user_records (user_id, entity, id, data, field_revs, rev, updated_at, device_id, client_time)
        SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), ?2, 'server', ?2
        FROM json_each(?3) WHERE true
        ON CONFLICT (user_id, entity, id) DO UPDATE SET data = excluded.data, field_revs = excluded.field_revs, rev = excluded.rev, updated_at = excluded.updated_at, device_id = excluded.device_id, client_time = excluded.client_time`).bind(userId, now, JSON.stringify(records)),
      db.prepare(`INSERT INTO user_mutations (user_id, mutation_id, seq, result, at)
        SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), ?2 FROM json_each(?3)`).bind(userId, now, JSON.stringify(mutRows)),
      db.prepare(`INSERT INTO user_mutations (user_id, mutation_id, seq, result, at) VALUES (?1, ?2, NULL, 'op', ?3)`).bind(userId, markerId, now),
    ];
    try {
      await db.batch(stmts);
      return true;
    } catch (e) {
      // A concurrent write took the same revisions (or the same operation ran in parallel): retry with fresh state.
      if (attempt >= 4) { logEvent("ops.write", { outcome: "gave_up", items: items.length }); throw new HttpError(409, "concurrent_write_retry"); }
      await new Promise((r) => setTimeout(r, 15 + attempt * 40));
      void e;
    }
  }
}
