import {
  TREATMENT_LABEL, adjustScientific, buildCollection, classify, cleanName, isActivePlant, nextNumber, normalizeName, plantName, resolveGenus, type CollectionPlant,
} from "../shared/collection.ts";
import { OpError, validateOp, UUID_RE, type Op, type OpResult, type PlantFields } from "../shared/ops.ts";
import type { Entity, Location, OpRecord, Photo, Plant, PlantEvent, Profile, Substrate, WishlistItem } from "../shared/types.ts";
import { applyAtomic, isApplied, loadRecords, type BulkItem } from "./bulk.ts";
import type { AppEnv } from "./env.ts";
import { HttpError, json, logEvent, readJson } from "./http.ts";

// Collection operations engine (see shared/ops.ts). One request = one operation = one atomic write that also
// stores the operation record (entity "op": audit trail, AI action history, undo data). The result returned to
// the client describes ONLY what was written; a failure writes nothing.

const ENTITIES_RESTORE = new Set<Entity>(["plant", "event", "location", "photo", "wishlist", "substrate"]);
const EDITABLE_EVENTS = new Set(["watering", "fertilizing", "pest_treatment", "treatment_started", "note"]);

interface World {
  plants: Plant[];
  locations: Location[];
  substrates: Substrate[];
  wishlist: WishlistItem[];
  profile: Profile | null;
}

async function loadWorld(db: D1Database, userId: string): Promise<World> {
  const rows = (await db.prepare(`SELECT entity, data FROM user_records WHERE user_id = ? AND entity IN ('plant', 'location', 'substrate', 'wishlist', 'profile')`)
    .bind(userId).all<{ entity: string; data: string }>()).results;
  const w: World = { plants: [], locations: [], substrates: [], wishlist: [], profile: null };
  for (const r of rows) {
    const d = JSON.parse(r.data);
    if (r.entity === "plant") w.plants.push(d);
    else if (r.entity === "location") w.locations.push(d);
    else if (r.entity === "substrate") w.substrates.push(d);
    else if (r.entity === "wishlist") w.wishlist.push(d);
    else if (r.entity === "profile" && d.id === "me") w.profile = d;
  }
  return w;
}

class Plan {
  items: BulkItem[] = [];
  created: { entity: Entity; id: string }[] = [];
  changed: { entity: Entity; id: string; before: Record<string, unknown>; after: Record<string, unknown> }[] = [];
  plantIds = new Set<string>();
  private n = 0;
  constructor(public opId: string, public now: string, public source: "manual" | "ai") {}
  newId(tag: string) { return `${this.opId}-${tag}${this.n++}`; }
  create(entity: Entity, id: string, data: Record<string, unknown>) {
    this.items.push({ entity, id, patch: { ...data, id, createdAt: data.createdAt ?? this.now }, mutationId: `${this.opId}:${this.items.length}` });
    this.created.push({ entity, id });
  }
  /** Patch of an existing record; only fields that really change are written and remembered for undo. */
  update(entity: Entity, cur: Record<string, unknown> & { id: string }, patch: Record<string, unknown>) {
    const before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (JSON.stringify(cur[k] ?? null) === JSON.stringify(v ?? null)) continue;
      before[k] = cur[k] ?? null; after[k] = v;
    }
    if (!Object.keys(after).length) return false;
    this.items.push({ entity, id: cur.id, patch: after, mutationId: `${this.opId}:${this.items.length}` });
    this.changed.push({ entity, id: cur.id, before, after });
    Object.assign(cur, after);
    return true;
  }
  event(plantId: string, type: string, occurredAt: string, payload: Record<string, unknown>) {
    const id = this.newId("e");
    this.create("event", id, { plantId, type, occurredAt, precision: "exact", payload, source: this.source === "ai" ? "ai_confirmed" : "user", inJournal: true, inHistory: true });
    this.plantIds.add(plantId);
    return id;
  }
}

const dayToIso = (d: string | null | undefined) => (d ? `${d}T12:00:00.000Z` : null);

function activeById(w: World, ids: string[]): Plant[] {
  const map = new Map(w.plants.filter(isActivePlant).map((p) => [p.id, p]));
  const out = ids.map((id) => map.get(id));
  if (out.some((p) => !p)) throw new OpError(ids.length === 1 ? "plant_not_found" : "plants_not_found");
  return out as Plant[];
}
/** Resolves `locationName` to an existing location (same normalised name) or creates it in this operation. */
function resolveLocationName(plan: Plan, w: World, f: PlantFields): PlantFields {
  if (!f.locationName) return f;
  const { locationName, ...rest } = f;
  let l = w.locations.find((x) => !x.deletedAt && normalizeName(x.name) === normalizeName(locationName));
  if (!l) {
    l = { id: plan.newId("l"), name: cleanName(locationName), kind: "indoor", createdAt: plan.now } as Location;
    plan.create("location", l.id, { name: l.name, kind: "indoor" });
    w.locations.push(l);
  }
  return { ...rest, locationId: l.id };
}
function checkLocation(w: World, id: string | null | undefined) {
  if (id && !w.locations.some((l) => l.id === id && !l.deletedAt)) throw new OpError("location_not_found");
}
const locName = (w: World, id: unknown) => (id ? w.locations.find((l) => l.id === id)?.name ?? "מיקום שנמחק" : "ללא מיקום");

function plantRecordFromFields(f: PlantFields, number: number, now: string): Record<string, unknown> {
  const typeName = cleanName(f.typeName);
  const variety = cleanName(f.variety ?? "");
  return {
    status: "plant", typeName, variety, genus: resolveGenus(typeName, f.scientificName), commonName: cleanName(`${typeName} ${variety}`), scientificName: f.scientificName ?? "", speciesId: f.speciesId ?? null,
    ordinal: number, nickname: f.nickname ?? null, acquiredAt: dayToIso(f.purchaseDate), acquiredPrecision: f.purchaseDate ? "day" : "unknown",
    purchasePrice: f.purchasePrice ?? null, store: f.store ?? null, locationId: f.locationId ?? null, potDiameterCm: f.potDiameterCm ?? null,
    substrate: f.substrate ?? null, note: f.note ?? null, mainPhotoId: f.mainPhotoId ?? null, favorite: false, archivedAt: null, createdAt: now,
  };
}

function createPlant(plan: Plan, w: World, fields: PlantFields): Plant {
  const f = resolveLocationName(plan, w, fields);
  checkLocation(w, f.locationId);
  const draft = { typeName: f.typeName, variety: f.variety ?? "", scientificName: f.scientificName ?? "", commonName: "", genus: resolveGenus(f.typeName, f.scientificName) } as Plant;
  const c = classify(draft);
  const number = nextNumber(w.plants.filter(isActivePlant), c.varietyKey);
  const id = plan.newId("p");
  const rec = { ...plantRecordFromFields(f, number, plan.now), id } as unknown as Plant;
  plan.create("plant", id, rec as unknown as Record<string, unknown>);
  w.plants.push(rec);
  plan.plantIds.add(id);
  plan.event(id, "plant_created", plan.now, {});
  return rec;
}

/** Applies explicitly chosen fields to plants; journals location/pot/substrate/classification changes. */
function updatePlants(plan: Plan, w: World, plants: Plant[], fields: PlantFields) {
  const set = resolveLocationName(plan, w, fields);
  if ("locationId" in set) checkLocation(w, set.locationId);
  const classChange = "typeName" in set || "variety" in set || "scientificName" in set;
  for (const p of plants) {
    const before = classify(p);
    const beforeName = plantName(before, buildCollection(w.plants).find((i) => i.plant.id === p.id)?.number ?? 1);
    const patch: Record<string, unknown> = {};
    if ("typeName" in set) patch.typeName = cleanName(set.typeName);
    if ("variety" in set) patch.variety = cleanName(set.variety ?? "");
    if ("scientificName" in set) patch.scientificName = set.scientificName ?? "";
    if ("speciesId" in set) patch.speciesId = set.speciesId ?? null;
    if (classChange) {
      // Older records without explicit fields: freeze the CURRENT classification first, then apply the change.
      const t = (patch.typeName as string | undefined) ?? (p.typeName ?? before.typeLabel);
      const v = (patch.variety as string | undefined) ?? (p.variety ?? before.varietyLabel);
      patch.typeName = t; patch.variety = v;
      patch.commonName = cleanName(`${t} ${v}`);
      // The genus follows the TYPE: a changed type name/scientific name re-resolves it, a variety-only change keeps it.
      patch.genus = "typeName" in set || "scientificName" in set ? resolveGenus(t, (patch.scientificName as string | undefined) ?? p.scientificName) : (p.genus ?? before.genus);
      if (!("scientificName" in set) && p.scientificName) {
        patch.scientificName = adjustScientific(p.scientificName, patch.genus as string | null, "variety" in set ? v : undefined);
      }
      const after = classify({ ...p, ...patch } as Plant);
      if (after.varietyKey !== before.varietyKey) patch.ordinal = nextNumber(w.plants.filter((x) => isActivePlant(x) && x.id !== p.id), after.varietyKey);
    }
    if ("nickname" in set) patch.nickname = set.nickname ?? null;
    if ("purchaseDate" in set) { patch.acquiredAt = dayToIso(set.purchaseDate); patch.acquiredPrecision = set.purchaseDate ? "day" : "unknown"; }
    if ("purchasePrice" in set) patch.purchasePrice = set.purchasePrice ?? null;
    if ("store" in set) patch.store = set.store ?? null;
    if ("locationId" in set) patch.locationId = set.locationId ?? null;
    if ("potDiameterCm" in set) patch.potDiameterCm = set.potDiameterCm ?? null;
    if ("substrate" in set) patch.substrate = set.substrate ?? null;
    if ("note" in set) patch.note = set.note ?? null;
    if ("mainPhotoId" in set) patch.mainPhotoId = set.mainPhotoId ?? null;
    const old = { locationId: p.locationId ?? null, potDiameterCm: p.potDiameterCm ?? null, substrate: p.substrate ?? null };
    if (!plan.update("plant", p as unknown as Record<string, unknown> & { id: string }, patch)) continue;
    plan.plantIds.add(p.id);
    if ("locationId" in patch && (patch.locationId ?? null) !== old.locationId) plan.event(p.id, "location_changed", plan.now, { from: old.locationId, to: patch.locationId ?? null, fromName: locName(w, old.locationId), toName: locName(w, patch.locationId) });
    if ("potDiameterCm" in patch && (patch.potDiameterCm ?? null) !== old.potDiameterCm) plan.event(p.id, "pot_changed", plan.now, { from: old.potDiameterCm, to: patch.potDiameterCm ?? null });
    if ("substrate" in patch && (patch.substrate ?? null) !== old.substrate) plan.event(p.id, "substrate_changed", plan.now, { from: old.substrate, to: patch.substrate ?? null });
    if (classChange) {
      const after = classify(p);
      if (after.varietyKey !== before.varietyKey || after.typeLabel !== before.typeLabel || after.varietyLabel !== before.varietyLabel) {
        const num = buildCollection(w.plants).find((i) => i.plant.id === p.id)?.number ?? 1;
        plan.event(p.id, "type_changed", plan.now, { from: beforeName, to: plantName(after, num) });
      }
    }
  }
}

async function loadOne<T>(db: D1Database, userId: string, entity: string, id: string): Promise<T | null> {
  const r = await db.prepare(`SELECT data FROM user_records WHERE user_id = ? AND entity = ? AND id = ?`).bind(userId, entity, id).first<{ data: string }>();
  return r ? (JSON.parse(r.data) as T) : null;
}

const s = (n: number, one: string, many: string) => (n === 1 ? one : `${many.replace("{n}", String(n))}`);

/** Plans an operation against the user's current records. Throws OpError (nothing written) when invalid. */
async function planOp(db: D1Database, userId: string, op: Op, plan: Plan): Promise<string> {
  const w = await loadWorld(db, userId);
  const now = plan.now;
  switch (op.kind) {
    case "plant.create": {
      const p = createPlant(plan, w, op.fields);
      return `${plantName(classify(p), p.ordinal)} נוסף לאוסף`;
    }
    case "plant.update": {
      const plants = activeById(w, op.plantIds);
      if ("mainPhotoId" in op.set && op.set.mainPhotoId) {
        const ph = await loadOne<Photo>(db, userId, "photo", op.set.mainPhotoId);
        if (!ph || ph.deletedAt || plants.length !== 1 || ph.plantId !== plants[0].id) throw new OpError("photo_not_found");
      }
      updatePlants(plan, w, plants, op.set);
      const n = plan.plantIds.size;
      return n ? s(n, "פרטי הצמח עודכנו", "עודכנו {n} צמחים") : "לא היה מה לשנות";
    }
    case "plant.delete": {
      const plants = activeById(w, op.plantIds);
      for (const p of plants) { plan.update("plant", p as never, { deletedAt: now }); plan.plantIds.add(p.id); }
      return s(plants.length, "הצמח נמחק מהאוסף", "{n} צמחים נמחקו מהאוסף");
    }
    case "treatment.log": {
      const plants = op.target === "all" ? w.plants.filter(isActivePlant) : activeById(w, op.target);
      if (!plants.length) throw new OpError("no_plants");
      const at = op.at ?? now;
      const type = op.treatment === "pest" ? "pest_treatment" : op.treatment;
      const payload: Record<string, unknown> = { opId: plan.opId };
      if (op.product) payload.product = op.product;
      if (op.notes) payload.notes = op.notes;
      for (const p of plants) plan.event(p.id, type, at, payload);
      return `${TREATMENT_LABEL[op.treatment]} תועד${op.treatment === "watering" ? "ה" : ""} ל־${plants.length === 1 ? "צמח אחד" : `${plants.length} צמחים`}`;
    }
    case "event.update":
    case "event.delete": {
      const e = await loadOne<PlantEvent>(db, userId, "event", op.eventId);
      if (!e || e.deletedAt) throw new OpError("event_not_found");
      if (!w.plants.some((p) => p.id === e.plantId && !p.deletedAt)) throw new OpError("event_not_found");
      if (!EDITABLE_EVENTS.has(e.type)) throw new OpError("event_not_editable");
      plan.plantIds.add(e.plantId);
      if (op.kind === "event.delete") { plan.update("event", e as never, { deletedAt: now }); return "הרשומה נמחקה מהיומן"; }
      const patch: Record<string, unknown> = {};
      if (op.set.occurredAt) patch.occurredAt = op.set.occurredAt;
      const payload = { ...(e.payload ?? {}) };
      if ("product" in op.set) { if (op.set.product) payload.product = op.set.product; else delete payload.product; }
      if ("notes" in op.set) { if (op.set.notes) payload.notes = op.set.notes; else delete payload.notes; }
      if ("text" in op.set) { if (e.type !== "note") throw new OpError("event_not_editable"); payload.text = op.set.text; }
      patch.payload = payload;
      plan.update("event", e as never, patch);
      return "הרשומה ביומן עודכנה";
    }
    case "note.add": {
      activeById(w, [op.plantId]);
      plan.event(op.plantId, "note", op.at ?? now, { text: op.text });
      return "הרשומה נוספה ליומן";
    }
    case "wishlist.create": {
      const id = plan.newId("w");
      plan.create("wishlist", id, { typeName: op.fields.typeName, variety: op.fields.variety ?? null, scientificName: op.fields.scientificName ?? null, speciesId: op.fields.speciesId ?? null, estimatedPrice: op.fields.estimatedPrice ?? null, photoId: op.fields.photoId ?? null, purchasedAt: null });
      return "נוסף לרשימת המשאלות";
    }
    case "wishlist.update":
    case "wishlist.delete": {
      const item = w.wishlist.find((x) => x.id === op.id && !x.deletedAt && !x.purchasedAt);
      if (!item) throw new OpError("wishlist_not_found");
      if (op.kind === "wishlist.delete") { plan.update("wishlist", item as never, { deletedAt: now }); return "הוסר מרשימת המשאלות"; }
      plan.update("wishlist", item as never, { ...op.set });
      return "הפריט עודכן";
    }
    case "wishlist.transfer": {
      const item = w.wishlist.find((x) => x.id === op.wishlistId && !x.deletedAt);
      if (!item) throw new OpError("wishlist_not_found");
      if (item.purchasedAt) throw new OpError("already_transferred");
      const fields = { ...op.fields };
      let photo: Photo | null = null;
      if (op.usePhoto && item.photoId) {
        photo = await loadOne<Photo>(db, userId, "photo", item.photoId);
        if (photo && !photo.deletedAt) fields.mainPhotoId = photo.id;
      }
      const p = createPlant(plan, w, fields);
      if (photo && !photo.deletedAt) plan.update("photo", photo as never, { plantId: p.id, wishlistId: null });
      plan.update("wishlist", item as never, { purchasedAt: now, plantId: p.id });
      return `${plantName(classify(p), p.ordinal)} נוסף לאוסף מרשימת המשאלות`;
    }
    case "location.create": {
      if (w.locations.some((l) => !l.deletedAt && normalizeName(l.name) === normalizeName(op.name))) throw new OpError("duplicate_name");
      plan.create("location", plan.newId("l"), { name: cleanName(op.name), kind: "indoor" });
      return `המיקום "${cleanName(op.name)}" נוצר`;
    }
    case "location.rename": {
      const l = w.locations.find((x) => x.id === op.id && !x.deletedAt);
      if (!l) throw new OpError("location_not_found");
      if (w.locations.some((x) => x.id !== l.id && !x.deletedAt && normalizeName(x.name) === normalizeName(op.name))) throw new OpError("duplicate_name");
      plan.update("location", l as never, { name: cleanName(op.name) });
      return "שם המיקום עודכן";
    }
    case "location.delete": {
      const l = w.locations.find((x) => x.id === op.id && !x.deletedAt);
      if (!l) throw new OpError("location_not_found");
      const affected = w.plants.filter((p) => isActivePlant(p) && p.locationId === l.id);
      updatePlants(plan, w, affected, { locationId: null });
      plan.update("location", l as never, { deletedAt: now });
      return affected.length ? `המיקום נמחק; ${affected.length === 1 ? "צמח אחד עבר" : `${affected.length} צמחים עברו`} ל"ללא מיקום"` : "המיקום נמחק";
    }
    case "substrate.create": {
      if (w.substrates.some((x) => !x.deletedAt && normalizeName(x.name) === normalizeName(op.name))) throw new OpError("duplicate_name");
      plan.create("substrate", plan.newId("s"), { name: cleanName(op.name) });
      return "המצע נוסף";
    }
    case "substrate.rename": {
      const sub = w.substrates.find((x) => x.id === op.id && !x.deletedAt);
      if (!sub) throw new OpError("not_found");
      const oldKey = normalizeName(sub.name);
      plan.update("substrate", sub as never, { name: cleanName(op.name) });
      // A rename corrects the NAME: plants using it follow (no journal entry — nothing changed in the pot).
      for (const p of w.plants.filter((x) => isActivePlant(x) && normalizeName(x.substrate) === oldKey)) { plan.update("plant", p as never, { substrate: cleanName(op.name) }); plan.plantIds.add(p.id); }
      return "שם המצע עודכן";
    }
    case "substrate.delete": {
      const sub = w.substrates.find((x) => x.id === op.id && !x.deletedAt);
      if (!sub) throw new OpError("not_found");
      plan.update("substrate", sub as never, { deletedAt: now }); // plants keep what is written on them
      return "המצע הוסר מהרשימה";
    }
    case "type.rename":
    case "variety.rename": {
      const items = buildCollection(w.plants).filter((i) => (op.kind === "type.rename" ? i.c.typeKey === op.typeKey : i.c.varietyKey === op.varietyKey));
      if (!items.length) throw new OpError("plants_not_found");
      for (const i of items) {
        const t = op.kind === "type.rename" ? cleanName(op.name) : (i.plant.typeName ?? i.c.typeLabel);
        const v = op.kind === "variety.rename" ? cleanName(op.name) : (i.plant.variety ?? i.c.varietyLabel);
        // The grouping key is kept: the known genus stays on every plant of the type, whatever the new display name.
        if (plan.update("plant", i.plant as never, { typeName: t, variety: v, genus: i.plant.genus ?? i.c.genus ?? null, commonName: cleanName(`${t} ${v}`) })) plan.plantIds.add(i.plant.id);
      }
      return op.kind === "type.rename" ? "שם הסוג עודכן" : "שם הזן עודכן";
    }
    case "representative.set": {
      if (op.photoId) {
        const ph = await loadOne<Photo>(db, userId, "photo", op.photoId);
        const groupIds = new Set(buildCollection(w.plants).filter((i) => (op.scope === "type" ? i.c.typeKey === op.key : i.c.varietyKey === op.key)).map((i) => i.plant.id));
        if (!ph || ph.deletedAt || !ph.plantId || !groupIds.has(ph.plantId)) throw new OpError("photo_not_found");
      }
      const profile = (w.profile ?? { id: "me" }) as Profile & { id: string };
      const reps = { types: { ...(profile.representatives?.types ?? {}) }, varieties: { ...(profile.representatives?.varieties ?? {}) } };
      const bucket = op.scope === "type" ? reps.types : reps.varieties;
      if (op.photoId) bucket[op.key] = op.photoId; else delete bucket[op.key];
      if (w.profile) plan.update("profile", profile as never, { representatives: reps });
      else plan.create("profile", "me", { representatives: reps, onboardingDone: true, pets: [], interests: [], places: [], help: {}, onboardingStep: 1 });
      return "התמונה המייצגת נשמרה";
    }
    case "data.restore": {
      // Additive restore: only records that do not exist for THIS user are created; nothing existing is overwritten.
      const wanted = op.records.filter((r) => ENTITIES_RESTORE.has(r.entity as Entity));
      const existing = await loadRecords(db, userId, wanted.map((r) => ({ entity: r.entity, id: r.id })));
      let n = 0;
      for (const r of wanted) {
        if (existing.has(`${r.entity}|${r.id}`)) continue;
        const { _rev: _r, user_id: _u, userId: _u2, ...data } = r.data as Record<string, unknown>;
        plan.create(r.entity as Entity, r.id, { ...data, id: r.id });
        if (r.entity === "plant") plan.plantIds.add(r.id);
        n++;
      }
      return n ? `שוחזרו ${n} רשומות חסרות (רשומות קיימות לא שונו)` : "כל הרשומות בגיבוי כבר קיימות — לא שונה דבר";
    }
    case "undo": {
      const target = await loadOne<OpRecord>(db, userId, "op", op.opId);
      if (!target) throw new OpError("op_not_found");
      if (target.status === "undone") throw new OpError("already_undone");
      if (!target.undo || target.kind === "undo" || target.kind === "data.restore") throw new OpError("not_undoable");
      const keys = [...target.undo.created, ...target.undo.changed].map((x) => ({ entity: x.entity, id: x.id }));
      const cur = await loadRecords(db, userId, keys);
      for (const c of target.undo.created) {
        const r = cur.get(`${c.entity}|${c.id}`);
        if (r && !r.data.deletedAt) { plan.update(c.entity, { ...r.data, id: c.id } as never, { deletedAt: now }); if (c.entity === "plant") plan.plantIds.add(c.id); }
        if (r && c.entity === "event") plan.plantIds.add(String(r.data.plantId));
      }
      for (const c of target.undo.changed) {
        const r = cur.get(`${c.entity}|${c.id}`);
        if (!r) continue;
        // Only fields still holding the value this operation wrote are restored (later edits are respected).
        const restore = Object.fromEntries(Object.entries(c.before).filter(([k]) => JSON.stringify(r.data[k] ?? null) === JSON.stringify(c.after[k] ?? null)));
        if (Object.keys(restore).length) plan.update(c.entity, { ...r.data, id: c.id } as never, restore);
        if (c.entity === "plant") plan.plantIds.add(c.id);
        if (c.entity === "event" && r.data.plantId) plan.plantIds.add(String(r.data.plantId));
      }
      plan.update("op", target as never, { status: "undone", undoneAt: now, undoneBy: plan.opId });
      return `בוטל: ${target.summary}`;
    }
  }
}

export interface ExecuteOptions { source: "manual" | "ai"; request?: string | null }

/** Executes one validated operation for one user. Idempotent per opId. */
export async function executeOp(db: D1Database, userId: string, opId: string, op: Op, opts: ExecuteOptions): Promise<OpResult> {
  const marker = `op-${opId}`;
  const stored = async (): Promise<OpResult> => {
    const r = await loadOne<OpRecord>(db, userId, "op", opId);
    if (!r) throw new OpError("op_not_found");
    return { opId, kind: r.kind as Op["kind"], status: r.status, summary: r.summary, affected: r.affected, plantIds: r.plantIds, created: r.undo?.created ?? [], duplicate: true, undoable: Boolean(r.undo) && r.status === "done" && r.kind !== "undo" && r.kind !== "data.restore" };
  };
  if (await isApplied(db, userId, marker)) return stored();
  const now = new Date().toISOString();
  const plan = new Plan(opId, now, opts.source);
  const summary = await planOp(db, userId, op, plan);
  const undoable = op.kind !== "undo" && op.kind !== "data.restore";
  const affected = { plants: plan.plantIds.size, records: plan.items.length };
  const rec: Omit<OpRecord, "id"> = {
    createdAt: now, kind: op.kind, source: opts.source, status: "done", at: now, summary, request: opts.request ?? null, affected,
    plantIds: [...plan.plantIds].slice(0, 2000), undo: undoable ? { created: plan.created, changed: plan.changed } : null,
  };
  plan.items.push({ entity: "op", id: opId, patch: { ...rec, id: opId }, mutationId: `${opId}:op` });
  const wrote = await applyAtomic(db, userId, plan.items, marker);
  if (!wrote) return stored();
  logEvent("ops", { kind: op.kind, source: opts.source, plants: affected.plants, records: affected.records });
  return { opId, kind: op.kind, status: "done", summary, affected, plantIds: rec.plantIds, created: plan.created, duplicate: false, undoable };
}

/** POST /api/v1/ops  { opId, op } — manual operations from the app. */
export async function opsRequest(req: Request, env: AppEnv, userId: string): Promise<Response> {
  const body = await readJson<{ opId?: unknown; op?: unknown }>(req, 6_000_000);
  if (typeof body.opId !== "string" || !UUID_RE.test(body.opId)) throw new HttpError(400, "bad_op_id");
  let op: Op;
  try { op = validateOp(body.op); } catch (e) { if (e instanceof OpError) throw new HttpError(400, e.code); throw e; }
  try {
    return json({ result: await executeOp(env.DB, userId, body.opId, op, { source: "manual" }) });
  } catch (e) {
    if (e instanceof OpError) throw new HttpError(e.code.endsWith("_not_found") || e.code === "not_found" ? 404 : 422, e.code);
    throw e;
  }
}

export type { CollectionPlant };
