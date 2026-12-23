import { buildCollection, formatDate, knownPrice, lastTreatments, purchaseDay, wishlistName } from "../../shared/collection.ts";
import { db } from "./db.ts";
import { apiJson } from "./sync.ts";

// Excel (.xlsx) and CSV export of the signed-in user's collection, built on the device from the actual records.
// No library: CSV with a UTF-8 BOM (Hebrew opens correctly in Excel); XLSX as a minimal store-only ZIP of
// SpreadsheetML with inline strings and right-to-left sheets.

const HEAD = ["מזהה", "סוג", "זן", "מספר", "שם", "כינוי", "שם מדעי", "תאריך רכישה", "מחיר רכישה (₪)", "חנות / מקור", "מיקום", "גודל עציץ (ס״מ)", "מצע", "הערות", "השקיה אחרונה", "דישון אחרון", "טיפול מזיקים אחרון", "נוסף ל־Leafling"];
type Cell = string | number | null;

export async function collectionRows(): Promise<{ plants: Cell[][]; wishlist: Cell[][] }> {
  const [plants, events, locations, wish] = await Promise.all([db.plants.toArray(), db.events.toArray(), db.locations.toArray(), db.wishlist.toArray()]);
  const items = buildCollection(plants).sort((a, b) => a.name.localeCompare(b.name, "he", { numeric: true }));
  const byPlant = new Map<string, typeof events>();
  for (const e of events) { if (!byPlant.has(e.plantId)) byPlant.set(e.plantId, []); byPlant.get(e.plantId)!.push(e); }
  const loc = new Map(locations.filter((l) => !l.deletedAt).map((l) => [l.id, l.name]));
  const rows: Cell[][] = [HEAD];
  for (const i of items) {
    const p = i.plant;
    const lt = lastTreatments(byPlant.get(p.id) ?? []);
    rows.push([p.id, i.c.typeLabel, i.c.varietyLabel, i.number, i.name, p.nickname ?? "", p.scientificName ?? "", purchaseDay(p) ?? "", knownPrice(p), p.store ?? "",
      (p.locationId && loc.get(p.locationId)) || "ללא מיקום", p.potDiameterCm ?? null, p.substrate ?? "", p.note ?? "",
      lt.watering ? formatDate(lt.watering) : "", lt.fertilizing ? formatDate(lt.fertilizing) : "", lt.pest ? formatDate(lt.pest) : "", formatDate(p.createdAt)]);
  }
  const w: Cell[][] = [["סוג וזן", "שם מדעי", "מחיר משוער (₪)", "נוסף"]];
  for (const x of wish.filter((x) => !x.deletedAt && !x.purchasedAt)) w.push([wishlistName(x), x.scientificName ?? "", x.estimatedPrice ?? null, formatDate(x.createdAt)]);
  return { plants: rows, wishlist: w };
}

export function toCsv(rows: Cell[][]): Blob {
  const esc = (c: Cell) => { const s = c == null ? "" : String(c); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return new Blob(["\ufeff" + rows.map((r) => r.map(esc).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
}

// ---------- XLSX ----------
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const col = (n: number) => { let s = ""; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
function sheetXml(rows: Cell[][]): string {
  const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
    const ref = `${col(ci)}${ri + 1}`;
    if (c == null || c === "") return "";
    if (typeof c === "number") return `<c r="${ref}"><v>${c}</v></c>`;
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(c)}</t></is></c>`;
  }).join("")}</row>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" rightToLeft="1"/></sheetViews><sheetData>${body}</sheetData></worksheet>`;
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files: { name: string; data: string }[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)] as BlobPart[], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
export function toXlsx(sheets: { name: string; rows: Cell[][] }[]): Blob {
  const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`;
  const root = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  return zip([
    { name: "[Content_Types].xml", data: types }, { name: "_rels/.rels", data: root }, { name: "xl/workbook.xml", data: wb },
    { name: "xl/_rels/workbook.xml.rels", data: rels }, ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.rows) })),
  ]);
}

export async function shareOrDownload(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch { /* cancelled → download */ } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- backup (JSON of every record of THIS user, from the server) ----------
export async function backupJson(): Promise<{ blob: Blob; count: number }> {
  const records: unknown[] = [];
  let since = 0;
  for (let i = 0; i < 1000; i++) {
    const r = await apiJson<{ records: unknown[]; more: boolean; until: number }>(`/api/v1/sync/pull?since=${since}`);
    records.push(...r.records); since = r.until;
    if (!r.more) break;
  }
  const manifest = { format: "leafling-export", version: 2, exportedAt: new Date().toISOString(), recordCount: records.length, note: "גיבוי נתונים (ללא קובצי התמונות עצמם)." };
  return { blob: new Blob([JSON.stringify({ manifest, records }, null, 1)], { type: "application/json" }), count: records.length };
}
export function parseBackup(text: string): { entity: string; id: string; data: Record<string, unknown> }[] {
  const j = JSON.parse(text) as { manifest?: { format?: string }; records?: { entity: string; id: string; data: Record<string, unknown> }[] };
  if (j?.manifest?.format !== "leafling-export" || !Array.isArray(j.records)) throw new Error("not_a_backup");
  return j.records.filter((r) => r && typeof r.entity === "string" && typeof r.id === "string" && r.data && typeof r.data === "object");
}
