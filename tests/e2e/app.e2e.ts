// Leafling 2.0 in a real browser (headless Chromium at iPhone size — emulation, NOT a real iPhone), against the
// production build and the real Worker (Miniflare). Access is simulated by a local proxy that injects a signed
// Access JWT, exactly like Cloudflare Access does. Anthropic is mocked.
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCollection, lastTreatments } from "../../src/shared/collection.ts";
import type { Plant, PlantEvent } from "../../src/shared/types.ts";
import { chromiumPath, startAccessProxy } from "../helpers/proxy.ts";
import { Client, OWNER_EMAIL, mut, startWorker, type Harness, type Person } from "../helpers/worker.ts";

const PEOPLE: Record<string, Person> = {
  A: { sub: "aaaaaaaa-2222-4000-8000-00000000000a", email: OWNER_EMAIL },
  B: { sub: "bbbbbbbb-2222-4000-8000-00000000000b", email: "b2@example.test" },
};
let h: Harness, proxy: { base: string; close: () => void }, browser: Browser, ctx: BrowserContext, page: Page;
let A: Client, B: Client;
let jpeg: Buffer;
const consoleErrors: string[] = [];
const shot = async (name: string) => { if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: Boolean(process.env.E2E_FULL) }); };
const body = () => page.textContent("body").then((t) => t ?? "");
const go = (path: string) => page.evaluate((p) => { history.pushState({}, "", p); dispatchEvent(new PopStateEvent("popstate")); }, path);
const op = async (c: Client, o: Record<string, unknown>) => {
  const r = await c.req("/api/v1/ops", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ opId: crypto.randomUUID(), op: o }) });
  const j = await r.json() as { result: { created: { entity: string; id: string }[]; opId: string } };
  if (!r.ok) throw new Error(JSON.stringify(j));
  return j.result;
};
const records = async (c: Client) => {
  const all = await c.pullAll();
  return { plants: all.filter((r) => r.entity === "plant").map((r) => r.data) as unknown as Plant[], events: all.filter((r) => r.entity === "event").map((r) => r.data) as unknown as PlantEvent[], all };
};
const ids: Record<string, string> = {};

async function uploadPhoto(c: Client, plantId: string) {
  const id = crypto.randomUUID();
  const sha = await crypto.subtle.digest("SHA-256", new Uint8Array(jpeg));
  const hex = [...new Uint8Array(sha)].map((b) => b.toString(16).padStart(2, "0")).join("");
  for (const v of ["original", "display", "thumb"]) {
    const r = await c.req(`/api/v1/photos/${id}/${v}`, { method: "PUT", body: new Uint8Array(jpeg), headers: { "content-type": "image/jpeg", "content-length": String(jpeg.length), ...(v === "original" ? { "x-sha256": hex } : {}) } });
    expect(r.status).toBe(200);
  }
  await c.push([mut("photo", id, { id, plantId, createdAt: new Date().toISOString(), capturedSource: "upload", mime: "image/jpeg", size: jpeg.length, sha256: hex, crc32: "0", width: 64, height: 80, uploadState: "uploaded", inJournal: true })]);
  return id;
}

beforeAll(async () => {
  h = await startWorker({ anthropicKey: true });
  A = await Client.signIn(h, PEOPLE.A);
  B = await Client.signIn(h, PEOPLE.B);
  proxy = await startAccessProxy(h, PEOPLE);
  browser = await chromium.launch({ executablePath: chromiumPath() });
  ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "he-IL", timezoneId: "Asia/Jerusalem" });
  page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  await page.goto(`${proxy.base}/manifest.webmanifest`);
  jpeg = Buffer.from(await page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 64; c.height = 80; const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 64, 80); grad.addColorStop(0, "#5d8a4e"); grad.addColorStop(1, "#2f4f2a"); g.fillStyle = grad; g.fillRect(0, 0, 64, 80);
    g.fillStyle = "#cfe3b8"; g.beginPath(); g.ellipse(32, 34, 16, 24, 0.4, 0, Math.PI * 2); g.fill();
    return c.toDataURL("image/jpeg", 0.9).split(",")[1];
  }), "base64");
  // A's collection (through the real operations API) + legacy-shaped records + archived seedling.
  await A.push([
    mut("plant", "legacy-1", { id: "legacy-1", createdAt: "2026-04-01T00:00:00Z", commonName: "אלוקזיה 'רג'אל שילדס'", scientificName: "Alocasia 'Regal Shields'", ordinal: 1, status: "plant", acquiredAt: "2026-04-01T00:00:00Z", acquiredPrecision: "day" }),
    mut("plant", "legacy-2", { id: "legacy-2", createdAt: "2026-05-01T00:00:00Z", commonName: "אלוקזיה 'מגן מלכותי'", scientificName: "Alocasia 'Regal Shields'", ordinal: 2, status: "plant" }),
    mut("plant", "seedling-1", { id: "seedling-1", createdAt: "2026-05-01T00:00:00Z", commonName: "שמיר", scientificName: "Anethum graveolens", ordinal: 1, status: "seedling" }),
  ]);
  const mk = async (key: string, fields: Record<string, unknown>) => { const r = await op(A, { kind: "plant.create", fields }); ids[key] = r.created.find((x) => x.entity === "plant")!.id; };
  await mk("frydek1", { typeName: "אלוקסיה", variety: "Frydek", scientificName: "Alocasia micholitziana 'Frydek'", purchasePrice: 120, purchaseDate: "2026-09-02", store: "משתלת הגן", locationName: "סלון", potDiameterCm: 12, substrate: "אדמה ופרלייט", nickname: "מוצי" });
  await mk("frydek2", { typeName: "אלוקסיה", variety: "Frydek", scientificName: "Alocasia micholitziana 'Frydek'", purchasePrice: 0, purchaseDate: "2026-10-11", locationName: "סלון" });
  await mk("velvet", { typeName: "אלוקסיה", variety: "Black Velvet", purchasePrice: null, locationName: "חדר שינה" });
  await mk("thai", { typeName: "מונסטרה", variety: "Thai Constellation", purchasePrice: 450, purchaseDate: "2026-11-20", store: "אינסטגרם", locationName: "סלון" });
  await mk("birkin", { typeName: "פילודנדרון", variety: "Birkin", purchasePrice: 80, purchaseDate: "2026-11-25" });
  for (const k of ["frydek1", "thai", "birkin"]) await uploadPhoto(A, ids[k]);
  await uploadPhoto(A, "legacy-1");
  await op(A, { kind: "wishlist.create", fields: { typeName: "פילודנדרון", variety: "Pink Princess", estimatedPrice: 300 } });
  await op(A, { kind: "wishlist.create", fields: { typeName: "הויה", variety: "Kerrii", estimatedPrice: null } });
  await B.push([mut("plant", "b-secret", { id: "b-secret", createdAt: "2026-05-01T00:00:00Z", typeName: "קקטוס", variety: "סודי של B", commonName: "", scientificName: "", ordinal: 1, status: "plant" })]);
  await ctx.addCookies([{ name: "tu", value: "A", url: proxy.base }]);
}, 180_000);
afterAll(async () => { await browser?.close(); proxy?.close(); await h?.mf.dispose(); });

describe("navigation and design", () => {
  it("opens on My Collection with exactly three tabs in RTL order, floating AI + add buttons, original logo", async () => {
    await page.goto(`${proxy.base}/`);
    await page.getByTestId("collection").waitFor({ timeout: 30_000 });
    await expect.poll(async () => (await page.getByTestId("summary").textContent()) ?? "", { timeout: 15_000 }).toContain("7 צמחים");
    expect(await page.getAttribute("html", "dir")).toBe("rtl");
    const tabs = await page.getByTestId("bottom-nav").locator("a").allTextContents();
    expect(tabs).toEqual(["האוסף שלי", "רשימת משאלות", "סטטיסטיקות"]);
    const boxes = await page.getByTestId("bottom-nav").locator("a").evaluateAll((as) => as.map((a) => a.getBoundingClientRect().x));
    expect(boxes[0]).toBeGreaterThan(boxes[1]); expect(boxes[1]).toBeGreaterThan(boxes[2]); // right → left
    const ai = await page.getByTestId("fab-ai").boundingBox(), add = await page.getByTestId("fab-add").boundingBox();
    expect(ai!.x).toBeLessThan(100); expect(add!.x).toBeGreaterThan(280); // physical left / right
    const nav = await page.getByTestId("bottom-nav").boundingBox();
    expect(ai!.y + ai!.height).toBeLessThanOrEqual(nav!.y); // above the navigation
    expect(await page.locator('img[src="/icons/icon-192.png"]').count()).toBeGreaterThan(0);
    expect(await page.locator('img[alt="Leafling"]').count()).toBeGreaterThan(0);
    await shot("collection-light");
  });
  it("uses the exact approved light palette", async () => {
    const c = await page.evaluate(() => ({
      bg: getComputedStyle(document.body).backgroundColor,
      nav: getComputedStyle(document.querySelector('[data-testid="bottom-nav"]')!).backgroundColor,
      btn: getComputedStyle(document.querySelector('[data-testid="treat-watering"]')!).backgroundColor,
      btn2: getComputedStyle(document.querySelector('[data-testid="treat-pest"]')!).backgroundColor,
      ink: getComputedStyle(document.querySelector('[data-testid="treat-watering"]')!).color,
    }));
    const toRgb = (h: number, s: number, l: number) => { s /= 100; l /= 100; const k = (n: number) => (n + h / 30) % 12; const a = s * Math.min(l, 1 - l); const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return `rgb(${Math.round(f(0) * 255)}, ${Math.round(f(8) * 255)}, ${Math.round(f(4) * 255)})`; };
    expect(c.bg).toBe(toRgb(128, 22, 82));
    expect(c.nav).toBe(toRgb(189, 18, 73));
    expect(c.btn).toBe(toRgb(189, 18, 73));
    expect(c.btn2).toBe(c.btn); // all three treatment buttons share the card colour
    expect(c.ink).toBe(toRgb(170, 20, 24));
  });
  it("treatment buttons sit directly below the search bar, in RTL order", async () => {
    const search = await page.locator('input[type="search"]').boundingBox();
    const row = await page.getByTestId("global-treatments").boundingBox();
    expect(row!.y).toBeGreaterThan(search!.y);
    expect(row!.y - (search!.y + search!.height)).toBeLessThan(30);
    const labels = await page.getByTestId("global-treatments").locator("button").allTextContents();
    expect(labels).toEqual(["השקיתי הכל", "דישנתי הכל", "טיפלתי בהכל"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

const ev = async (type: string, plantId?: string) => (await records(A)).events.filter((e) => e.type === type && !e.deletedAt && (!plantId || e.plantId === plantId));
const toast = () => page.locator('[role="status"]').last();

describe("collection: grouping, counts, varieties, locations", () => {
  it("type cards show real counts; the archived seedling is nowhere", async () => {
    const cards = await page.getByTestId("type-card").allTextContents();
    expect(cards.join("|")).toContain("אלוקסיה5 צמחים · 3 זנים");
    expect(cards.join("|")).toContain("מונסטרה");
    expect(await body()).not.toContain("שמיר");
  });
  it("a type opens to its varieties; a variety accordion reveals numbered individual plants", async () => {
    await page.getByTestId("type-card").filter({ hasText: "אלוקסיה" }).click();
    await page.getByTestId("type-detail").waitFor();
    const vars = await page.getByTestId("variety").evaluateAll((els) => els.map((e) => e.getAttribute("data-key")));
    expect(vars).toEqual(expect.arrayContaining(["alocasia|frydek", "alocasia|regal shields", "alocasia|black velvet"]));
    await page.getByTestId("variety").filter({ hasText: "Frydek" }).locator("button[aria-expanded]").click();
    await expect.poll(async () => (await page.getByTestId("variety").filter({ hasText: "Frydek" }).getByTestId("plant-card").allTextContents()).join("|")).toContain("אלוקסיה Frydek 2");
    await shot("type-detail");
  });
  it("returning from a plant keeps the open accordion, view and scroll", async () => {
    await page.getByTestId("variety").filter({ hasText: "Frydek" }).getByTestId("plant-card").first().click();
    await page.getByTestId("plant-page").waitFor();
    await page.goBack();
    await page.getByTestId("type-detail").waitFor();
    expect(await page.getByTestId("variety").filter({ hasText: "Frydek" }).locator("button[aria-expanded]").getAttribute("aria-expanded")).toBe("true");
  });
  it("by-location view groups every plant including ללא מיקום", async () => {
    await go("/");
    await page.getByRole("radio", { name: "לפי מיקום" }).click();
    const cards = (await page.getByTestId("location-card").allTextContents()).join("|");
    expect(cards).toContain("סלון3 צמחים");
    expect(cards).toContain("חדר שינה");
    expect(cards).toContain("ללא מיקום3 צמחים");
    await page.getByTestId("location-card").filter({ hasText: "ללא מיקום" }).click();
    await expect.poll(async () => (await page.getByTestId("plant-card").count())).toBe(3);
    await go("/");
    await page.getByRole("radio", { name: "לפי סוג" }).click();
  });
  it("search across Hebrew, Latin and nickname; filters combine; state survives opening a plant", async () => {
    await page.getByRole("searchbox", { name: "חיפוש באוסף" }).fill("מוצי");
    await expect.poll(async () => page.getByTestId("plant-card").count()).toBe(1);
    await page.getByRole("searchbox", { name: "חיפוש באוסף" }).fill("micholitziana");
    await expect.poll(async () => page.getByTestId("plant-card").count()).toBe(2);
    await page.getByTestId("plant-card").first().click();
    await page.getByTestId("plant-page").waitFor();
    await page.goBack();
    await expect.poll(async () => page.getByRole("searchbox", { name: "חיפוש באוסף" }).inputValue()).toBe("micholitziana");
    expect(await page.getByTestId("plant-card").count()).toBe(2);
    await page.getByRole("searchbox", { name: "חיפוש באוסף" }).fill("");
    await page.getByTestId("open-filters").click();
    await page.getByTestId("filter-sheet").getByRole("button", { name: "כולל מחיר לא ידוע" }).click();
    await page.getByRole("button", { name: "הצגת תוצאות" }).click();
    await expect.poll(async () => page.getByTestId("plant-card").count()).toBe(3); // velvet + 2 legacy
    await page.getByTestId("open-filters").click();
    await page.getByRole("button", { name: "ניקוי סינון" }).click();
    await page.getByRole("button", { name: "הצגת תוצאות" }).click();
  });
});

describe("treatments", () => {
  it("global watering: confirmation shows the real count; records exist for every active plant even with a search active; undo removes them", async () => {
    await page.getByRole("searchbox", { name: "חיפוש באוסף" }).fill("Frydek"); // filtering must not narrow a global action
    await page.getByTestId("treat-watering").click();
    await expect.poll(async () => (await page.getByTestId("confirm-dialog").textContent()) ?? "").toContain("כל 7 הצמחים");
    await page.getByRole("button", { name: "תיעוד ל־7 צמחים" }).click();
    await expect.poll(() => toast().textContent(), { timeout: 15_000 }).toContain("7 צמחים");
    const w = await ev("watering");
    expect(w).toHaveLength(7);
    expect(new Set(w.map((e) => e.plantId))).not.toContain("seedling-1");
    expect(new Set(w.map((e) => e.occurredAt)).size).toBe(1);
    await toast().getByRole("button", { name: "ביטול" }).click();
    await expect.poll(async () => (await ev("watering")).length, { timeout: 15_000 }).toBe(0);
    await page.getByRole("searchbox", { name: "חיפוש באוסף" }).fill("");
  });
  it("individual treatments on the plant page update the last dates and the journal", async () => {
    await go(`/plant/${ids.frydek1}`);
    await page.getByTestId("plant-page").waitFor();
    expect(await page.getByTestId("last-watering").textContent()).toBe("טרם תועד");
    await page.getByTestId("plant-treatments").getByTestId("treat-watering").click();
    await expect.poll(async () => page.getByTestId("last-watering").textContent(), { timeout: 15_000 }).not.toBe("טרם תועד");
    expect(await ev("watering", ids.frydek1)).toHaveLength(1);
    expect(await ev("watering", ids.frydek2)).toHaveLength(0); // only this plant
    await page.getByTestId("plant-treatments").getByTestId("treat-pest").click();
    await page.getByLabel("חומר או מוצר").fill("שמן נים");
    await page.getByRole("button", { name: "שמירה" }).click();
    await expect.poll(async () => (await ev("pest_treatment", ids.frydek1))[0]?.payload, { timeout: 15_000 }).toMatchObject({ product: "שמן נים" });
    await page.getByRole("tab", { name: "יומן" }).click();
    await expect.poll(body).toContain("שמן נים");
    await shot("journal");
  });
  it("retrospective entry, edit and delete recalculate the last date", async () => {
    await page.getByRole("button", { name: "טיפול בדיעבד" }).click();
    await page.getByTestId("entry-sheet").getByRole("combobox").selectOption("fertilizing");
    await page.getByLabel("תאריך ושעה").fill("2026-10-05T09:30");
    await page.getByRole("button", { name: "שמירה" }).click();
    await expect.poll(async () => page.getByTestId("last-fertilizing").textContent(), { timeout: 15_000 }).toBe(new Date("2026-10-05T09:30:00").toLocaleDateString("he-IL"));
    const entry = page.getByTestId("journal-entry").filter({ hasText: "דישון" });
    await entry.getByRole("button", { name: "עריכה" }).click();
    await page.getByLabel("תאריך ושעה").fill("2026-10-07T10:00");
    await page.getByRole("button", { name: "שמירה" }).click();
    await expect.poll(async () => page.getByTestId("last-fertilizing").textContent(), { timeout: 15_000 }).toBe(new Date("2026-10-07T10:00:00").toLocaleDateString("he-IL"));
    await page.getByTestId("journal-entry").filter({ hasText: "דישון" }).getByRole("button", { name: "מחיקה" }).click();
    await page.getByTestId("confirm-dialog").getByRole("button", { name: "מחיקה" }).click();
    await expect.poll(async () => page.getByTestId("last-fertilizing").textContent(), { timeout: 15_000 }).toBe("טרם תועד");
    const all = (await records(A)).events.filter((e) => e.plantId === ids.frydek1);
    expect(lastTreatments(all).fertilizing).toBeNull();
  });
  it("a manual journal note", async () => {
    await page.getByRole("button", { name: "רשומה חדשה" }).click();
    await page.getByTestId("entry-sheet").getByRole("textbox").last().fill("עלה חדש נפתח");
    await page.getByRole("button", { name: "שמירה" }).click();
    await expect.poll(body, { timeout: 15_000 }).toContain("עלה חדש נפתח");
  });
});

describe("plants: add, draft, quick-add, edit, delete", () => {
  it("adds a new plant with suggestions; the number is assigned automatically; a journal entry exists", async () => {
    await go("/");
    await page.getByTestId("fab-add").click();
    await page.getByTestId("plant-form").waitFor();
    await page.getByTestId("field-type").fill("מונס");
    await page.getByTestId("suggestions").getByRole("button").filter({ hasText: "מונסטרה" }).first().click();
    await page.getByTestId("field-variety").fill("Thai Constellation");
    await page.getByTestId("field-price").fill("390");
    await page.getByTestId("save-plant").click();
    await page.getByTestId("plant-page").waitFor({ timeout: 15_000 });
    expect(await page.getByTestId("plant-name").textContent()).toContain("מונסטרה Thai Constellation 2");
    const { plants, events } = await records(A);
    const created = buildCollection(plants).find((i) => i.name === "מונסטרה Thai Constellation 2")!;
    expect(created.plant.purchasePrice).toBe(390);
    expect(events.filter((e) => e.plantId === created.plant.id && e.type === "plant_created")).toHaveLength(1);
    ids.thai2 = created.plant.id;
  });
  it("an unfinished form is kept as a draft (not a plant) and can be resumed or discarded", async () => {
    await go("/add");
    await page.getByTestId("plant-form").waitFor();
    await page.getByTestId("field-type").fill("הויה");
    await page.getByTestId("field-variety").fill("Carnosa טיוטה");
    await page.waitForTimeout(700);
    await go("/");
    await page.getByTestId("collection").waitFor();
    expect(buildCollection((await records(A)).plants).some((i) => i.c.varietyLabel === "Carnosa טיוטה")).toBe(false);
    await go("/add");
    await page.getByTestId("draft-banner").waitFor({ timeout: 10_000 });
    await page.getByRole("button", { name: "המשך הטיוטה" }).click();
    expect(await page.getByTestId("field-variety").inputValue()).toBe("Carnosa טיוטה");
    await page.reload();
    await page.getByTestId("draft-banner").waitFor({ timeout: 15_000 });
    await page.getByRole("button", { name: "מחיקת הטיוטה" }).click();
    await page.reload();
    await page.getByTestId("plant-form").waitFor({ timeout: 15_000 });
    await page.waitForTimeout(500);
    expect(await page.getByTestId("draft-banner").count()).toBe(0);
  });
  it("quick-add from a variety copies only the chosen details, never the purchase price", async () => {
    await go(`/add?from=${ids.frydek1}`);
    await page.getByTestId("copy-details").waitFor({ timeout: 15_000 });
    expect(await page.getByTestId("field-type").inputValue()).toBe("אלוקסיה");
    expect(await page.getByTestId("field-variety").inputValue()).toBe("Frydek");
    await page.getByTestId("copy-details").getByLabel("מיקום").check();
    await page.getByTestId("copy-details").getByLabel("מצע").check();
    expect(await page.getByTestId("field-price").inputValue()).toBe("");
    await page.getByTestId("save-plant").click();
    await page.getByTestId("plant-page").waitFor({ timeout: 15_000 });
    expect(await page.getByTestId("plant-name").textContent()).toContain("אלוקסיה Frydek 3");
    const p = buildCollection((await records(A)).plants).find((i) => i.name === "אלוקסיה Frydek 3")!.plant;
    const src = (await records(A)).plants.find((x) => x.id === ids.frydek1)!;
    expect([p.locationId, p.substrate]).toEqual([src.locationId, src.substrate]);
    expect([p.purchasePrice ?? null, p.store ?? null, p.nickname ?? null]).toEqual([null, null, null]);
    expect(p.id).not.toBe(src.id);
    ids.frydek3 = p.id;
  });
  it("edits details; classification change keeps the same plant, journal and photos", async () => {
    await go(`/plant/${ids.birkin}/edit`);
    await page.getByTestId("plant-form").waitFor();
    await page.getByTestId("field-variety").fill("White Wave");
    await page.getByTestId("field-location").selectOption({ label: "חדר שינה" });
    await page.getByTestId("save-plant").click();
    await page.getByTestId("plant-page").waitFor({ timeout: 15_000 });
    expect(await page.getByTestId("plant-name").textContent()).toContain("פילודנדרון White Wave 1");
    const { events, all } = await records(A);
    expect(events.filter((e) => e.plantId === ids.birkin).map((e) => e.type)).toEqual(expect.arrayContaining(["plant_created", "type_changed", "location_changed"]));
    expect(all.filter((r) => r.entity === "photo" && r.data.plantId === ids.birkin)).toHaveLength(1);
  });
  it("delete asks for confirmation; undo restores", async () => {
    await page.getByTestId("plant-menu").click();
    await page.getByRole("button", { name: "מחיקת הצמח" }).click();
    await page.getByTestId("confirm-dialog").getByRole("button", { name: "מחיקה" }).click();
    await page.getByTestId("collection").waitFor({ timeout: 15_000 });
    expect((await records(A)).plants.find((p) => p.id === ids.birkin)!.deletedAt).toBeTruthy();
    await toast().getByRole("button", { name: "ביטול" }).click();
    await expect.poll(async () => (await records(A)).plants.find((p) => p.id === ids.birkin)!.deletedAt ?? null, { timeout: 15_000 }).toBeNull();
  });
});

describe("bulk editing", () => {
  it("long-press enters selection mode without opening the plant; only chosen fields change; undo restores", async () => {
    await go(`/type/alocasia`);
    await page.getByTestId("type-detail").waitFor();
    const fr = page.getByTestId("variety").filter({ hasText: "Frydek" });
    if ((await fr.locator("button[aria-expanded]").getAttribute("aria-expanded")) !== "true") await fr.locator("button[aria-expanded]").click();
    const card = fr.getByTestId("plant-card").first();
    await card.waitFor();
    await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(300);
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
    await shot("after-long-press");
    await page.getByTestId("selection-bar").waitFor({ timeout: 8000 });
    expect(page.url()).toContain("/type/alocasia"); // not navigated
    await fr.getByRole("button", { name: "בחירת כל הזן" }).click();
    await expect.poll(async () => (await page.getByTestId("selection-bar").textContent()) ?? "").toContain("נבחרו 3");
    await page.getByTestId("selection-bar").getByRole("button", { name: "עריכה" }).click();
    await page.getByTestId("bulk-store").getByRole("combobox").selectOption("set");
    await page.getByTestId("bulk-store").getByRole("textbox").fill("יריד צמחים");
    await page.getByTestId("bulk-substrate").getByRole("combobox").selectOption("clear");
    await page.getByRole("button", { name: "תצוגה מקדימה ושמירה" }).click();
    const dlg = (await page.getByTestId("confirm-dialog").textContent()) ?? "";
    expect(dlg).toContain("3 צמחים"); expect(dlg).toContain("יריד צמחים");
    await page.getByRole("button", { name: "עדכון 3 צמחים" }).click();
    await expect.poll(async () => (await records(A)).plants.filter((p) => [ids.frydek1, ids.frydek2, ids.frydek3].includes(p.id) && p.store === "יריד צמחים").length, { timeout: 15_000 }).toBe(3);
    const after = (await records(A)).plants.filter((p) => [ids.frydek1, ids.frydek2, ids.frydek3].includes(p.id));
    expect(after.every((p) => (p.substrate ?? null) === null)).toBe(true);
    expect(after.find((p) => p.id === ids.frydek1)!.purchasePrice).toBe(120); // untouched
    expect(after.find((p) => p.id === ids.frydek1)!.nickname).toBe("מוצי");
    await toast().getByRole("button", { name: "ביטול" }).click();
    await expect.poll(async () => (await records(A)).plants.find((p) => p.id === ids.frydek1)!.store, { timeout: 15_000 }).toBe("משתלת הגן");
    expect((await records(A)).plants.find((p) => p.id === ids.frydek1)!.substrate).toBe("אדמה ופרלייט");
  });
  it("the explicit selection button is an accessible alternative to long-press", async () => {
    await go("/");
    await page.getByTestId("select-mode").click();
    await page.getByTestId("selection-bar").waitFor();
    await page.getByTestId("selection-bar").getByRole("button", { name: "בחירת כל האוסף" }).click();
    expect((await page.getByTestId("selection-bar").textContent()) ?? "").toContain("נבחרו 9");
    await page.getByRole("button", { name: "יציאה ממצב בחירה" }).first().click();
  });
});

describe("gallery", () => {
  it("uploads several photos at once, shows upload state honestly, sets the primary and a variety representative", async () => {
    await go(`/plant/${ids.frydek2}?tab=gallery`);
    await page.getByTestId("gallery").waitFor({ timeout: 15_000 });
    await page.getByTestId("gallery-library").setInputFiles([
      { name: "a.jpg", mimeType: "image/jpeg", buffer: jpeg }, { name: "b.jpg", mimeType: "image/jpeg", buffer: jpeg },
    ]);
    await expect.poll(async () => page.getByTestId("gallery-photo").count(), { timeout: 15_000 }).toBe(2);
    await expect.poll(async () => (await records(A)).all.filter((r) => r.entity === "photo" && r.data.plantId === ids.frydek2 && r.data.uploadState === "uploaded").length, { timeout: 30_000 }).toBe(2);
    expect((await records(A)).events.filter((e) => e.plantId === ids.frydek2 && e.type === "photo_added")).toHaveLength(2);
    await page.getByTestId("gallery-photo").nth(1).click();
    await page.getByTestId("photo-viewer").waitFor();
    await page.getByRole("button", { name: "קביעה כראשית" }).click();
    await expect.poll(async () => (await records(A)).plants.find((p) => p.id === ids.frydek2)!.mainPhotoId ?? null, { timeout: 15_000 }).not.toBeNull();
    await page.getByRole("button", { name: "מייצגת לזן" }).click();
    await expect.poll(async () => ((await records(A)).all.find((r) => r.entity === "profile")?.data.representatives as { varieties?: Record<string, string> } | undefined)?.varieties?.["alocasia|frydek"] ?? null, { timeout: 15_000 }).toBe((await records(A)).plants.find((p) => p.id === ids.frydek2)!.mainPhotoId);
    await page.keyboard.press("Escape");
    await shot("gallery");
  });
  it("deleting the primary photo falls back gracefully", async () => {
    await page.getByTestId("gallery-photo").first().click();
    await page.getByRole("button", { name: "מחיקת התמונה" }).click();
    await page.getByTestId("confirm-dialog").getByRole("button", { name: "מחיקה" }).click();
    await expect.poll(async () => page.getByTestId("gallery-photo").count(), { timeout: 15_000 }).toBe(1);
    expect(consoleErrors).toEqual([]);
  });
});

describe("wishlist", () => {
  it("summary shows the count and the known estimated value; unknown prices are not zero", async () => {
    await page.getByTestId("bottom-nav").getByText("רשימת משאלות").click();
    await page.getByTestId("wishlist").waitFor();
    const s = (await page.getByTestId("wishlist-summary").textContent()) ?? "";
    expect(s).toContain("2 פריטים"); expect(s).toContain("300"); expect(s).toContain("1 בלי מחיר ידוע");
    expect(await body()).toContain("מחיר לא ידוע");
    await shot("wishlist");
  });
  it("transfer: the actual price is entered (the estimate is only suggested); the item leaves the list only after the plant exists", async () => {
    await page.getByText("פילודנדרון Pink Princess").click();
    await page.getByRole("button", { name: "קניתי — העברה לאוסף" }).click();
    await page.getByTestId("plant-form").waitFor();
    expect(await page.getByTestId("field-type").inputValue()).toBe("פילודנדרון");
    expect(await page.getByTestId("field-variety").inputValue()).toBe("Pink Princess");
    expect(await page.getByTestId("field-price").inputValue()).toBe(""); // not silently the estimate
    await page.getByTestId("field-price").fill("280");
    await page.getByTestId("save-plant").click();
    await page.getByTestId("plant-page").waitFor({ timeout: 15_000 });
    expect(await page.getByTestId("plant-name").textContent()).toContain("פילודנדרון Pink Princess 1");
    const wl = (await records(A)).all.filter((r) => r.entity === "wishlist");
    expect(wl.filter((w) => !w.data.purchasedAt)).toHaveLength(1);
    await page.getByTestId("bottom-nav").getByText("רשימת משאלות").click();
    await expect.poll(async () => (await page.getByTestId("wishlist-summary").textContent()) ?? "").toContain("פריט אחד");
  });
  it("add and delete items", async () => {
    await page.getByRole("button", { name: "הוספה לרשימה" }).click();
    await page.getByTestId("wishlist-form").waitFor();
    await page.getByLabel("סוג").fill("אנתוריום");
    await page.getByLabel("מחיר משוער (₪)").fill("150");
    await page.getByRole("button", { name: "הוספה לרשימה" }).click();
    await page.getByTestId("wishlist").waitFor({ timeout: 15_000 });
    await expect.poll(async () => (await page.getByTestId("wishlist-summary").textContent()) ?? "").toContain("2 פריטים");
    await page.getByText("אנתוריום").click();
    await page.getByRole("button", { name: "הסרה מהרשימה" }).click();
    await page.getByTestId("confirm-dialog").getByRole("button", { name: "הסרה" }).click();
    await expect.poll(async () => (await page.getByTestId("wishlist-summary").textContent()) ?? "", { timeout: 15_000 }).toContain("פריט אחד");
  });
});

describe("statistics and hidden prices", () => {
  it("all statistics come from the records (unknown prices excluded from the average)", async () => {
    await page.getByTestId("bottom-nav").getByText("סטטיסטיקות").click();
    await page.getByTestId("stats").waitFor();
    const { plants } = await records(A);
    const items = buildCollection(plants);
    const known = items.map((i) => i.plant.purchasePrice).filter((x): x is number => typeof x === "number");
    const total = known.reduce((a, b) => a + b, 0);
    const t = (await page.getByTestId("stat-totals").textContent()) ?? "";
    expect(t).toContain(String(items.length));
    const money = (await page.getByTestId("money").textContent()) ?? "";
    expect(money).toContain(new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(total));
    expect(money).toContain("מונסטרה Thai Constellation 1"); // most expensive (450)
    for (const id of ["by-type", "by-variety", "by-location", "growth", "wish-stats"]) expect(await page.getByTestId(id).count(), id).toBe(1);
    await shot("stats");
  });
  it("hiding prices masks every money value (stats, plant page, wishlist) without changing stored values", async () => {
    await page.getByTestId("toggle-prices").click();
    await expect.poll(async () => (await page.getByTestId("money").textContent()) ?? "").toContain("•••");
    expect((await body()).match(/₪/g) ?? []).toHaveLength(0);
    await page.getByTestId("bottom-nav").getByText("רשימת משאלות").click();
    await page.getByTestId("wishlist").waitFor();
    expect(await body()).not.toContain("₪");
    await go(`/plant/${ids.thai}`);
    await page.getByTestId("details").waitFor();
    expect(await page.getByTestId("details").textContent()).toContain("•••");
    expect((await records(A)).plants.find((p) => p.id === ids.thai)!.purchasePrice).toBe(450);
    await go("/stats");
    await page.getByTestId("toggle-prices").click();
    await expect.poll(async () => (await page.getByTestId("money").textContent()) ?? "").toContain("₪");
  });
});

describe("assistant", () => {
  it("answers from the collection; a change is a card; confirming writes real records; history lists it; nothing changes on cancel", async () => {
    h.assistant = (prompt) => {
      if (prompt.includes("השקיתי את כל האלוקסיות")) {
        return { reply: "לתעד השקיה ל־6 צמחי אלוקסיה?", action: { kind: "treatment", plants: ["P1", "P2", "P3", "P4", "P5", "P6"], all_plants: false, treatment: "watering", at: null, product: null, notes: null, set: [], fields: { typeName: null, variety: null, scientificName: null, nickname: null, purchaseDate: null, purchasePrice: null, store: null, location: null, potDiameterCm: null, substrate: null, note: null }, event: null, text: null, wishlist: null, use_wishlist_photo: false, location_name: null } };
      }
      return { reply: "יש לך 6 צמחי אלוקסיה.", action: null };
    };
    await go("/");
    await page.getByTestId("fab-ai").click();
    await page.getByTestId("assistant").waitFor();
    await page.getByLabel("הודעה לעוזר").fill("כמה אלוקסיות יש לי?");
    await page.getByRole("button", { name: "שליחה" }).click();
    await expect.poll(body, { timeout: 20_000 }).toContain("יש לך 6 צמחי אלוקסיה.");
    const system = JSON.stringify(h.anthropic.at(-1)!.body.system);
    expect(system).not.toContain("שמיר"); expect(system).not.toContain("סודי של B");
    const before = (await ev("watering")).length;
    await page.getByLabel("הודעה לעוזר").fill("השקיתי את כל האלוקסיות");
    await page.getByRole("button", { name: "שליחה" }).click();
    await page.getByTestId("proposal").last().waitFor({ timeout: 20_000 });
    expect((await ev("watering")).length).toBe(before); // nothing before confirmation
    await shot("assistant-card");
    await page.getByTestId("proposal-confirm").last().click();
    await expect.poll(async () => page.getByTestId("proposal-result").last().textContent(), { timeout: 20_000 }).toContain("6 צמחים");
    expect((await ev("watering")).length - before).toBe(6);
    await page.keyboard.press("Escape");
    await go("/settings/ai-history");
    await page.getByTestId("ai-history").waitFor({ timeout: 15_000 });
    expect(await page.getByTestId("ai-history").textContent()).toContain("השקיתי את כל האלוקסיות");
  });
  it("closing the assistant returns to the same screen", async () => {
    await go(`/type/alocasia`);
    await page.getByTestId("type-detail").waitFor();
    await page.getByTestId("fab-ai").click();
    await page.getByTestId("assistant").waitFor();
    await page.keyboard.press("Escape");
    expect(page.url()).toContain("/type/alocasia");
    expect(await page.getByTestId("type-detail").count()).toBe(1);
  });
});

describe("settings, export, design, redirects, isolation", () => {
  it("settings shows the approved areas and no removed ones", async () => {
    await go("/settings");
    await page.getByTestId("settings-name").waitFor();
    const t = await body();
    for (const x of ["השם שלי", "מראה", "תצוגת האוסף", "מיון ברירת מחדל", "סוגים וזנים", "מיקומים", "מצעים", "ייצוא ל־Excel ו־CSV", "גיבוי ושחזור", "היסטוריית פעולות העוזר", "ניהול הנתונים האישיים"]) expect(t, x).toContain(x);
    for (const x of ["חיות מחמד", "ניסיון", "תזכורות", "התראות"]) expect(t, x).not.toContain(x);
  });
  it("renaming and deleting a location never deletes plants", async () => {
    await go("/settings/locations");
    await page.getByTestId("location-row").first().waitFor();
    const n = (await records(A)).plants.filter((p) => !p.deletedAt).length;
    const row = page.getByTestId("location-row").filter({ hasText: "חדר שינה" });
    await row.getByRole("button", { name: "מחיקה" }).click();
    expect((await page.getByTestId("confirm-dialog").textContent()) ?? "").toContain("לא נמחקים");
    await page.getByTestId("confirm-dialog").getByRole("button", { name: "מחיקה" }).click();
    await expect.poll(async () => page.getByTestId("location-row").filter({ hasText: "חדר שינה" }).count(), { timeout: 15_000 }).toBe(0);
    expect((await records(A)).plants.filter((p) => !p.deletedAt).length).toBe(n);
  });
  it("exports Excel and CSV with Hebrew data", async () => {
    await go("/settings/export");
    const [x] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-xlsx").click()]);
    const xbuf = Buffer.from(await (await import("node:fs/promises")).readFile((await x.path())!));
    expect(xbuf.subarray(0, 2).toString()).toBe("PK");
    expect(xbuf.includes(Buffer.from("rightToLeft=\"1\""))).toBe(true);
    expect(xbuf.includes(Buffer.from("אלוקסיה"))).toBe(true);
    const [c] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-csv").click()]);
    const csv = (await (await import("node:fs/promises")).readFile((await c.path())!)).toString("utf8");
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("אלוקסיה Frydek 1");
    expect(csv).not.toContain("שמיר");
  });
  it("dark mode is derived from the palette; the light palette stays intact", async () => {
    await go("/settings");
    await page.getByText("כהה", { exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);
    await go("/");
    await page.getByTestId("collection").waitFor();
    await shot("collection-dark");
    await go("/settings");
    await page.getByText("בהיר", { exact: true }).click();
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(199, 219, 202)"); // = hsl(128, 22%, 82%)
  });
  it("removed features redirect into the collection; no horizontal overflow; no console errors", async () => {
    for (const p of ["/today", "/find", "/tools/light", "/locations", "/botanist", "/identify", "/diagnose", "/onboarding/1"]) {
      await page.goto(`${proxy.base}${p}`);
      await page.getByTestId("collection").waitFor({ timeout: 20_000 });
      expect(new URL(page.url()).pathname, p).toBe("/");
    }
    for (const p of ["/", "/wishlist", "/stats", "/settings", `/plant/${ids.frydek1}`, "/add"]) {
      await go(p); await page.waitForTimeout(300);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), p).toBe(true);
    }
    expect(consoleErrors).toEqual([]);
  });
  it("another user on the same device sees only their own (empty-ish) collection", async () => {
    await ctx.clearCookies();
    await ctx.addCookies([{ name: "tu", value: "B", url: proxy.base }]);
    await page.goto(`${proxy.base}/`);
    await page.getByTestId("collection").waitFor({ timeout: 30_000 });
    await expect.poll(async () => (await page.getByTestId("summary").textContent()) ?? "", { timeout: 15_000 }).toContain("צמח אחד");
    const t = await body();
    expect(t).toContain("קקטוס");
    for (const x of ["אלוקסיה", "מונסטרה", "Frydek"]) expect(t).not.toContain(x);
  });
});
