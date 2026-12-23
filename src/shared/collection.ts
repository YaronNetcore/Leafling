import { GENERA } from "./genera.ts";
import type { Location, Plant, PlantEvent, WishlistItem } from "./types.ts";

// Leafling 2.0 — the personal collection model. Pure functions shared by the app and the Worker (AI context,
// operations), so counts, grouping, numbering and statistics are computed the same way everywhere and always
// from the actual records (never stored counters).
//
// CLASSIFICATION. A plant belongs to a collection TYPE (usually its genus) and a VARIETY within it.
// - 2.0 records store `typeName` / `variety` explicitly.
// - Older records are classified at read time from their existing names (nothing is rewritten): the genus is
//   the first word of the Latin scientific name, the variety its cultivar ('Frydek') or species epithet; the
//   Hebrew labels come from the record's own Hebrew name or the naming catalogue (genera.ts).
// - Grouping KEYS are normalised (case, spacing, punctuation, niqqud, final letters, known Hebrew spellings), so
//   "אלוקזיה" and "אלוקסיה", or 'Regal Shields' written twice, end up in one group.
//
// ACTIVE COLLECTION. Only personal plants with status "plant" (or the former "sick") that are neither deleted
// nor archived. Propagation ("rooting") and seedling records are kept untouched as a hidden archive: they are
// excluded from every count, list, search, statistic, bulk action and AI answer.

// ---------- names ----------
const NIQQUD = /[\u0591-\u05C7]/g;
const FINALS: Record<string, string> = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };
/** Comparison form of a name (not for display). */
export function normalizeName(s: string | null | undefined): string {
  return String(s ?? "").normalize("NFKC").toLowerCase().replace(NIQQUD, "")
    .replace(/['"`׳״’‘“”()[\]{}.,×*]/g, " ").replace(/[-_/\\]+/g, " ")
    .replace(/[ךםןףץ]/g, (c) => FINALS[c]).replace(/\s+/g, " ").trim();
}
/** Display form: trimmed, inner whitespace collapsed. */
export const cleanName = (s: string | null | undefined) => String(s ?? "").replace(/\s+/g, " ").trim();

const HE_TO_GENUS = (() => {
  const m = new Map<string, string>();
  const prefer: Record<string, string> = { "פילודנדרון": "Philodendron", "תות": "Fragaria", "הוורתיה": "Haworthia" };
  for (const [g, v] of Object.entries(GENERA)) {
    for (const he of [v.he, ...v.alt]) {
      const k = normalizeName(he);
      if (!k) continue;
      if (prefer[he]) m.set(k, prefer[he]);
      else if (!m.has(k)) m.set(k, g);
    }
  }
  return m;
})();
const GENUS_BY_LOWER = new Map(Object.keys(GENERA).map((g) => [g.toLowerCase(), g]));

const LATIN = /^[A-Za-z×][A-Za-z.×-]*$/;
/** Genus from a Latin scientific name ("Alocasia 'Frydek'" → "Alocasia"); null when not Latin. */
export function genusOf(scientific: string | null | undefined): string | null {
  const w = cleanName(scientific).split(" ")[0];
  if (!w || !LATIN.test(w) || w === "×") return null;
  return w[0].toUpperCase() + w.slice(1).toLowerCase();
}
/** Cultivar ("'Frydek'") or species epithet from a Latin scientific name. */
export function varietyFromScientific(scientific: string | null | undefined): string | null {
  const s = cleanName(scientific);
  const cv = s.match(/['‘’"“”]([^'‘’"“”]+)['‘’"“”]/);
  if (cv) return cleanName(cv[1]);
  const words = s.split(" ").filter((w) => w !== "×" && w !== "x");
  const ep = words[1];
  if (!ep || /^(spp?\.?|var\.?|cv\.?|hybrid|hyb\.?)$/i.test(ep) || !LATIN.test(ep)) return null;
  return ep.toLowerCase();
}
/** Collection type key for a type name / scientific name pair. */
export function typeKeyFor(typeName: string | null | undefined, scientific?: string | null, genus?: string | null): string {
  const stored = cleanName(genus);
  if (stored) return stored.toLowerCase();
  const g = genusOf(scientific);
  if (g) return g.toLowerCase();
  const n = normalizeName(typeName);
  const firstWord = n.split(" ")[0] ?? "";
  const viaHe = HE_TO_GENUS.get(n) ?? HE_TO_GENUS.get(firstWord);
  if (viaHe) return viaHe.toLowerCase();
  const asLatin = GENUS_BY_LOWER.get(n);
  if (asLatin) return asLatin.toLowerCase();
  return n || "unknown";
}
/** Latin genus for a type name / scientific name, when one can be determined (stored on new records). */
export function resolveGenus(typeName: string | null | undefined, scientific?: string | null): string | null {
  // An explicitly named, known type wins (the user corrected the type); otherwise the Latin name's genus.
  const fromName = typeName ? GENUS_BY_LOWER.get(typeKeyFor(typeName, null)) ?? null : null;
  return fromName ?? genusOf(scientific);
}
/** Keeps a scientific name consistent after a manual type/variety correction (never invents one). */
export function adjustScientific(sci: string, newGenus: string | null, newVariety: string | null | undefined): string {
  let s = cleanName(sci);
  const g = genusOf(s);
  if (newGenus && g && g !== newGenus) return ""; // a different genus: the old name is simply wrong now
  if (newVariety !== undefined) {
    const cv = s.match(/\s*['‘’"“”][^'‘’"“”]+['‘’"“”]/);
    const v = cleanName(newVariety);
    if (cv) s = cleanName(s.replace(cv[0], v && /^[A-Za-z0-9 .-]+$/.test(v) ? ` '${v}'` : ""));
  }
  return s;
}
/** Hebrew label for a known genus. */
export const genusHebrew = (genus: string | null | undefined) => (genus ? GENERA[genus]?.he ?? null : null);

export interface Classified {
  typeKey: string;
  typeLabel: string;
  /** Latin genus, when known. */
  genus: string | null;
  varietyKey: string;
  varietyLabel: string;
}

function stripTypeWords(commonName: string, typeLabels: string[]): string {
  let s = cleanName(commonName);
  for (const t of typeLabels) {
    if (!t) continue;
    const re = new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*`, "i");
    if (re.test(s)) { s = s.replace(re, ""); break; }
  }
  return cleanName(s.replace(/^[\s'"׳״’‘(]+|[\s'"׳״’‘)]+$/g, ""));
}

export function classify(p: Pick<Plant, "typeName" | "variety" | "scientificName" | "commonName"> & { genus?: string | null }): Classified {
  const sci = p.scientificName ?? "";
  const genus = cleanName(p.genus) || genusOf(sci);
  const explicitType = cleanName(p.typeName);
  const typeKey = typeKeyFor(explicitType || p.commonName, sci, p.genus);
  const knownGenus = genus ?? (GENUS_BY_LOWER.get(typeKey) ?? null);
  const firstCommon = cleanName(p.commonName).split(" ")[0] ?? "";
  const typeLabel = explicitType || genusHebrew(knownGenus) || firstCommon || knownGenus || "ללא סוג";
  // Older records: cultivar → species epithet → the Hebrew name minus the type word. The key is the label.
  let label = p.variety != null ? cleanName(p.variety) : "";
  if (p.variety == null) {
    const he = stripTypeWords(p.commonName ?? "", [explicitType, firstCommon, genusHebrew(knownGenus) ?? ""]);
    label = varietyFromScientific(sci) ?? (he && normalizeName(he) !== normalizeName(typeLabel) ? he : "");
  }
  const vKey = normalizeName(label);
  return { typeKey, typeLabel, genus: knownGenus, varietyKey: `${typeKey}|${vKey}`, varietyLabel: label };
}

// ---------- active collection / archive ----------
export const isActivePlant = (p: Pick<Plant, "status" | "deletedAt" | "archivedAt">) =>
  !p.deletedAt && !p.archivedAt && (p.status === "plant" || p.status === "sick" || p.status == null);
/** Hidden archive: kept, never shown, never counted. */
export const isArchivedLegacy = (p: Pick<Plant, "status" | "deletedAt" | "archivedAt">) => !p.deletedAt && !isActivePlant(p);

// ---------- numbering ----------
/**
 * Visible numbers within each variety. A plant keeps its stored `ordinal` when no older active plant of the same
 * variety already shows that number; otherwise it shows the next free number (display only, nothing rewritten).
 * Returns id → number.
 */
export function assignNumbers(plants: Plant[]): Map<string, number> {
  const out = new Map<string, number>();
  const groups = new Map<string, Plant[]>();
  for (const p of plants) {
    const k = classify(p).varietyKey;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(p);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id));
    const used = new Set<number>();
    const later: Plant[] = [];
    for (const p of list) {
      const n = Number(p.ordinal);
      if (Number.isInteger(n) && n > 0 && !used.has(n)) { used.add(n); out.set(p.id, n); } else later.push(p);
    }
    let next = 1;
    for (const p of later) { while (used.has(next)) next++; used.add(next); out.set(p.id, next); }
  }
  return out;
}
/** Number for a new plant of a variety (collision-free with every active plant there). */
export function nextNumber(activePlants: Plant[], varietyKey: string): number {
  const nums = assignNumbers(activePlants);
  let max = 0;
  for (const p of activePlants) if (classify(p).varietyKey === varietyKey) max = Math.max(max, nums.get(p.id) ?? 0);
  return max + 1;
}

export interface CollectionPlant {
  plant: Plant;
  c: Classified;
  number: number;
  /** "אלוקסיה Frydek 2" */
  name: string;
}
export function plantName(c: Classified, n: number): string {
  return `${c.typeLabel}${c.varietyLabel ? ` ${c.varietyLabel}` : ""} ${n}`;
}
/** Active plants, classified and numbered. */
export function buildCollection(allPlants: Plant[]): CollectionPlant[] {
  const active = allPlants.filter(isActivePlant);
  const nums = assignNumbers(active);
  return active.map((plant) => { const c = classify(plant); const number = nums.get(plant.id) ?? 1; return { plant, c, number, name: plantName(c, number) }; });
}

// ---------- groups ----------
export interface VarietyGroup { key: string; label: string; typeKey: string; plants: CollectionPlant[] }
export interface TypeGroup { key: string; label: string; genus: string | null; plants: CollectionPlant[]; varieties: VarietyGroup[] }
export function groupByType(items: CollectionPlant[]): TypeGroup[] {
  const types = new Map<string, TypeGroup>();
  for (const it of items) {
    let t = types.get(it.c.typeKey);
    if (!t) { t = { key: it.c.typeKey, label: it.c.typeLabel, genus: it.c.genus, plants: [], varieties: [] }; types.set(t.key, t); }
    t.plants.push(it);
    let v = t.varieties.find((x) => x.key === it.c.varietyKey);
    if (!v) { v = { key: it.c.varietyKey, label: it.c.varietyLabel, typeKey: t.key, plants: [] }; t.varieties.push(v); }
    v.plants.push(it);
  }
  for (const t of types.values()) for (const v of t.varieties) v.plants.sort((a, b) => a.number - b.number);
  return [...types.values()];
}
export interface LocationGroup { id: string | null; label: string; plants: CollectionPlant[] }
export const NO_LOCATION = "ללא מיקום";
export function groupByLocation(items: CollectionPlant[], locations: Location[]): LocationGroup[] {
  const live = locations.filter((l) => !l.deletedAt);
  const known = new Set(live.map((l) => l.id));
  const groups: LocationGroup[] = live.map((l) => ({ id: l.id, label: l.name, plants: items.filter((i) => i.plant.locationId === l.id) }));
  const none = items.filter((i) => !i.plant.locationId || !known.has(i.plant.locationId));
  groups.push({ id: null, label: NO_LOCATION, plants: none });
  return groups;
}

// ---------- search / filter / sort ----------
export function searchText(it: CollectionPlant, locationName?: string): string {
  const p = it.plant;
  return normalizeName([it.name, it.c.typeLabel, it.c.varietyLabel, it.c.genus, p.commonName, p.scientificName, p.nickname, p.typeName, p.variety, GENERA[it.c.genus ?? ""]?.alt.join(" "), locationName].filter(Boolean).join(" "));
}
export function matchesQuery(it: CollectionPlant, q: string): boolean {
  const n = normalizeName(q);
  if (!n) return true;
  const hay = searchText(it);
  return n.split(" ").every((w) => hay.includes(w));
}

export const UNKNOWN = "__unknown__";
export interface CollectionFilters {
  types?: string[];
  varieties?: string[];
  /** location ids, or UNKNOWN for "ללא מיקום" */
  locations?: string[];
  stores?: string[];
  substrates?: string[];
  pots?: string[];
  priceMin?: number | null;
  priceMax?: number | null;
  priceUnknown?: boolean;
  dateFrom?: string | null;
  dateTo?: string | null;
  dateUnknown?: boolean;
}
const val = (x: string | number | null | undefined) => (x == null || x === "" ? UNKNOWN : String(x));
export const potKey = (p: Plant) => val(p.potDiameterCm);
export const storeKey = (p: Plant) => (cleanName(p.store) ? normalizeName(p.store) : UNKNOWN);
export const substrateKey = (p: Plant) => (cleanName(p.substrate) ? normalizeName(p.substrate) : UNKNOWN);
export const purchaseDay = (p: Plant) => (p.acquiredAt && p.acquiredPrecision !== "unknown" ? p.acquiredAt.slice(0, 10) : null);
export const knownPrice = (p: Plant): number | null => (typeof p.purchasePrice === "number" && Number.isFinite(p.purchasePrice) && p.purchasePrice >= 0 ? p.purchasePrice : null);

export function activeFilterCount(f: CollectionFilters): number {
  return [f.types?.length, f.varieties?.length, f.locations?.length, f.stores?.length, f.substrates?.length, f.pots?.length,
    f.priceMin != null || f.priceMax != null || f.priceUnknown, f.dateFrom || f.dateTo || f.dateUnknown].filter(Boolean).length;
}
export function matchesFilters(it: CollectionPlant, f: CollectionFilters, knownLocations?: Set<string>): boolean {
  const p = it.plant;
  if (f.types?.length && !f.types.includes(it.c.typeKey)) return false;
  if (f.varieties?.length && !f.varieties.includes(it.c.varietyKey)) return false;
  if (f.locations?.length) {
    const loc = p.locationId && (!knownLocations || knownLocations.has(p.locationId)) ? p.locationId : UNKNOWN;
    if (!f.locations.includes(loc)) return false;
  }
  if (f.stores?.length && !f.stores.includes(storeKey(p))) return false;
  if (f.substrates?.length && !f.substrates.includes(substrateKey(p))) return false;
  if (f.pots?.length && !f.pots.includes(potKey(p))) return false;
  if (f.priceMin != null || f.priceMax != null || f.priceUnknown) {
    const price = knownPrice(p);
    const inRange = price != null && (f.priceMin == null || price >= f.priceMin) && (f.priceMax == null || price <= f.priceMax) && (f.priceMin != null || f.priceMax != null);
    if (!(inRange || (f.priceUnknown && price == null))) return false;
  }
  if (f.dateFrom || f.dateTo || f.dateUnknown) {
    const d = purchaseDay(p);
    const inRange = d != null && (!f.dateFrom || d >= f.dateFrom) && (!f.dateTo || d <= f.dateTo) && Boolean(f.dateFrom || f.dateTo);
    if (!(inRange || (f.dateUnknown && d == null))) return false;
  }
  return true;
}

export type SortDir = "asc" | "desc";
/** Sorting of individual plants. Unknown values always last. */
export function sortPlants(items: CollectionPlant[], by: "name" | "purchaseDate" | "purchasePrice", dir: SortDir = "asc"): CollectionPlant[] {
  const sign = dir === "asc" ? 1 : -1;
  const key = (i: CollectionPlant): string | number | null => (by === "name" ? i.name : by === "purchaseDate" ? purchaseDay(i.plant) : knownPrice(i.plant));
  return [...items].sort((a, b) => {
    const x = key(a), y = key(b);
    if (x == null && y == null) return a.name.localeCompare(b.name, "he", { numeric: true });
    if (x == null) return 1;
    if (y == null) return -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "he", { numeric: true });
    return c * sign || a.name.localeCompare(b.name, "he", { numeric: true });
  });
}
/** Sorting of type (or variety) groups. `recent` = most recently visited first (visits: key → ISO time). */
export function sortGroups<G extends { key: string; label: string; plants: CollectionPlant[] }>(groups: G[], by: string, dir: SortDir, visits: Record<string, string> = {}): G[] {
  const sign = dir === "asc" ? 1 : -1;
  const agg = (g: G, f: (i: CollectionPlant) => string | number | null, pick: "min" | "max") => {
    const xs = g.plants.map(f).filter((x): x is string | number => x != null);
    if (!xs.length) return null;
    return xs.reduce((m, x) => ((pick === "min" ? x < m : x > m) ? x : m));
  };
  const name = (a: G, b: G) => a.label.localeCompare(b.label, "he");
  return [...groups].sort((a, b) => {
    let x: string | number | null, y: string | number | null;
    if (by === "recent") {
      x = visits[a.key] ?? null; y = visits[b.key] ?? null;
      if (x == null && y == null) return name(a, b);
      if (x == null) return 1;
      if (y == null) return -1;
      return String(y).localeCompare(String(x)) || name(a, b);
    }
    if (by === "count") { x = a.plants.length; y = b.plants.length; return ((x - y) * sign) || name(a, b); }
    if (by === "name") return name(a, b) * sign;
    const f = by === "purchaseDate" ? (i: CollectionPlant) => purchaseDay(i.plant) : (i: CollectionPlant) => knownPrice(i.plant);
    x = agg(a, f, dir === "asc" ? "min" : "max"); y = agg(b, f, dir === "asc" ? "min" : "max");
    if (x == null && y == null) return name(a, b);
    if (x == null) return 1;
    if (y == null) return -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return c * sign || name(a, b);
  });
}

// ---------- treatments & journal ----------
export type TreatmentKind = "watering" | "fertilizing" | "pest";
export const TREATMENT_LABEL: Record<TreatmentKind, string> = { watering: "השקיה", fertilizing: "דישון", pest: "טיפול במזיקים" };
/** Event types counted as each treatment (older pest treatments were "treatment_started"). */
export const TREATMENT_EVENTS: Record<TreatmentKind, string[]> = { watering: ["watering"], fertilizing: ["fertilizing"], pest: ["pest_treatment", "treatment_started"] };
export const treatmentOf = (e: Pick<PlantEvent, "type">): TreatmentKind | null =>
  (Object.keys(TREATMENT_EVENTS) as TreatmentKind[]).find((k) => TREATMENT_EVENTS[k].includes(e.type)) ?? null;
/** Most recent recorded date of each treatment (history only — never a schedule). */
export function lastTreatments(events: PlantEvent[]): Record<TreatmentKind, string | null> {
  const out: Record<TreatmentKind, string | null> = { watering: null, fertilizing: null, pest: null };
  for (const e of events) {
    if (e.deletedAt) continue;
    const k = treatmentOf(e);
    if (k && (!out[k] || e.occurredAt > out[k]!)) out[k] = e.occurredAt;
  }
  return out;
}
/** Events of features that no longer exist that only scheduled things (kept in the database, not shown). */
const HIDDEN_EVENTS = new Set(["task_postponed", "reminder_done"]);
export const JOURNAL_LABEL: Record<string, string> = {
  plant_created: "נוסף לאוסף", watering: "השקיה", fertilizing: "דישון", pest_treatment: "טיפול במזיקים",
  treatment_started: "טיפול במזיקים", location_changed: "שינוי מיקום", pot_changed: "שינוי גודל עציץ", substrate_changed: "שינוי מצע",
  photo_added: "נוספה תמונה", note: "רשומה ביומן", repot: "העברת עציץ", soil_check: "בדיקת אדמה", diagnosis: "תיעוד בעיה",
  treatment_ended: "סיום טיפול", milestone: "אבן דרך", status_changed: "שינוי סטטוס", pruning: "גיזום", sowing: "זריעה",
  germination_update: "עדכון נביטה", propagation_started: "התחלת השרשה", propagation_completed: "סיום השרשה", root_check: "בדיקת שורשים",
  water_change: "החלפת מים", measurement: "מדידה", fertilizer_skipped: "דילוג על דישון", type_changed: "שינוי סוג או זן",
};
export const isJournalEvent = (e: PlantEvent) => !e.deletedAt && !HIDDEN_EVENTS.has(e.type);
export function journalFor(events: PlantEvent[]): PlantEvent[] {
  return events.filter(isJournalEvent).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

// ---------- money & dates ----------
const ILS = new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS", maximumFractionDigits: 2, minimumFractionDigits: 0 });
export const HIDDEN_PRICE = "•••";
export function formatPrice(n: number | null | undefined, hidden = false): string {
  if (hidden) return HIDDEN_PRICE;
  if (n == null || !Number.isFinite(n)) return "לא ידוע";
  return ILS.format(n);
}
export function formatDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return "לא ידוע";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "לא ידוע";
  return withTime ? d.toLocaleString("he-IL", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("he-IL");
}
/** Masks money amounts in free text (AI answers) when prices are hidden. */
export function maskPrices(text: string): string {
  return text
    .replace(/₪\s?\d[\d,.]*|\d[\d,.]*\s?(₪|ש["״']?ח|שקלים|שקל|ILS|NIS)/g, HIDDEN_PRICE);
}

// ---------- statistics ----------
export interface CollectionStats {
  plants: number; types: number; varieties: number;
  byType: { key: string; label: string; count: number }[];
  byVariety: { key: string; label: string; typeLabel: string; count: number }[];
  mostCommonVariety: { label: string; typeLabel: string; count: number } | null;
  spend: { total: number; knownCount: number; unknownCount: number; average: number | null };
  mostExpensive: { name: string; price: number; plantId: string } | null;
  /** Purchases by month / year — only plants with a KNOWN purchase date. amount sums known prices only. */
  byMonth: { month: string; count: number; amount: number; unknownPrice: number }[];
  byYear: { year: string; count: number; amount: number; unknownPrice: number }[];
  unknownDate: { count: number; amount: number };
  /** Cumulative count of the plants in the collection today, by the month each was added to Leafling. */
  growth: { month: string; added: number; total: number }[];
  wishlist: { items: number; value: number; unknownPrice: number };
  byLocation: { id: string | null; label: string; count: number }[];
}
export function computeStats(allPlants: Plant[], locations: Location[], wishlist: WishlistItem[]): CollectionStats {
  const items = buildCollection(allPlants);
  const types = groupByType(items);
  const byType = types.map((t) => ({ key: t.key, label: t.label, count: t.plants.length })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "he"));
  const byVariety = types.flatMap((t) => t.varieties.map((v) => ({ key: v.key, label: v.label || "ללא זן", typeLabel: t.label, count: v.plants.length })))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "he"));
  const priced = items.filter((i) => knownPrice(i.plant) != null);
  const total = priced.reduce((s, i) => s + knownPrice(i.plant)!, 0);
  const top = [...priced].sort((a, b) => knownPrice(b.plant)! - knownPrice(a.plant)!)[0];
  const months = new Map<string, { count: number; amount: number; unknownPrice: number }>();
  const years = new Map<string, { count: number; amount: number; unknownPrice: number }>();
  const unknownDate = { count: 0, amount: 0 };
  for (const i of items) {
    const d = purchaseDay(i.plant);
    const price = knownPrice(i.plant);
    if (!d) { unknownDate.count++; unknownDate.amount += price ?? 0; continue; }
    for (const [map, k] of [[months, d.slice(0, 7)], [years, d.slice(0, 4)]] as const) {
      const cur = map.get(k) ?? { count: 0, amount: 0, unknownPrice: 0 };
      cur.count++; if (price != null) cur.amount += price; else cur.unknownPrice++;
      map.set(k, cur);
    }
  }
  const added = new Map<string, number>();
  for (const i of items) { const m = (i.plant.createdAt ?? "").slice(0, 7); if (m) added.set(m, (added.get(m) ?? 0) + 1); }
  let run = 0;
  const growth = [...added.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, n]) => ({ month, added: n, total: (run += n) }));
  const liveWish = wishlist.filter((w) => !w.deletedAt && !w.purchasedAt);
  const wishKnown = liveWish.filter((w) => typeof w.estimatedPrice === "number" && Number.isFinite(w.estimatedPrice));
  const mc = byVariety[0];
  return {
    plants: items.length, types: types.length, varieties: byVariety.length, byType, byVariety,
    mostCommonVariety: mc ? { label: mc.label, typeLabel: mc.typeLabel, count: mc.count } : null,
    spend: { total, knownCount: priced.length, unknownCount: items.length - priced.length, average: priced.length ? total / priced.length : null },
    mostExpensive: top ? { name: top.name, price: knownPrice(top.plant)!, plantId: top.plant.id } : null,
    byMonth: [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, v]) => ({ month, ...v })),
    byYear: [...years.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([year, v]) => ({ year, ...v })),
    unknownDate, growth,
    wishlist: { items: liveWish.length, value: wishKnown.reduce((s, w) => s + (w.estimatedPrice as number), 0), unknownPrice: liveWish.length - wishKnown.length },
    byLocation: groupByLocation(items, locations).map((g) => ({ id: g.id, label: g.label, count: g.plants.length })).filter((g) => g.count > 0 || g.id !== null),
  };
}

// ---------- wishlist naming ----------
export function wishlistName(w: Pick<WishlistItem, "typeName" | "variety" | "scientificName">): string {
  const t = cleanName(w.typeName) || genusHebrew(genusOf(w.scientificName)) || "";
  return cleanName(`${t} ${cleanName(w.variety)}`) || cleanName(w.scientificName) || "צמח";
}
