// Leafling 2.0 operations engine + collection assistant, against the REAL Worker (Miniflare/workerd, local D1).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCollection, lastTreatments } from "../src/shared/collection.ts";
import type { Plant, PlantEvent } from "../src/shared/types.ts";
import { Client, OWNER_EMAIL, mut, startWorker, type Harness } from "./helpers/worker.ts";

let h: Harness, A: Client, B: Client;
const uuid = () => crypto.randomUUID();
const op = (c: Client, o: Record<string, unknown>, opId = uuid()) =>
  c.req("/api/v1/ops", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ opId, op: o }) });
const okOp = async (c: Client, o: Record<string, unknown>, opId = uuid()) => {
  const r = await op(c, o, opId);
  const body = await r.json() as { result: { opId: string; summary: string; affected: { plants: number; records: number }; created: { entity: string; id: string }[]; plantIds: string[]; duplicate: boolean; undoable: boolean }; error?: string };
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(body)}`);
  return body.result;
};
const records = async (c: Client) => {
  const all = await c.pullAll();
  const by = (e: string) => all.filter((r) => r.entity === e).map((r) => r.data);
  return { plants: by("plant") as unknown as Plant[], events: by("event") as unknown as PlantEvent[], ops: by("op"), wishlist: by("wishlist"), locations: by("location"), all };
};
const live = <T extends { deletedAt?: unknown }>(xs: T[]) => xs.filter((x) => !x.deletedAt);

beforeAll(async () => {
  h = await startWorker({ anthropicKey: true });
  A = await Client.signIn(h, { sub: "a0000000-0000-4000-8000-000000000001", email: OWNER_EMAIL });
  B = await Client.signIn(h, { sub: "b0000000-0000-4000-8000-000000000002", email: "b@example.test" });
  // Legacy-shaped records of A, written through normal sync (as the old app did): 2 active plants + archived seedling/rooting.
  const r = await A.push([
    mut("plant", "old-1", { id: "old-1", createdAt: "2026-05-01T00:00:00Z", commonName: "אלוקזיה 'רג'אל שילדס'", scientificName: "Alocasia 'Regal Shields'", speciesId: null, ordinal: 1, status: "plant" }),
    mut("plant", "old-2", { id: "old-2", createdAt: "2026-06-01T00:00:00Z", commonName: "אלוקזיה 'מגן מלכותי'", scientificName: "Alocasia 'Regal Shields'", speciesId: null, ordinal: 2, status: "plant" }),
    mut("plant", "seed-1", { id: "seed-1", createdAt: "2026-06-01T00:00:00Z", commonName: "שמיר", scientificName: "Anethum graveolens", ordinal: 1, status: "seedling" }),
    mut("plant", "root-1", { id: "root-1", createdAt: "2026-06-01T00:00:00Z", commonName: "פוטוס", scientificName: "Epipremnum aureum", ordinal: 1, status: "rooting" }),
  ]);
  expect(r.status).toBe(200);
  await B.push([mut("plant", "b-1", { id: "b-1", createdAt: "2026-06-01T00:00:00Z", typeName: "פילודנדרון", variety: "Birkin", commonName: "פילודנדרון Birkin", scientificName: "", ordinal: 1, status: "plant" })]);
}, 120_000);
afterAll(async () => { await h?.mf.dispose(); });

describe("plants: create, number, edit, classification, delete, undo", () => {
  let frydek1 = "", frydek2 = "";
  it("creates plants with server-assigned, collision-free numbers and a journal entry", async () => {
    const a = await okOp(A, { kind: "plant.create", fields: { typeName: "אלוקסיה", variety: "Frydek", purchasePrice: 120, purchaseDate: "2026-09-01", store: "משתלה", locationName: "סלון", potDiameterCm: 12, substrate: "אדמה" } });
    const b = await okOp(A, { kind: "plant.create", fields: { typeName: "אלוקזיה", variety: "frydek ", purchasePrice: 0 } }); // same variety, other spelling
    frydek1 = a.created.find((x) => x.entity === "plant")!.id; frydek2 = b.created.find((x) => x.entity === "plant")!.id;
    const { plants, events, locations } = await records(A);
    const p1 = plants.find((p) => p.id === frydek1)!, p2 = plants.find((p) => p.id === frydek2)!;
    expect([p1.ordinal, p2.ordinal]).toEqual([1, 2]);
    expect(p2.purchasePrice).toBe(0); // real zero, not unknown
    expect(p1.locationId).toBe(locations.find((l) => l.name === "סלון")!.id); // location created in the same op
    expect(events.filter((e) => e.type === "plant_created" && [frydek1, frydek2].includes(e.plantId))).toHaveLength(2);
    const names = buildCollection(plants).filter((i) => [frydek1, frydek2].includes(i.plant.id)).map((i) => i.name);
    expect(names).toEqual(expect.arrayContaining(["אלוקסיה Frydek 1", "אלוקזיה frydek 2"].map((n) => n.replace("אלוקזיה frydek", "אלוקזיה frydek"))));
    expect(new Set(buildCollection(plants).map((i) => i.name)).size).toBe(buildCollection(plants).length);
  });
  it("edits only the explicitly set fields; journals location/pot/substrate; clear ≠ unchanged", async () => {
    await okOp(A, { kind: "plant.update", plantIds: [frydek1], set: { potDiameterCm: 14, substrate: null, store: "שוק" } });
    const { plants, events } = await records(A);
    const p = plants.find((x) => x.id === frydek1)!;
    expect([p.potDiameterCm, p.substrate, p.store, p.purchasePrice]).toEqual([14, null, "שוק", 120]);
    const mine = events.filter((e) => e.plantId === frydek1).map((e) => e.type);
    expect(mine).toEqual(expect.arrayContaining(["pot_changed", "substrate_changed"]));
    expect(events.find((e) => e.plantId === frydek1 && e.type === "pot_changed")!.payload).toMatchObject({ from: 12, to: 14 });
  });
  it("correcting the variety keeps the identity, journal and gets a free number in the new variety", async () => {
    await okOp(A, { kind: "plant.update", plantIds: [frydek2], set: { variety: "Black Velvet" } });
    const { plants, events } = await records(A);
    const p = plants.find((x) => x.id === frydek2)!;
    expect(p.variety).toBe("Black Velvet");
    expect(p.ordinal).toBe(1);
    expect(events.filter((e) => e.plantId === frydek2).map((e) => e.type)).toEqual(expect.arrayContaining(["plant_created", "type_changed"]));
  });
  it("freezes the derived classification of legacy records when edited", async () => {
    await okOp(A, { kind: "plant.update", plantIds: ["old-2"], set: { nickname: "מגן" } });
    await okOp(A, { kind: "plant.update", plantIds: ["old-1"], set: { variety: "Regal Shields" } });
    const { plants } = await records(A);
    const items = buildCollection(plants);
    expect(items.find((i) => i.plant.id === "old-1")!.c.varietyKey).toBe(items.find((i) => i.plant.id === "old-2")!.c.varietyKey);
    expect(plants.find((p) => p.id === "old-2")!.typeName).toBeUndefined(); // untouched by an unrelated edit
  });
  it("moving a plant to another type regroups it and drops the now-wrong scientific name; id and journal stay", async () => {
    const r = await okOp(A, { kind: "plant.create", fields: { typeName: "אלוקסיה", variety: "Zebrina", scientificName: "Alocasia zebrina" } });
    const id = r.created.find((x) => x.entity === "plant")!.id;
    await okOp(A, { kind: "plant.update", plantIds: [id], set: { typeName: "מונסטרה", variety: "Adansonii" } });
    const { plants, events } = await records(A);
    const it2 = buildCollection(plants).find((i) => i.plant.id === id)!;
    expect(it2.c).toMatchObject({ typeKey: "monstera", varietyLabel: "Adansonii" });
    expect(it2.plant.scientificName).toBe("");
    expect(events.filter((e) => e.plantId === id).map((e) => e.type)).toEqual(expect.arrayContaining(["plant_created", "type_changed"]));
    await okOp(A, { kind: "plant.delete", plantIds: [id] });
  });
  it("delete + undo restores the plant", async () => {
    const d = await okOp(A, { kind: "plant.delete", plantIds: [frydek2] });
    expect((await records(A)).plants.find((p) => p.id === frydek2)!.deletedAt).toBeTruthy();
    const u = await okOp(A, { kind: "undo", opId: d.opId });
    expect(u.summary).toContain("בוטל");
    expect((await records(A)).plants.find((p) => p.id === frydek2)!.deletedAt).toBeNull();
    const again = await op(A, { kind: "undo", opId: d.opId });
    expect(again.status).toBe(422);
    expect(await again.json()).toEqual({ error: "already_undone" });
  });
});

describe("treatments: individual, selected, all; persistence; duplicates; undo", () => {
  it("global treatment covers ALL active plants of the user only (not archived, not other users) and writes one entry per plant", async () => {
    const before = await records(A);
    const active = buildCollection(before.plants).map((i) => i.plant.id);
    const opId = uuid();
    const r = await okOp(A, { kind: "treatment.log", treatment: "watering", target: "all" }, opId);
    expect(r.affected.plants).toBe(active.length);
    const after = await records(A);
    const mine = after.events.filter((e) => e.type === "watering" && (e.payload as { opId?: string }).opId === opId);
    expect(mine.map((e) => e.plantId).sort()).toEqual([...active].sort());
    expect(mine.some((e) => ["seed-1", "root-1"].includes(e.plantId))).toBe(false);
    expect(new Set(mine.map((e) => e.occurredAt)).size).toBe(1); // one consistent action timestamp
    for (const id of active) expect(lastTreatments(after.events.filter((e) => e.plantId === id)).watering).toBe(mine[0].occurredAt);
    // B is untouched.
    expect((await records(B)).events.filter((e) => e.type === "watering")).toHaveLength(0);
    // Repeating the SAME operation (retry / double tap) writes nothing new.
    const again = await okOp(A, { kind: "treatment.log", treatment: "watering", target: "all" }, opId);
    expect(again.duplicate).toBe(true);
    expect((await records(A)).events.filter((e) => (e.payload as { opId?: string }).opId === opId)).toHaveLength(active.length);
    // Undo removes the whole bulk entry.
    await okOp(A, { kind: "undo", opId });
    expect(live((await records(A)).events.filter((e) => (e.payload as { opId?: string }).opId === opId))).toHaveLength(0);
  });
  it("parallel identical requests never duplicate", async () => {
    const opId = uuid();
    const rs = await Promise.all([1, 2, 3].map(() => op(A, { kind: "treatment.log", treatment: "fertilizing", target: ["old-1"] }, opId)));
    expect(rs.every((r) => r.status === 200 || r.status === 409)).toBe(true);
    expect((await records(A)).events.filter((e) => (e.payload as { opId?: string }).opId === opId)).toHaveLength(1);
  });
  it("pest treatment with optional product + notes, retrospective date; edit and delete recalculate the last date", async () => {
    const r = await okOp(A, { kind: "treatment.log", treatment: "pest", target: ["old-1"], at: "2026-10-01", product: "שמן נים", notes: "גב העלים" });
    const evId = r.created.find((x) => x.entity === "event")!.id;
    let { events } = await records(A);
    const e = events.find((x) => x.id === evId)!;
    expect(e).toMatchObject({ type: "pest_treatment", plantId: "old-1", payload: { product: "שמן נים", notes: "גב העלים" } });
    expect(e.occurredAt.slice(0, 10)).toBe("2026-10-01");
    await okOp(A, { kind: "event.update", eventId: evId, set: { occurredAt: "2026-10-03T09:30:00Z", product: null } });
    ({ events } = await records(A));
    expect(lastTreatments(events.filter((x) => x.plantId === "old-1")).pest).toBe("2026-10-03T09:30:00.000Z");
    expect((events.find((x) => x.id === evId)!.payload as Record<string, unknown>).product).toBeUndefined();
    await okOp(A, { kind: "event.delete", eventId: evId });
    ({ events } = await records(A));
    expect(lastTreatments(events.filter((x) => x.plantId === "old-1")).pest).toBeNull();
  });
  it("a simple pest treatment needs no details", async () => {
    const r = await okOp(A, { kind: "treatment.log", treatment: "pest", target: ["old-2"] });
    expect(r.affected.plants).toBe(1);
  });
  it("100+ plants in ONE atomic write (stays within the per-request query limit)", async () => {
    const big = await Client.signIn(h, { sub: "c0000000-0000-4000-8000-000000000003", email: "big@example.test" });
    for (let i = 0; i < 120; i += 8) await big.push(Array.from({ length: 8 }, (_, j) => mut("plant", `bp${i + j}`, { id: `bp${i + j}`, createdAt: "2026-01-01T00:00:00Z", typeName: "הויה", variety: `v${(i + j) % 5}`, commonName: "", scientificName: "", ordinal: 0, status: "plant" })));
    const r = await okOp(big, { kind: "treatment.log", treatment: "watering", target: "all" });
    expect(r.affected.plants).toBe(120);
    expect((await records(big)).events.filter((e) => e.type === "watering")).toHaveLength(120);
  });
});

describe("wishlist, locations, substrates, names", () => {
  it("transfer: creates the plant and closes the item only together; a second transfer is refused", async () => {
    const w = await okOp(A, { kind: "wishlist.create", fields: { typeName: "פילודנדרון", variety: "Pink Princess", estimatedPrice: 300 } });
    const wid = w.created[0].id;
    const bad = await op(A, { kind: "wishlist.transfer", wishlistId: wid, fields: { typeName: "פילודנדרון", variety: "Pink Princess", locationId: "nope" } });
    expect(bad.status).toBe(404);
    expect((await records(A)).wishlist.find((x) => x.id === wid)!.purchasedAt).toBeNull(); // still on the wishlist
    const t = await okOp(A, { kind: "wishlist.transfer", wishlistId: wid, fields: { typeName: "פילודנדרון", variety: "Pink Princess", purchasePrice: 280 } });
    const pid = t.created.find((x) => x.entity === "plant")!.id;
    const recs = await records(A);
    expect(recs.wishlist.find((x) => x.id === wid)).toMatchObject({ plantId: pid });
    expect(recs.plants.find((p) => p.id === pid)).toMatchObject({ purchasePrice: 280, ordinal: 1 });
    const twice = await op(A, { kind: "wishlist.transfer", wishlistId: wid, fields: { typeName: "x" } });
    expect(await twice.json()).toEqual({ error: "already_transferred" });
    expect(buildCollection(recs.plants).filter((i) => i.c.varietyLabel === "Pink Princess")).toHaveLength(1);
  });
  it("deleting a location keeps its plants (now without location) and journals the move", async () => {
    const { locations, plants } = await records(A);
    const salon = locations.find((l) => l.name === "סלון")!;
    const inSalon = plants.filter((p) => p.locationId === salon.id && !p.deletedAt).map((p) => p.id);
    expect(inSalon.length).toBeGreaterThan(0);
    await okOp(A, { kind: "location.delete", id: salon.id });
    const after = await records(A);
    for (const id of inSalon) {
      const p = after.plants.find((x) => x.id === id)!;
      expect(p.deletedAt ?? null).toBeNull();
      expect(p.locationId).toBeNull();
    }
    expect(after.events.some((e) => inSalon.includes(e.plantId) && e.type === "location_changed" && (e.payload as { to: unknown }).to === null)).toBe(true);
  });
  it("type rename keeps every plant and its records", async () => {
    if (process.env.DBG) console.log(JSON.stringify(buildCollection((await records(A)).plants).map((i) => [i.plant.id, i.c.typeKey, i.plant.deletedAt ?? null, i.plant.typeName ?? null])));
    await okOp(A, { kind: "type.rename", typeKey: "alocasia", name: "אלוקסיות" });
    const items = buildCollection((await records(A)).plants).filter((i) => i.c.typeKey === "alocasia");
    expect(items.length).toBeGreaterThan(2);
    expect(new Set(items.map((i) => i.c.typeLabel))).toEqual(new Set(["אלוקסיות"]));
  });
  it("validation: unknown fields, bad values and empty changes are refused; nothing written", async () => {
    for (const o of [
      { kind: "plant.update", plantIds: ["old-1"], set: { purchasePrice: -1 } },
      { kind: "plant.update", plantIds: ["old-1"], set: { owner: "x" } },
      { kind: "plant.update", plantIds: ["old-1"], set: {} },
      { kind: "plant.create", fields: { variety: "no type" } },
      { kind: "treatment.log", treatment: "pruning", target: "all" },
      { kind: "treatment.log", treatment: "watering", target: ["old-1"], at: "2099-01-01" },
      { kind: "sql", query: "DROP TABLE user_records" },
    ]) expect((await op(A, o)).status, JSON.stringify(o)).toBe(400);
    expect((await A.req("/api/v1/ops", { method: "POST", body: JSON.stringify({ opId: "x", op: { kind: "undo", opId: "y" } }) })).status).toBe(400);
  });
  it("archived seedling/rooting records cannot be targeted", async () => {
    expect((await op(A, { kind: "treatment.log", treatment: "watering", target: ["seed-1"] })).status).toBe(404);
    expect((await op(A, { kind: "plant.update", plantIds: ["root-1"], set: { store: "x" } })).status).toBe(404);
    const { plants } = await records(A);
    expect(plants.find((p) => p.id === "seed-1")).toMatchObject({ status: "seedling" }); // preserved, untouched
  });
});

describe("isolation", () => {
  it("B cannot change, treat, delete, undo or transfer A's records — same answer as 'not found'", async () => {
    const aOps = (await records(A)).ops as { id: string }[];
    for (const o of [
      { kind: "plant.update", plantIds: ["old-1"], set: { purchasePrice: 1 } },
      { kind: "treatment.log", treatment: "watering", target: ["old-1"] },
      { kind: "plant.delete", plantIds: ["old-1"] },
      { kind: "note.add", plantId: "old-1", text: "x" },
      { kind: "undo", opId: aOps[0].id },
    ]) expect((await op(B, o)).status, o.kind).toBe(404);
    const r = await okOp(B, { kind: "treatment.log", treatment: "watering", target: "all" });
    expect(r.plantIds).toEqual(["b-1"]);
    expect((await records(A)).plants.find((p) => p.id === "old-1")!.purchasePrice).toBeUndefined();
  });
  it("op records are server-only (cannot be forged through sync)", async () => {
    expect((await B.push([mut("op", "fake", { kind: "x" })])).status).toBe(400);
    expect((await B.push([mut("message", "fake", { text: "x" })])).status).toBe(400);
  });
});

describe("assistant: grounded answers, confirmation, real execution", () => {
  const ask = async (c: Client, text: string, context: Record<string, unknown> = {}, hidePrices = false) => {
    const messageId = uuid();
    const r = await c.req("/api/v1/assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messageId, text, context, hidePrices, tz: "Asia/Jerusalem" }) });
    const body = await r.json() as { answerId: string; proposalId: string | null; error?: string };
    if (!r.ok) throw new Error(JSON.stringify(body));
    const msg = (await c.pullAll()).find((x) => x.id === body.answerId)!.data as { text: string; proposal: Record<string, unknown> | null };
    return { ...body, msg };
  };
  const confirm = (c: Client, answerId: string, proposalId: string, decision = "confirm") =>
    c.req("/api/v1/assistant/confirm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messageId: answerId, proposalId, decision }) });

  it("read questions are answered from the user's own snapshot (no archived plants, no other users)", async () => {
    let system = "";
    h.assistant = (_p, s) => { system = s; return { reply: "יש לך 4 צמחי אלוקסיה.", action: null }; };
    const r = await ask(A, "כמה אלוקסיות יש לי?");
    expect(r.proposalId).toBeNull();
    expect(r.msg.text).toBe("יש לך 4 צמחי אלוקסיה.");
    expect(system).toContain("Regal Shields");
    expect(system).not.toContain("שמיר"); // archived seedling
    expect(system).not.toContain("Birkin"); // B's plant
  });
  it("hidden prices are not sent to the model and are masked in the answer", async () => {
    let system = "";
    h.assistant = (_p, s) => { system = s; return { reply: "שילמת 120 ₪ על הצמח.", action: null }; };
    const r = await ask(A, "כמה שילמתי?", {}, true);
    expect(system).not.toMatch(/\| 120 \|/);
    expect(system).toContain("המחירים מוסתרים");
    expect(r.msg.text).toBe("שילמת ••• על הצמח.");
  });
  it("a mutation is only a proposal until confirmed; confirm executes the stored op; re-confirm is idempotent", async () => {
    let system = "";
    h.assistant = (_p, s) => { system = s; return { reply: "לתעד השקיה לכל הצמחים?", action: { kind: "treatment", plants: [], all_plants: true, treatment: "watering", at: null, product: null, notes: null, set: [], fields: { typeName: null, variety: null, scientificName: null, nickname: null, purchaseDate: null, purchasePrice: null, store: null, location: null, potDiameterCm: null, substrate: null, note: null }, event: null, text: null, wishlist: null, use_wishlist_photo: false, location_name: null } }; };
    const before = (await records(A)).events.filter((e) => e.type === "watering" && !e.deletedAt).length;
    const r = await ask(A, "השקיתי הכל");
    expect(system).toContain("P1");
    const active = buildCollection((await records(A)).plants).length;
    expect(r.msg.proposal).toMatchObject({ status: "pending", count: active });
    expect((await records(A)).events.filter((e) => e.type === "watering" && !e.deletedAt).length).toBe(before); // nothing yet
    const c1 = await confirm(A, r.answerId, r.proposalId!);
    const p1 = (await c1.json() as { proposal: { status: string; result: { plants: number } } }).proposal;
    expect(p1).toMatchObject({ status: "done", result: { plants: active } });
    const after = (await records(A)).events.filter((e) => e.type === "watering" && !e.deletedAt).length;
    expect(after - before).toBe(active); // real journal records exist — never a success claim without them
    await confirm(A, r.answerId, r.proposalId!);
    expect((await records(A)).events.filter((e) => e.type === "watering" && !e.deletedAt).length).toBe(after);
    const opRec = (await records(A)).ops.find((o) => (o as { id: string }).id === r.proposalId) as { source: string; request: string; status: string };
    expect(opRec).toMatchObject({ source: "ai", request: "השקיתי הכל", status: "done" }); // AI action history
  });
  it("context-aware edit of the plant on screen; cancel writes nothing; stale cards cannot be confirmed", async () => {
    h.assistant = (p, s) => {
      const key = s.match(/המשתמשת צופה עכשיו בצמח (P\d+)/)![1];
      return { reply: "לשנות את המחיר ל־150 ₪?", action: { kind: "plant_update", plants: [key], all_plants: false, treatment: null, at: null, product: null, notes: null, set: ["purchasePrice"], fields: { typeName: null, variety: null, scientificName: null, nickname: null, purchaseDate: null, purchasePrice: 150, store: null, location: null, potDiameterCm: null, substrate: null, note: null }, event: null, text: null, wishlist: null, use_wishlist_photo: false, location_name: null } };
    };
    const first = await ask(A, "תשנה את המחיר שלו ל־150 שקל", { screen: "plant", plantId: "old-1" });
    expect(first.msg.proposal).toMatchObject({ count: 1, details: [["מחיר רכישה", expect.stringContaining("150")]] });
    const cancel = await confirm(A, first.answerId, first.proposalId!, "cancel");
    expect((await cancel.json() as { proposal: { status: string } }).proposal.status).toBe("cancelled");
    expect((await records(A)).plants.find((p) => p.id === "old-1")!.purchasePrice).toBeUndefined();
    const second = await ask(A, "תשנה את המחיר שלו ל־150 שקל", { screen: "plant", plantId: "old-1" });
    const third = await ask(A, "תשנה את המחיר שלו ל־150 שקל", { screen: "plant", plantId: "old-1" });
    expect((await confirm(A, second.answerId, second.proposalId!)).status).toBe(409); // superseded by a newer card
    expect((await confirm(A, third.answerId, third.proposalId!)).status).toBe(200);
    expect((await records(A)).plants.find((p) => p.id === "old-1")!.purchasePrice).toBe(150);
  });
  it("unresolvable targets give a question, not a proposal; obsolete care tools do not exist", async () => {
    h.assistant = { reply: "בוצע", action: { kind: "plant_delete", plants: ["P999"], all_plants: false, treatment: null, at: null, product: null, notes: null, set: [], fields: { typeName: null, variety: null, scientificName: null, nickname: null, purchaseDate: null, purchasePrice: null, store: null, location: null, potDiameterCm: null, substrate: null, note: null }, event: null, text: null, wishlist: null, use_wishlist_photo: false, location_name: null } };
    const r = await ask(A, "תמחקי את זה");
    expect(r.proposalId).toBeNull();
    expect(r.msg.text).toContain("לא הצלחתי לזהות");
    for (const path of ["/api/v1/ai", "/api/v1/chat", "/api/v1/actions/execute"]) expect((await A.req(path, { method: "POST", body: "{}" })).status).toBe(404);
  });
  it("B can't confirm A's card or see A's conversation", async () => {
    h.assistant = { reply: "x", action: null };
    const a = await ask(A, "שלום");
    expect((await confirm(B, a.answerId, crypto.randomUUID())).status).toBe(404);
    expect((await B.pullAll()).some((r) => r.entity === "message")).toBe(false);
  });
  it("same message id never produces a second answer", async () => {
    h.assistant = { reply: "תשובה", action: null };
    const messageId = uuid();
    const send = () => A.req("/api/v1/assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messageId, text: "שאלה", tz: "Asia/Jerusalem" }) });
    await send(); const n = h.anthropic.length; await send();
    expect(h.anthropic.length).toBe(n);
  });
});
