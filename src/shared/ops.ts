import type { TreatmentKind } from "./collection.ts";

// Leafling 2.0 collection operations. Every change to the collection that must be confirmed by the server —
// treatments (single, selected, all), plant create/edit/bulk edit/delete, journal edits, wishlist, locations,
// substrates, classification renames, representative photos, restore, undo — is ONE operation, executed by the
// Worker as one atomic, idempotent write (src/worker/ops.ts). The manual UI and the AI assistant use exactly
// the same operations, so an AI confirmation can never "succeed" without the records existing.
//
// Validation here is strict and runs on the server for every request (the browser is never trusted).

export interface PlantFields {
  typeName?: string;
  variety?: string;
  scientificName?: string | null;
  speciesId?: string | null;
  nickname?: string | null;
  /** YYYY-MM-DD, or null = unknown */
  purchaseDate?: string | null;
  /** ILS; null = unknown (0 is a real price) */
  purchasePrice?: number | null;
  store?: string | null;
  locationId?: string | null;
  /** A location by NAME: an existing one with this name, or a new one created in the same operation. */
  locationName?: string;
  potDiameterCm?: number | null;
  substrate?: string | null;
  note?: string | null;
  mainPhotoId?: string | null;
}
export interface WishFields {
  typeName?: string;
  variety?: string | null;
  scientificName?: string | null;
  speciesId?: string | null;
  estimatedPrice?: number | null;
  photoId?: string | null;
}

export type Op =
  | { kind: "plant.create"; fields: PlantFields }
  | { kind: "plant.update"; plantIds: string[]; set: PlantFields }
  | { kind: "plant.delete"; plantIds: string[] }
  | { kind: "treatment.log"; treatment: TreatmentKind; target: "all" | string[]; at?: string | null; product?: string | null; notes?: string | null }
  | { kind: "event.update"; eventId: string; set: { occurredAt?: string; product?: string | null; notes?: string | null; text?: string } }
  | { kind: "event.delete"; eventId: string }
  | { kind: "note.add"; plantId: string; text: string; at?: string | null }
  | { kind: "wishlist.create"; fields: WishFields }
  | { kind: "wishlist.update"; id: string; set: WishFields }
  | { kind: "wishlist.delete"; id: string }
  | { kind: "wishlist.transfer"; wishlistId: string; fields: PlantFields; usePhoto?: boolean }
  | { kind: "location.create"; name: string }
  | { kind: "location.rename"; id: string; name: string }
  | { kind: "location.delete"; id: string }
  | { kind: "substrate.create"; name: string }
  | { kind: "substrate.rename"; id: string; name: string }
  | { kind: "substrate.delete"; id: string }
  | { kind: "type.rename"; typeKey: string; name: string }
  | { kind: "variety.rename"; varietyKey: string; name: string }
  | { kind: "representative.set"; scope: "type" | "variety"; key: string; photoId: string | null }
  | { kind: "data.restore"; records: { entity: string; id: string; data: Record<string, unknown> }[] }
  | { kind: "undo"; opId: string };

export type OpKind = Op["kind"];
export interface OpResult {
  opId: string;
  kind: OpKind;
  status: "done" | "undone";
  summary: string;
  affected: { plants: number; records: number };
  plantIds: string[];
  created: { entity: string; id: string }[];
  /** true when this exact operation had already been executed (retry / double tap) — nothing written twice. */
  duplicate: boolean;
  undoable: boolean;
}

export class OpError extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}

export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TREATMENTS = new Set(["watering", "fertilizing", "pest"]);
export const MAX_TARGETS = 2000;

const fail = (code: string): never => { throw new OpError(code); };
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const text = (x: unknown, max: number, field: string, allowEmpty = true): string => {
  if (typeof x !== "string") fail(`bad_${field}`);
  const s = (x as string).replace(/\s+/g, " ").trim();
  if (s.length > max || (!allowEmpty && !s)) fail(`bad_${field}`);
  return s;
};
const optText = (x: unknown, max: number, field: string): string | null => (x == null ? null : text(x, max, field) || null);
const id = (x: unknown, field = "id"): string => (typeof x === "string" && ID_RE.test(x) ? x : fail(`bad_${field}`));
const optId = (x: unknown, field: string): string | null => (x == null || x === "" ? null : id(x, field));
const money = (x: unknown, field: string): number | null => {
  if (x == null) return null;
  if (typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > 10_000_000) fail(`bad_${field}`);
  return Math.round((x as number) * 100) / 100;
};
export function isoAt(x: unknown, field = "at"): string | null {
  if (x == null || x === "") return null;
  if (typeof x !== "string") fail(`bad_${field}`);
  const d = new Date(DAY_RE.test(x as string) ? `${x}T12:00:00Z` : (x as string));
  const t = d.getTime();
  if (Number.isNaN(t) || t < Date.UTC(1950, 0, 1) || t > Date.now() + 2 * 86_400_000) fail(`bad_${field}`);
  return d.toISOString();
}
const day = (x: unknown, field: string): string | null => {
  if (x == null || x === "") return null;
  if (typeof x !== "string" || !DAY_RE.test(x)) fail(`bad_${field}`);
  isoAt(x, field);
  return x as string;
};
const ids = (x: unknown, field: string): string[] => {
  if (!Array.isArray(x) || !x.length || x.length > MAX_TARGETS) fail(`bad_${field}`);
  return [...new Set((x as unknown[]).map((v) => id(v, field)))];
};

/** Validates plant fields. Only keys that are PRESENT are returned (absent = leave unchanged). */
export function validatePlantFields(x: unknown, creating = false): PlantFields {
  if (!isObj(x)) fail("bad_fields");
  const f = x as Record<string, unknown>;
  const out: PlantFields = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(f, k);
  if (has("typeName")) out.typeName = text(f.typeName, 60, "type", false);
  if (creating && !out.typeName) fail("type_required");
  if (has("variety")) out.variety = f.variety == null ? "" : text(f.variety, 80, "variety");
  if (has("scientificName")) out.scientificName = optText(f.scientificName, 120, "scientific");
  if (has("speciesId")) out.speciesId = optId(f.speciesId, "species");
  if (has("nickname")) out.nickname = optText(f.nickname, 60, "nickname");
  if (has("purchaseDate")) out.purchaseDate = day(f.purchaseDate, "purchase_date");
  if (has("purchasePrice")) out.purchasePrice = money(f.purchasePrice, "price");
  if (has("store")) out.store = optText(f.store, 80, "store");
  if (has("locationId")) out.locationId = optId(f.locationId, "location");
  if (has("locationName")) { if (has("locationId")) fail("bad_location"); out.locationName = text(f.locationName, 60, "location", false); }
  if (has("potDiameterCm")) {
    const v = f.potDiameterCm;
    if (v != null && (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 500)) fail("bad_pot");
    out.potDiameterCm = v == null ? null : Math.round((v as number) * 10) / 10;
  }
  if (has("substrate")) out.substrate = optText(f.substrate, 80, "substrate");
  if (has("note")) out.note = f.note == null ? null : text(f.note, 4000, "note") || null;
  if (has("mainPhotoId")) out.mainPhotoId = optId(f.mainPhotoId, "photo");
  const known = new Set(["typeName", "variety", "scientificName", "speciesId", "nickname", "purchaseDate", "purchasePrice", "store", "locationId", "locationName", "potDiameterCm", "substrate", "note", "mainPhotoId"]);
  for (const k of Object.keys(f)) if (!known.has(k)) fail("unknown_field");
  return out;
}
export function validateWishFields(x: unknown, creating = false): WishFields {
  if (!isObj(x)) fail("bad_fields");
  const f = x as Record<string, unknown>;
  const has = (k: string) => Object.prototype.hasOwnProperty.call(f, k);
  const out: WishFields = {};
  if (has("typeName")) out.typeName = text(f.typeName, 60, "type", false);
  if (creating && !out.typeName) fail("type_required");
  if (has("variety")) out.variety = optText(f.variety, 80, "variety");
  if (has("scientificName")) out.scientificName = optText(f.scientificName, 120, "scientific");
  if (has("speciesId")) out.speciesId = optId(f.speciesId, "species");
  if (has("estimatedPrice")) out.estimatedPrice = money(f.estimatedPrice, "price");
  if (has("photoId")) out.photoId = optId(f.photoId, "photo");
  const known = new Set(["typeName", "variety", "scientificName", "speciesId", "estimatedPrice", "photoId"]);
  for (const k of Object.keys(f)) if (!known.has(k)) fail("unknown_field");
  return out;
}

/** Strict validation of an operation from the network (manual UI or the AI assistant's confirmed card). */
export function validateOp(x: unknown): Op {
  if (!isObj(x)) fail("bad_op");
  const o = x as Record<string, unknown>;
  switch (o.kind) {
    case "plant.create": return { kind: o.kind, fields: validatePlantFields(o.fields, true) };
    case "plant.update": {
      const set = validatePlantFields(o.set);
      if (!Object.keys(set).length) fail("nothing_to_change");
      return { kind: o.kind, plantIds: ids(o.plantIds, "plants"), set };
    }
    case "plant.delete": return { kind: o.kind, plantIds: ids(o.plantIds, "plants") };
    case "treatment.log": {
      if (!TREATMENTS.has(o.treatment as string)) fail("bad_treatment");
      const target = o.target === "all" ? "all" : ids(o.target, "plants");
      const pest = o.treatment === "pest";
      return { kind: o.kind, treatment: o.treatment as TreatmentKind, target, at: isoAt(o.at), product: pest ? optText(o.product, 120, "product") : null, notes: optText(o.notes, 1000, "notes") };
    }
    case "event.update": {
      if (!isObj(o.set)) fail("bad_fields");
      const s = o.set as Record<string, unknown>;
      const set: { occurredAt?: string; product?: string | null; notes?: string | null; text?: string } = {};
      if ("occurredAt" in s) set.occurredAt = isoAt(s.occurredAt, "at") ?? fail("bad_at");
      if ("product" in s) set.product = optText(s.product, 120, "product");
      if ("notes" in s) set.notes = optText(s.notes, 1000, "notes");
      if ("text" in s) set.text = text(s.text, 4000, "text", false);
      if (!Object.keys(set).length) fail("nothing_to_change");
      return { kind: o.kind, eventId: id(o.eventId, "event"), set };
    }
    case "event.delete": return { kind: o.kind, eventId: id(o.eventId, "event") };
    case "note.add": return { kind: o.kind, plantId: id(o.plantId, "plant"), text: text(o.text, 4000, "text", false), at: isoAt(o.at) };
    case "wishlist.create": return { kind: o.kind, fields: validateWishFields(o.fields, true) };
    case "wishlist.update": {
      const set = validateWishFields(o.set);
      if (!Object.keys(set).length) fail("nothing_to_change");
      return { kind: o.kind, id: id(o.id), set };
    }
    case "wishlist.delete": return { kind: o.kind, id: id(o.id) };
    case "wishlist.transfer": return { kind: o.kind, wishlistId: id(o.wishlistId, "wishlist"), fields: validatePlantFields(o.fields, true), usePhoto: o.usePhoto === true };
    case "location.create": return { kind: o.kind, name: text(o.name, 60, "name", false) };
    case "location.rename": return { kind: o.kind, id: id(o.id), name: text(o.name, 60, "name", false) };
    case "location.delete": return { kind: o.kind, id: id(o.id) };
    case "substrate.create": return { kind: o.kind, name: text(o.name, 80, "name", false) };
    case "substrate.rename": return { kind: o.kind, id: id(o.id), name: text(o.name, 80, "name", false) };
    case "substrate.delete": return { kind: o.kind, id: id(o.id) };
    case "type.rename": return { kind: o.kind, typeKey: text(o.typeKey, 200, "key", false), name: text(o.name, 60, "name", false) };
    case "variety.rename": return { kind: o.kind, varietyKey: text(o.varietyKey, 400, "key", false), name: text(o.name, 80, "name") };
    case "representative.set": {
      if (o.scope !== "type" && o.scope !== "variety") fail("bad_scope");
      return { kind: o.kind, scope: o.scope as "type" | "variety", key: text(o.key, 400, "key", false), photoId: optId(o.photoId, "photo") };
    }
    case "data.restore": {
      if (!Array.isArray(o.records) || o.records.length > 20_000) fail("bad_records");
      const records = (o.records as unknown[]).map((r) => {
        if (!isObj(r) || typeof r.entity !== "string" || !isObj(r.data)) fail("bad_records");
        const rec = r as { entity: string; id: unknown; data: Record<string, unknown> };
        return { entity: rec.entity, id: id(rec.id, "record"), data: rec.data };
      });
      return { kind: o.kind, records };
    }
    case "undo": return { kind: o.kind, opId: id(o.opId, "op") };
    default: return fail("bad_kind");
  }
}

/** Hebrew error messages for operation failures (shown to the user; never generic success). */
export const OP_ERROR_TEXT: Record<string, string> = {
  offline: "אין חיבור לאינטרנט — לא נשמר דבר. אפשר לנסות שוב כשיש חיבור.",
  needs_login: "צריך להתחבר מחדש. לא נשמר דבר.",
  plant_not_found: "הצמח לא נמצא באוסף (אולי נמחק).",
  plants_not_found: "חלק מהצמחים לא נמצאו באוסף — לא נשמר דבר.",
  location_not_found: "המיקום לא נמצא.",
  wishlist_not_found: "הפריט לא נמצא ברשימת המשאלות.",
  already_transferred: "הפריט כבר הועבר לאוסף.",
  event_not_found: "הרשומה לא נמצאה ביומן.",
  event_not_editable: "את הרשומה הזו אי אפשר לערוך.",
  photo_not_found: "התמונה לא נמצאה.",
  nothing_to_change: "לא נבחר שום שינוי.",
  no_plants: "אין צמחים פעילים באוסף.",
  op_not_found: "הפעולה לא נמצאה.",
  already_undone: "הפעולה כבר בוטלה.",
  not_undoable: "את הפעולה הזו אי אפשר לבטל.",
  type_required: "צריך לבחור או לכתוב סוג צמח.",
  duplicate_name: "כבר קיים שם כזה.",
  concurrent_write_retry: "האוסף התעדכן בדיוק עכשיו — אפשר לנסות שוב.",
};
export const opErrorText = (code: string) => OP_ERROR_TEXT[code] ?? (code.startsWith("bad_") ? "אחד הערכים אינו תקין — לא נשמר דבר." : "הפעולה לא הושלמה — לא נשמר דבר. אפשר לנסות שוב.");
