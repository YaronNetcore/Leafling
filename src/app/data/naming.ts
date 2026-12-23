import { GENERA } from "../../shared/genera.ts";
import { cleanName, normalizeName, type CollectionPlant } from "../../shared/collection.ts";
import type { CatalogEntry } from "../../shared/catalog.ts";
import type { Catalog } from "./catalog.ts";

// Name suggestions for adding/editing plants and wishlist items: the user's own collection first, then the
// naming catalogue (genera + catalogue entries; names only — no care data). Manual names are always allowed.

export interface TypeSuggestion { label: string; genus: string | null; count: number; mine: boolean }
export interface VarietySuggestion { label: string; scientificName: string | null; speciesId: string | null; count: number; mine: boolean }

const has = (hay: string, q: string) => !q || normalizeName(hay).includes(q);

export function suggestTypes(query: string, items: CollectionPlant[], limit = 8): TypeSuggestion[] {
  const q = normalizeName(query);
  const mine = new Map<string, TypeSuggestion>();
  for (const i of items) {
    const cur = mine.get(i.c.typeKey) ?? { label: i.c.typeLabel, genus: i.c.genus, count: 0, mine: true };
    cur.count++; mine.set(i.c.typeKey, cur);
  }
  const out = [...mine.values()].filter((t) => has(`${t.label} ${t.genus ?? ""} ${GENERA[t.genus ?? ""]?.alt.join(" ") ?? ""}`, q)).sort((a, b) => b.count - a.count);
  const taken = new Set(out.map((t) => (t.genus ?? normalizeName(t.label)).toLowerCase()));
  if (q) {
    for (const [g, v] of Object.entries(GENERA)) {
      if (taken.has(g.toLowerCase())) continue;
      if (has(`${v.he} ${g} ${v.alt.join(" ")}`, q)) out.push({ label: v.he, genus: g, count: 0, mine: false });
      if (out.length >= limit) break;
    }
  }
  return out.slice(0, limit);
}

/** Label of a catalogue entry as a VARIETY of its genus: cultivar, else the Hebrew name without the genus word, else the epithet. */
export function catalogVarietyLabel(e: CatalogEntry): string {
  if (e.cultivar) return e.cultivar;
  const genusHe = GENERA[e.genus]?.he ?? "";
  const he = cleanName(e.he);
  const rest = genusHe && he.startsWith(genusHe) ? cleanName(he.slice(genusHe.length)) : "";
  return rest || e.species || cleanName(e.scientific.split(" ")[1] ?? "");
}

export function suggestVarieties(query: string, typeLabel: string, genus: string | null, items: CollectionPlant[], catalog: Catalog | null, limit = 10): VarietySuggestion[] {
  const q = normalizeName(query);
  const tq = normalizeName(typeLabel);
  const mine = new Map<string, VarietySuggestion>();
  for (const i of items) {
    if (!(genus && i.c.genus === genus) && normalizeName(i.c.typeLabel) !== tq) continue;
    if (!i.c.varietyLabel) continue;
    const cur = mine.get(i.c.varietyKey) ?? { label: i.c.varietyLabel, scientificName: i.plant.scientificName || null, speciesId: i.plant.speciesId ?? null, count: 0, mine: true };
    cur.count++; mine.set(i.c.varietyKey, cur);
  }
  const out = [...mine.values()].filter((v) => has(`${v.label} ${v.scientificName ?? ""}`, q)).sort((a, b) => b.count - a.count);
  const taken = new Set(out.map((v) => normalizeName(v.label)));
  if (genus && catalog) {
    for (const e of catalog.entries) {
      if (e.genus !== genus) continue;
      const label = catalogVarietyLabel(e);
      if (!label || taken.has(normalizeName(label))) continue;
      if (!has(`${label} ${e.he} ${e.scientific} ${(e.en ?? []).join(" ")} ${(e.heAlt ?? []).join(" ")}`, q)) continue;
      taken.add(normalizeName(label));
      out.push({ label, scientificName: e.scientific, speciesId: e.id, count: 0, mine: false });
      if (out.length >= limit) break;
    }
  }
  return out.slice(0, limit);
}
