import { describe, expect, it } from "vitest";
import {
  UNKNOWN, assignNumbers, buildCollection, classify, computeStats, formatPrice, genusOf, groupByLocation, groupByType, isActivePlant,
  journalFor, lastTreatments, maskPrices, matchesFilters, matchesQuery, nextNumber, normalizeName, sortGroups, sortPlants, typeKeyFor, varietyFromScientific,
} from "../src/shared/collection.ts";
import type { Location, Plant, PlantEvent, WishlistItem } from "../src/shared/types.ts";

let seq = 0;
const plant = (p: Partial<Plant>): Plant => ({
  id: `p${++seq}`, createdAt: `2026-0${(seq % 9) + 1}-01T10:00:00Z`, speciesId: null, scientificName: "", commonName: "", ordinal: 1, status: "plant", ...p,
} as Plant);
const ev = (plantId: string, type: string, occurredAt: string, extra: Partial<PlantEvent> = {}): PlantEvent =>
  ({ id: `e${++seq}`, plantId, type, occurredAt, createdAt: occurredAt, payload: {}, source: "user", inJournal: true, inHistory: true, ...extra } as PlantEvent);

// Shapes of the real production records (names only — no personal values beyond plant names).
const legacy = () => [
  plant({ commonName: "קרוטון", scientificName: "Codiaeum variegatum", ordinal: 1 }),
  plant({ commonName: "קרוטון 'פטרה'", scientificName: "Codiaeum variegatum 'Petra'", ordinal: 1 }),
  plant({ commonName: "אלוקזיה 'רג'אל שילדס'", scientificName: "Alocasia 'Regal Shields'", ordinal: 1 }),
  plant({ commonName: "אלוקזיה 'מגן מלכותי'", scientificName: "Alocasia 'Regal Shields'", ordinal: 2 }),
  plant({ commonName: "אלוקזיה דרקון סקייל", scientificName: "Alocasia 'Dragon Scale'", ordinal: 1 }),
  plant({ commonName: "מונסטרה", scientificName: "Monstera deliciosa", speciesId: "monstera-deliciosa", ordinal: 2 }),
  plant({ commonName: "מונסטרה אלבו", scientificName: "Monstera deliciosa 'Albo Variegata'", speciesId: "monstera-deliciosa-albo", ordinal: 1 }),
  plant({ commonName: "שמיר", scientificName: "Anethum graveolens", status: "seedling" }),
  plant({ commonName: "פוטוס", scientificName: "Epipremnum aureum", status: "rooting" }),
  plant({ commonName: "נענע", scientificName: "Mentha spp.", status: "plant", deletedAt: "2026-10-01T00:00:00Z" }),
  plant({ commonName: "אגלאונמה", scientificName: "Aglaonema commutatum", status: "seedling", archivedAt: "2026-09-01T00:00:00Z" }),
];

describe("names and classification", () => {
  it("normalises spelling, case, punctuation, niqqud and final letters", () => {
    expect(normalizeName("  Regal   Shields ")).toBe(normalizeName("'regal shields'"));
    expect(normalizeName("מונסטרה")).toBe(normalizeName("מוֹנְסְטֶרָה"));
    expect(normalizeName("פילודנדרון")).toBe("פילודנדרונ");
  });
  it("reads genus and variety from Latin names", () => {
    expect(genusOf("Alocasia 'Frydek'")).toBe("Alocasia");
    expect(genusOf("אלוקסיה")).toBeNull();
    expect(varietyFromScientific("Alocasia micholitziana 'Frydek'")).toBe("Frydek");
    expect(varietyFromScientific("Monstera deliciosa")).toBe("deliciosa");
    expect(varietyFromScientific("Mentha spp.")).toBeNull();
    expect(varietyFromScientific("Fragaria × ananassa")).toBe("ananassa");
  });
  it("Hebrew spellings of one genus share a type key", () => {
    expect(typeKeyFor("אלוקזיה")).toBe("alocasia");
    expect(typeKeyFor("אלוקסיה")).toBe("alocasia");
    expect(typeKeyFor("Alocasia")).toBe("alocasia");
    expect(typeKeyFor("פילודנדרון")).toBe("philodendron");
    expect(typeKeyFor("שם משלי חדש")).toBe(normalizeName("שם משלי חדש"));
  });
  it("classifies legacy records without rewriting them", () => {
    const [croton, petra, rs1, rs2, dragon, monstera, albo] = legacy();
    expect(classify(croton)).toMatchObject({ typeKey: "codiaeum", typeLabel: "קרוטון", varietyLabel: "variegatum" });
    expect(classify(petra)).toMatchObject({ typeKey: "codiaeum", varietyLabel: "Petra" });
    expect(classify(rs1).varietyKey).toBe(classify(rs2).varietyKey); // same cultivar, two Hebrew spellings
    expect(classify(rs1).typeLabel).toBe("אלוקסיה"); // one consistent label per type (naming catalogue)
    expect(classify(dragon).varietyKey).not.toBe(classify(rs1).varietyKey);
    expect(classify(monstera)).toMatchObject({ typeKey: "monstera", varietyLabel: "deliciosa" });
    expect(classify(albo)).toMatchObject({ typeKey: "monstera", varietyLabel: "Albo Variegata" });
  });
  it("explicit 2.0 fields win", () => {
    const p = plant({ typeName: "אלוקסיה", variety: "Frydek", scientificName: "", commonName: "" });
    expect(classify(p)).toMatchObject({ typeKey: "alocasia", typeLabel: "אלוקסיה", varietyLabel: "Frydek", varietyKey: "alocasia|frydek" });
    expect(classify(plant({ typeName: "Alocasia", variety: "frydek " })).varietyKey).toBe("alocasia|frydek");
  });
});

describe("classification corrections", () => {
  it("keeps the scientific name consistent without inventing one", async () => {
    const { adjustScientific, resolveGenus } = await import("../src/shared/collection.ts");
    expect(adjustScientific("Alocasia 'Regal Shields'", "Alocasia", "Frydek")).toBe("Alocasia 'Frydek'");
    expect(adjustScientific("Alocasia 'Regal Shields'", "Alocasia", "פרידק")).toBe("Alocasia");
    expect(adjustScientific("Alocasia 'Regal Shields'", "Monstera", undefined)).toBe("");
    expect(adjustScientific("Monstera deliciosa", "Monstera", "Thai")).toBe("Monstera deliciosa");
    expect(resolveGenus("מונסטרה", "Alocasia 'X'")).toBe("Monstera"); // the corrected type wins
    expect(resolveGenus("שם חדש", "Alocasia 'X'")).toBe("Alocasia");
    expect(resolveGenus("שם חדש", "")).toBeNull();
  });
});

describe("active collection, archive and numbering", () => {
  it("propagation/seedling/archived/deleted records are not in the active collection", () => {
    const all = legacy();
    const active = all.filter(isActivePlant);
    expect(active).toHaveLength(7);
    expect(buildCollection(all).map((i) => i.plant.commonName)).not.toContain("שמיר");
    expect(buildCollection(all).map((i) => i.plant.commonName)).not.toContain("פוטוס");
  });
  it("keeps stored numbers and resolves collisions without touching records", () => {
    const a = plant({ typeName: "אלוקסיה", variety: "Frydek", ordinal: 1, createdAt: "2026-01-01T00:00:00Z" });
    const b = plant({ typeName: "אלוקסיה", variety: "Frydek", ordinal: 1, createdAt: "2026-02-01T00:00:00Z" });
    const c = plant({ typeName: "אלוקסיה", variety: "Frydek", ordinal: 3, createdAt: "2026-03-01T00:00:00Z" });
    const n = assignNumbers([c, b, a]);
    expect([n.get(a.id), n.get(b.id), n.get(c.id)]).toEqual([1, 2, 3]);
    expect(b.ordinal).toBe(1); // unchanged
    expect(nextNumber([a, b, c], "alocasia|frydek")).toBe(4);
    expect(nextNumber([a, b, c], "alocasia|black velvet")).toBe(1);
    const names = buildCollection([a, b, c]).map((i) => i.name);
    expect(names).toEqual(["אלוקסיה Frydek 1", "אלוקסיה Frydek 2", "אלוקסיה Frydek 3"]);
    expect(new Set(names).size).toBe(3);
  });
});

describe("grouping, search, filters, sorting", () => {
  const locs: Location[] = [{ id: "L1", name: "סלון", kind: "indoor", createdAt: "" }, { id: "L2", name: "מרפסת", kind: "outdoor", createdAt: "" }];
  const items = () => buildCollection([
    plant({ typeName: "אלוקסיה", variety: "Frydek", locationId: "L1", purchasePrice: 120, acquiredAt: "2026-05-02T00:00:00Z", acquiredPrecision: "day", store: "משתלת הגן", nickname: "מוצי" }),
    plant({ typeName: "אלוקסיה", variety: "Frydek", locationId: "L2", purchasePrice: 0, acquiredAt: "2026-06-10T00:00:00Z", acquiredPrecision: "day" }),
    plant({ typeName: "אלוקסיה", variety: "Black Velvet", locationId: null, purchasePrice: null }),
    plant({ typeName: "מונסטרה", variety: "Thai Constellation", scientificName: "Monstera deliciosa 'Thai Constellation'", locationId: "ghost", purchasePrice: 450, potDiameterCm: 17, substrate: "אדמה" }),
  ]);
  it("groups by type and variety with real counts", () => {
    const g = groupByType(items());
    expect(g.map((t) => [t.label, t.plants.length, t.varieties.length])).toEqual([["אלוקסיה", 3, 2], ["מונסטרה", 1, 1]]);
  });
  it("groups by location with a ללא מיקום group (unknown ids too)", () => {
    const g = groupByLocation(items(), locs);
    expect(g.map((x) => [x.label, x.plants.length])).toEqual([["סלון", 1], ["מרפסת", 1], ["ללא מיקום", 2]]);
  });
  it("searches Hebrew, English, scientific names and nicknames", () => {
    const all = items();
    expect(all.filter((i) => matchesQuery(i, "frydek"))).toHaveLength(2);
    expect(all.filter((i) => matchesQuery(i, "מוצי"))).toHaveLength(1);
    expect(all.filter((i) => matchesQuery(i, "deliciosa"))).toHaveLength(1);
    expect(all.filter((i) => matchesQuery(i, "אלוקזיה"))).toHaveLength(3); // known spelling variants find the type
    expect(all.filter((i) => matchesQuery(i, "אלוקסיה velvet"))).toHaveLength(1);
  });
  it("combines filters; unknown values are selectable", () => {
    const all = items();
    const known = new Set(locs.map((l) => l.id));
    expect(all.filter((i) => matchesFilters(i, { types: ["alocasia"], locations: [UNKNOWN] }, known))).toHaveLength(1);
    expect(all.filter((i) => matchesFilters(i, { priceMin: 0, priceMax: 200 })).map((i) => i.plant.purchasePrice)).toEqual([120, 0]);
    expect(all.filter((i) => matchesFilters(i, { priceUnknown: true }))).toHaveLength(1);
    expect(all.filter((i) => matchesFilters(i, { dateFrom: "2026-06-01" }))).toHaveLength(1);
    expect(all.filter((i) => matchesFilters(i, { dateUnknown: true }))).toHaveLength(2);
    expect(all.filter((i) => matchesFilters(i, { pots: ["17"], substrates: [normalizeName("אדמה")] }))).toHaveLength(1);
    expect(all.filter((i) => matchesFilters(i, { stores: [UNKNOWN] }))).toHaveLength(3);
  });
  it("sorts with unknown values last in both directions", () => {
    const asc = sortPlants(items(), "purchasePrice", "asc").map((i) => i.plant.purchasePrice);
    expect(asc).toEqual([0, 120, 450, null]);
    expect(sortPlants(items(), "purchasePrice", "desc").map((i) => i.plant.purchasePrice)).toEqual([450, 120, 0, null]);
    const g = groupByType(items());
    expect(sortGroups(g, "count", "desc").map((t) => t.label)).toEqual(["אלוקסיה", "מונסטרה"]);
    expect(sortGroups(g, "recent", "desc", { monstera: "2026-10-01T00:00:00Z" }).map((t) => t.label)).toEqual(["מונסטרה", "אלוקסיה"]);
  });
});

describe("treatments and journal", () => {
  it("last dates per treatment, ignoring deleted entries; older pest records count", () => {
    const evs = [
      ev("x", "watering", "2026-10-01T08:00:00Z"), ev("x", "watering", "2026-10-05T08:00:00Z", { deletedAt: "2026-10-06T00:00:00Z" }),
      ev("x", "treatment_started", "2026-10-02T08:00:00Z"), ev("x", "pest_treatment", "2026-09-01T08:00:00Z"),
    ];
    expect(lastTreatments(evs)).toEqual({ watering: "2026-10-01T08:00:00Z", fertilizing: null, pest: "2026-10-02T08:00:00Z" });
  });
  it("journal is newest first and hides only scheduling noise of removed features", () => {
    const j = journalFor([ev("x", "plant_created", "2026-01-01T00:00:00Z"), ev("x", "task_postponed", "2026-02-01T00:00:00Z"), ev("x", "soil_check", "2026-03-01T00:00:00Z")]);
    expect(j.map((e) => e.type)).toEqual(["soil_check", "plant_created"]);
  });
});

describe("statistics (13)", () => {
  const locs: Location[] = [{ id: "L1", name: "סלון", kind: "indoor", createdAt: "" }];
  const wish: WishlistItem[] = [
    { id: "w1", createdAt: "", typeName: "פילודנדרון", variety: "Pink Princess", estimatedPrice: 300 },
    { id: "w2", createdAt: "", typeName: "הויה", estimatedPrice: null },
    { id: "w3", createdAt: "", typeName: "x", estimatedPrice: 50, purchasedAt: "2026-01-01T00:00:00Z" },
  ];
  it("handles known zero, unknown prices and unknown dates honestly", () => {
    const s = computeStats([
      plant({ typeName: "אלוקסיה", variety: "Frydek", purchasePrice: 100, acquiredAt: "2026-05-02T00:00:00Z", acquiredPrecision: "day", locationId: "L1", createdAt: "2026-05-03T00:00:00Z" }),
      plant({ typeName: "אלוקסיה", variety: "Frydek", purchasePrice: 0, acquiredAt: "2026-05-20T00:00:00Z", acquiredPrecision: "day", createdAt: "2026-05-21T00:00:00Z" }),
      plant({ typeName: "אלוקסיה", variety: "Black Velvet", purchasePrice: null, createdAt: "2026-06-01T00:00:00Z" }),
      plant({ typeName: "מונסטרה", variety: "Albo", purchasePrice: 500, createdAt: "2026-07-01T00:00:00Z" }),
      plant({ typeName: "שתיל", status: "seedling", purchasePrice: 999 }),
      plant({ typeName: "נמחק", purchasePrice: 999, deletedAt: "2026-01-01T00:00:00Z" }),
    ], locs, wish);
    expect([s.plants, s.types, s.varieties]).toEqual([4, 2, 3]);
    expect(s.byType).toEqual([{ key: "alocasia", label: "אלוקסיה", count: 3 }, { key: "monstera", label: "מונסטרה", count: 1 }]);
    expect(s.mostCommonVariety).toEqual({ label: "Frydek", typeLabel: "אלוקסיה", count: 2 });
    expect(s.spend).toEqual({ total: 600, knownCount: 3, unknownCount: 1, average: 200 }); // 0 counts, unknown does not
    expect(s.mostExpensive?.price).toBe(500);
    expect(s.byMonth).toEqual([{ month: "2026-05", count: 2, amount: 100, unknownPrice: 0 }]);
    expect(s.byYear).toEqual([{ year: "2026", count: 2, amount: 100, unknownPrice: 0 }]);
    expect(s.unknownDate).toEqual({ count: 2, amount: 500 }); // no fabricated purchase month
    expect(s.growth.map((g) => g.total)).toEqual([2, 3, 4]);
    expect(s.wishlist).toEqual({ items: 2, value: 300, unknownPrice: 1 });
    expect(s.byLocation).toEqual([{ id: "L1", label: "סלון", count: 1 }, { id: null, label: "ללא מיקום", count: 3 }]);
  });
  it("empty collection", () => {
    const s = computeStats([], [], []);
    expect(s).toMatchObject({ plants: 0, types: 0, mostCommonVariety: null, mostExpensive: null, spend: { total: 0, average: null } });
  });
});

describe("money", () => {
  it("formats ILS and hides on request", () => {
    expect(formatPrice(120)).toContain("120");
    expect(formatPrice(120)).toContain("₪");
    expect(formatPrice(null)).toBe("לא ידוע");
    expect(formatPrice(0)).toContain("0");
    expect(formatPrice(120, true)).toBe("•••");
    expect(maskPrices("שילמת 150 ₪ החודש, ובסך הכול ₪1,200 או 300 ש\"ח")).toBe("שילמת ••• החודש, ובסך הכול ••• או •••");
  });
});
