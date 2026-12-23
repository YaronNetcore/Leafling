import { useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  TREATMENT_LABEL, UNKNOWN, activeFilterCount, cleanName, formatPrice, normalizeName, type CollectionFilters, type CollectionPlant,
  type TreatmentKind, type VarietyGroup,
} from "../../shared/collection.ts";
import type { PlantFields } from "../../shared/ops.ts";
import type { CollectionSort, Location, Photo } from "../../shared/types.ts";
import { errorText, runOp, undoOp } from "../data/ops.ts";
import { primaryPhotoId, useLocations, usePhotos, useProfile, useSubstrates } from "../data/store.ts";
import { getUi, setUi, useUi } from "../data/ui-state.ts";
import { Icon, type IconName } from "./icons.tsx";
import { Button, Chip, Field, Input, Photo as PhotoImg, Select, Sheet, Textarea, cx, useConfirm, useToast } from "./ui.tsx";

// ---------- treatments ----------
const T_ICON: Record<TreatmentKind, IconName> = { watering: "drop", fertilizing: "sprout", pest: "bug" };
const GLOBAL_LABEL: Record<TreatmentKind, string> = { watering: "השקיתי הכל", fertilizing: "דישנתי הכל", pest: "טיפלתי בהכל" };
const ONE_LABEL: Record<TreatmentKind, string> = { watering: "השקיתי", fertilizing: "דישנתי", pest: "טיפלתי במזיקים" };
const ORDER: TreatmentKind[] = ["watering", "fertilizing", "pest"];

export function useTreatment() {
  const toast = useToast();
  return async (kind: TreatmentKind, target: "all" | string[], extra: { product?: string | null; notes?: string | null; at?: string | null } = {}) => {
    try {
      const r = await runOp({ kind: "treatment.log", treatment: kind, target, product: extra.product ?? null, notes: extra.notes ?? null, at: extra.at ?? null }, `treat:${kind}:${target === "all" ? "all" : target.join(",")}`);
      toast(r.summary, { label: "ביטול", run: () => { void undoOp(r.opId).then((u) => toast(u.summary), (e) => toast(errorText(e))); } });
      return r;
    } catch (e) { toast(errorText(e)); return null; }
  };
}

function PestSheet({ open, onClose, title, onSave }: { open: boolean; onClose: () => void; title: string; onSave: (product: string, notes: string) => Promise<void> }) {
  const [product, setProduct] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="space-y-3">
        <Field label="חומר או מוצר" optional><Input value={product} onChange={(e) => setProduct(e.target.value)} placeholder="למשל: שמן נים" /></Field>
        <Field label="הערות" optional><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Button className="w-full" loading={busy} onClick={async () => { setBusy(true); try { await onSave(product.trim(), notes.trim()); setProduct(""); setNotes(""); onClose(); } finally { setBusy(false); } }}>שמירה</Button>
      </div>
    </Sheet>
  );
}

function TreatmentButton({ kind, label, onClick, busy }: { kind: TreatmentKind; label: string; onClick: () => void; busy?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={busy} data-testid={`treat-${kind}`}
      className="pressable flex min-h-16 flex-1 flex-col items-center justify-center gap-1 rounded-2xl bg-card px-1 py-2 text-[13.5px] font-semibold leading-tight text-ink disabled:opacity-60">
      {busy ? <span className="size-5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Icon name={T_ICON[kind]} size={22} />}
      {label}
    </button>
  );
}

/** Three buttons that record a completed treatment for EVERY active plant (never filtered), after confirmation. */
export function GlobalTreatments({ total }: { total: number }) {
  const confirm = useConfirm();
  const treat = useTreatment();
  const [busy, setBusy] = useState<TreatmentKind | null>(null);
  const [pest, setPest] = useState(false);
  const run = async (kind: TreatmentKind, extra?: { product?: string; notes?: string }) => {
    setBusy(kind);
    try { await treat(kind, "all", extra); } finally { setBusy(null); }
  };
  const ask = async (kind: TreatmentKind) => {
    if (!total) return;
    if (kind === "pest") { setPest(true); return; }
    const ok = await confirm({ title: GLOBAL_LABEL[kind], body: `לתעד ${TREATMENT_LABEL[kind]} עבור כל ${total} הצמחים באוסף?`, confirm: `תיעוד ל־${total} צמחים` });
    if (ok) await run(kind);
  };
  return (
    <div className="flex gap-2 px-4" data-testid="global-treatments">
      {ORDER.map((k) => <TreatmentButton key={k} kind={k} label={GLOBAL_LABEL[k]} busy={busy === k} onClick={() => void ask(k)} />)}
      <PestSheet open={pest} onClose={() => setPest(false)} title={`טיפול במזיקים לכל ${total} הצמחים`} onSave={async (product, notes) => {
        const ok = await confirm({ title: "טיפלתי בהכל", body: `לתעד טיפול במזיקים עבור כל ${total} הצמחים באוסף?`, confirm: `תיעוד ל־${total} צמחים` });
        if (ok) await run("pest", { product, notes });
      }} />
    </div>
  );
}

/** Three buttons for ONE plant. */
export function PlantTreatments({ plantId, name }: { plantId: string; name: string }) {
  const treat = useTreatment();
  const [busy, setBusy] = useState<TreatmentKind | null>(null);
  const [pest, setPest] = useState(false);
  const run = async (kind: TreatmentKind, extra?: { product?: string; notes?: string }) => {
    setBusy(kind);
    try { await treat(kind, [plantId], extra); } finally { setBusy(null); }
  };
  return (
    <div className="flex gap-2" data-testid="plant-treatments">
      {ORDER.map((k) => <TreatmentButton key={k} kind={k} label={ONE_LABEL[k]} busy={busy === k} onClick={() => (k === "pest" ? setPest(true) : void run(k))} />)}
      <PestSheet open={pest} onClose={() => setPest(false)} title={`טיפול במזיקים — ${name}`} onSave={(product, notes) => run("pest", { product, notes })} />
    </div>
  );
}

// ---------- cards ----------
function useLongPress(onLong: () => void, onClick: () => void) {
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);
  const start = () => { fired.current = false; t.current = setTimeout(() => { fired.current = true; navigator.vibrate?.(15); onLong(); }, 480); };
  const cancel = () => { if (t.current) clearTimeout(t.current); t.current = null; };
  return {
    onPointerDown: start, onPointerUp: cancel, onPointerLeave: cancel, onPointerCancel: cancel,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: (e: React.MouseEvent) => { if (fired.current) { e.preventDefault(); fired.current = false; return; } onClick(); },
  };
}

export function PlantCard({ item, photos, hidePrices, showPrice }: { item: CollectionPlant; photos?: Photo[]; hidePrices?: boolean; showPrice?: boolean }) {
  const nav = useNavigate();
  const ui = useUi();
  const selected = ui.selected.includes(item.plant.id);
  const toggle = () => setUi((s) => ({ selected: s.selected.includes(item.plant.id) ? s.selected.filter((x) => x !== item.plant.id) : [...s.selected, item.plant.id] }));
  const press = useLongPress(() => setUi((s) => ({ selecting: true, selected: s.selected.includes(item.plant.id) ? s.selected : [...s.selected, item.plant.id] })), () => (getUi().selecting ? toggle() : nav(`/plant/${item.plant.id}`)));
  return (
    <button type="button" {...press} aria-pressed={ui.selecting ? selected : undefined} data-testid="plant-card" data-plant={item.plant.id}
      className={cx("pressable relative block w-full select-none overflow-hidden rounded-card bg-card text-start [-webkit-touch-callout:none]", selected && "ring-3 ring-ink")}>
      <PhotoImg photoId={primaryPhotoId(item.plant, photos)} className="aspect-[4/5] w-full" />
      <span className="block p-3">
        <span className="block truncate text-[16px] font-semibold text-ink"><bdi>{item.name}</bdi></span>
        {item.plant.nickname && <span className="block truncate text-[14px] text-muted">״{item.plant.nickname}״</span>}
        {showPrice && <span className="block text-[13px] text-muted">{formatPrice(item.plant.purchasePrice, hidePrices)}</span>}
      </span>
      {ui.selecting && <span className="absolute end-2 top-2 grid size-8 place-items-center rounded-full bg-bg text-ink shadow-soft"><Icon name={selected ? "checkSquare" : "square"} size={22} /></span>}
    </button>
  );
}

export function GroupCard({ title, sub, photoId, onClick, testid }: { title: string; sub: string; photoId?: string | null; onClick: () => void; testid?: string }) {
  return (
    <button type="button" onClick={onClick} data-testid={testid} className="pressable block w-full overflow-hidden rounded-card bg-card text-start">
      <PhotoImg photoId={photoId} className="aspect-[4/5] w-full" />
      <span className="block p-3">
        <span className="display block truncate text-[19px] text-ink"><bdi>{title}</bdi></span>
        <span className="block text-[14px] text-muted">{sub}</span>
      </span>
    </button>
  );
}
export const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
export const countLine = (plants: number, varieties: number) => `${plural(plants, "צמח אחד", "צמחים")} · ${plural(varieties, "זן אחד", "זנים")}`;

/** Representative photo of a group: the chosen one if it still exists among the group's photos, else the newest. */
export function representativePhoto(items: CollectionPlant[], photos: Photo[] | undefined, chosen?: string | null): string | null {
  const ids = new Set(items.map((i) => i.plant.id));
  const groupPhotos = (photos ?? []).filter((p) => p.plantId && ids.has(p.plantId) && !p.deletedAt);
  if (chosen && groupPhotos.some((p) => p.id === chosen)) return chosen;
  for (const i of items) { const pid = primaryPhotoId(i.plant, photos); if (pid && groupPhotos.some((p) => p.id === pid)) return pid; }
  return groupPhotos.sort((a, b) => (b.capturedAt ?? b.createdAt).localeCompare(a.capturedAt ?? a.createdAt))[0]?.id ?? null;
}

export function RepresentativePicker({ open, onClose, items, photos, scope, groupKey, current }: { open: boolean; onClose: () => void; items: CollectionPlant[]; photos?: Photo[]; scope: "type" | "variety"; groupKey: string; current: string | null }) {
  const toast = useToast();
  const ids = new Set(items.map((i) => i.plant.id));
  const list = (photos ?? []).filter((p) => p.plantId && ids.has(p.plantId) && !p.deletedAt).sort((a, b) => (b.capturedAt ?? b.createdAt).localeCompare(a.capturedAt ?? a.createdAt));
  const set = async (photoId: string | null) => {
    try { await runOp({ kind: "representative.set", scope, key: groupKey, photoId }); toast("התמונה המייצגת נשמרה"); onClose(); }
    catch (e) { toast(errorText(e)); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={scope === "type" ? "תמונה מייצגת לסוג" : "תמונה מייצגת לזן"}>
      {!list.length ? <p className="py-6 text-center text-muted">עוד אין תמונות לצמחים האלה. אפשר להוסיף תמונות בגלריה של כל צמח.</p> : (
        <div className="grid grid-cols-3 gap-2" data-testid="rep-picker">
          {list.map((p) => (
            <button key={p.id} type="button" onClick={() => void set(p.id)} aria-pressed={p.id === current} aria-label="בחירת התמונה" className={cx("pressable overflow-hidden rounded-xl", p.id === current && "ring-3 ring-ink")}>
              <PhotoImg photoId={p.id} className="aspect-square w-full" />
            </button>
          ))}
        </div>
      )}
      {current && <Button variant="text" className="mt-3 w-full" onClick={() => void set(null)}>בחירה אוטומטית</Button>}
    </Sheet>
  );
}

// ---------- variety accordion ----------
export function VarietyAccordion({ group, photos, reps, onQuickAdd, hidePrices }: { group: VarietyGroup; photos?: Photo[]; reps?: Record<string, string>; onQuickAdd: () => void; hidePrices?: boolean }) {
  const ui = useUi();
  const open = ui.expanded.includes(group.key);
  const [pick, setPick] = useState(false);
  const rep = representativePhoto(group.plants, photos, reps?.[group.key]);
  const ids = group.plants.map((i) => i.plant.id);
  const allSelected = ids.every((id) => ui.selected.includes(id));
  return (
    <section className="rounded-card bg-card" data-testid="variety" data-key={group.key}>
      <button type="button" aria-expanded={open} onClick={() => setUi((s) => ({ expanded: open ? s.expanded.filter((k) => k !== group.key) : [...s.expanded, group.key] }))}
        className="pressable flex w-full items-center gap-3 p-3 text-start">
        <PhotoImg photoId={rep} className="size-16 shrink-0 rounded-xl" />
        <span className="min-w-0 flex-1">
          <span className="display block truncate text-[19px] text-ink"><bdi>{group.label || "ללא זן"}</bdi></span>
          <span className="block text-[14px] text-muted">{plural(group.plants.length, "צמח אחד", "צמחים")}</span>
        </span>
        <Icon name="down" className={cx("shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      <div className="accordion-body" data-open={open}>
        <div>
          <div className="px-3 pb-3">
            {ui.selecting && (
              <Button size="sm" variant="secondary" className="mb-2 bg-bg" onClick={() => setUi((s) => ({ selected: allSelected ? s.selected.filter((x) => !ids.includes(x)) : [...new Set([...s.selected, ...ids])] }))}>
                {allSelected ? "ביטול בחירת הזן" : "בחירת כל הזן"}
              </Button>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              {group.plants.map((it) => <PlantCard key={it.plant.id} item={it} photos={photos} hidePrices={hidePrices} />)}
            </div>
            {!ui.selecting && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon="plus" className="bg-bg" onClick={onQuickAdd}>עוד צמח מהזן</Button>
                <Button size="sm" variant="secondary" icon="image" className="bg-bg" onClick={() => setPick(true)}>תמונה מייצגת</Button>
              </div>
            )}
          </div>
        </div>
      </div>
      <RepresentativePicker open={pick} onClose={() => setPick(false)} items={group.plants} photos={photos} scope="variety" groupKey={group.key} current={reps?.[group.key] ?? null} />
    </section>
  );
}

// ---------- search, filters, sort ----------
export function SearchBar({ onFilters, filterCount }: { onFilters: () => void; filterCount: number }) {
  const ui = useUi();
  return (
    <div className="flex gap-2 px-4">
      <label className="flex min-h-13 flex-1 items-center gap-2 rounded-2xl bg-card px-4">
        <Icon name="search" className="shrink-0 text-ink/70" />
        <input type="search" value={ui.query} onChange={(e) => setUi({ query: e.target.value })} placeholder="חיפוש באוסף — שם, זן, שם מדעי, כינוי" aria-label="חיפוש באוסף"
          className="min-w-0 flex-1 bg-transparent py-3 text-[16px] text-ink outline-none placeholder:text-faint" />
        {ui.query && <button type="button" aria-label="ניקוי החיפוש" onClick={() => setUi({ query: "" })}><Icon name="x" size={18} /></button>}
      </label>
      <button type="button" onClick={onFilters} aria-label={`סינון ומיון${filterCount ? ` (${filterCount} פעילים)` : ""}`} data-testid="open-filters"
        className={cx("pressable relative grid size-13 shrink-0 place-items-center rounded-2xl", filterCount ? "bg-ink text-on-ink" : "bg-card text-ink")}>
        <Icon name="filter" />
        {filterCount > 0 && <span className="absolute -end-1 -top-1 grid size-5 place-items-center rounded-full bg-card text-[11px] font-bold text-ink">{filterCount}</span>}
      </button>
    </div>
  );
}

function MultiPick({ label, options, value, onChange }: { label: string; options: { id: string; label: string }[]; value?: string[]; onChange: (v: string[]) => void }) {
  if (!options.length) return null;
  const v = value ?? [];
  return (
    <div>
      <div className="mb-1.5 px-1 text-[15px] font-semibold text-ink">{label}</div>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => <Chip key={o.id} selected={v.includes(o.id)} onClick={() => onChange(v.includes(o.id) ? v.filter((x) => x !== o.id) : [...v, o.id])}>{o.label}</Chip>)}
      </div>
    </div>
  );
}

export const SORTS: { id: CollectionSort; label: string }[] = [
  { id: "recent", label: "נצפו לאחרונה" }, { id: "name", label: "שם" }, { id: "purchaseDate", label: "תאריך רכישה" },
  { id: "purchasePrice", label: "מחיר רכישה" }, { id: "count", label: "מספר צמחים בזן" },
];

export function FilterSheet({ open, onClose, items, locations, hidePrices }: { open: boolean; onClose: () => void; items: CollectionPlant[]; locations: Location[]; hidePrices?: boolean }) {
  const ui = useUi();
  const f = ui.filters;
  const set = (patch: Partial<CollectionFilters>) => setUi((s) => ({ filters: { ...s.filters, ...patch } }));
  const uniq = (xs: { id: string; label: string }[]) => [...new Map(xs.map((x) => [x.id, x])).values()].sort((a, b) => a.label.localeCompare(b.label, "he", { numeric: true }));
  const types = uniq(items.map((i) => ({ id: i.c.typeKey, label: i.c.typeLabel })));
  const varieties = uniq(items.filter((i) => !f.types?.length || f.types.includes(i.c.typeKey)).map((i) => ({ id: i.c.varietyKey, label: `${i.c.typeLabel} ${i.c.varietyLabel || "ללא זן"}` })));
  const withUnknown = (xs: { id: string; label: string }[], has: boolean) => (has ? [...xs, { id: UNKNOWN, label: "לא ידוע" }] : xs);
  const stores = withUnknown(uniq(items.filter((i) => cleanName(i.plant.store)).map((i) => ({ id: normalizeName(i.plant.store), label: cleanName(i.plant.store) }))), items.some((i) => !cleanName(i.plant.store)));
  const subs = withUnknown(uniq(items.filter((i) => cleanName(i.plant.substrate)).map((i) => ({ id: normalizeName(i.plant.substrate), label: cleanName(i.plant.substrate) }))), items.some((i) => !cleanName(i.plant.substrate)));
  const pots = withUnknown(uniq(items.filter((i) => i.plant.potDiameterCm != null).map((i) => ({ id: String(i.plant.potDiameterCm), label: `${i.plant.potDiameterCm} ס״מ` }))), items.some((i) => i.plant.potDiameterCm == null));
  const locs = [...locations.map((l) => ({ id: l.id, label: l.name })), { id: UNKNOWN, label: "ללא מיקום" }];
  const num = (s: string) => (s.trim() === "" ? null : Math.max(0, Number(s)));
  return (
    <Sheet open={open} onClose={onClose} title="סינון ומיון" full>
      <div className="space-y-5" data-testid="filter-sheet">
        <div>
          <div className="mb-1.5 px-1 text-[15px] font-semibold text-ink">מיון</div>
          <div className="flex flex-wrap gap-2">
            {SORTS.map((s) => <Chip key={s.id} selected={ui.sort === s.id} onClick={() => setUi({ sort: s.id })}>{s.label}</Chip>)}
          </div>
          {ui.sort !== "recent" && (
            <div className="mt-2 flex gap-2">
              <Chip selected={ui.dir === "asc"} onClick={() => setUi({ dir: "asc" })}>סדר עולה</Chip>
              <Chip selected={ui.dir === "desc"} onClick={() => setUi({ dir: "desc" })}>סדר יורד</Chip>
            </div>
          )}
        </div>
        <MultiPick label="סוג" options={types} value={f.types} onChange={(v) => set({ types: v })} />
        <MultiPick label="זן" options={varieties} value={f.varieties} onChange={(v) => set({ varieties: v })} />
        <MultiPick label="מיקום" options={locs} value={f.locations} onChange={(v) => set({ locations: v })} />
        {!hidePrices && (
          <div>
            <div className="mb-1.5 px-1 text-[15px] font-semibold text-ink">מחיר רכישה (₪)</div>
            <div className="flex gap-2">
              <Input inputMode="decimal" placeholder="מ־" value={f.priceMin ?? ""} onChange={(e) => set({ priceMin: num(e.target.value) })} aria-label="מחיר מינימלי" />
              <Input inputMode="decimal" placeholder="עד" value={f.priceMax ?? ""} onChange={(e) => set({ priceMax: num(e.target.value) })} aria-label="מחיר מקסימלי" />
            </div>
            <div className="mt-2"><Chip selected={f.priceUnknown} onClick={() => set({ priceUnknown: !f.priceUnknown })}>כולל מחיר לא ידוע</Chip></div>
          </div>
        )}
        <div>
          <div className="mb-1.5 px-1 text-[15px] font-semibold text-ink">תאריך רכישה</div>
          <div className="flex gap-2">
            <Input type="date" value={f.dateFrom ?? ""} onChange={(e) => set({ dateFrom: e.target.value || null })} aria-label="מתאריך" />
            <Input type="date" value={f.dateTo ?? ""} onChange={(e) => set({ dateTo: e.target.value || null })} aria-label="עד תאריך" />
          </div>
          <div className="mt-2"><Chip selected={f.dateUnknown} onClick={() => set({ dateUnknown: !f.dateUnknown })}>כולל תאריך לא ידוע</Chip></div>
        </div>
        <MultiPick label="חנות / מקור" options={stores} value={f.stores} onChange={(v) => set({ stores: v })} />
        <MultiPick label="גודל עציץ" options={pots} value={f.pots} onChange={(v) => set({ pots: v })} />
        <MultiPick label="מצע" options={subs} value={f.substrates} onChange={(v) => set({ substrates: v })} />
        <div className="sticky bottom-0 flex gap-2 bg-bg pt-2">
          <Button variant="secondary" className="flex-1" disabled={!activeFilterCount(f)} onClick={() => setUi({ filters: {} })}>ניקוי סינון</Button>
          <Button className="flex-1" onClick={onClose}>הצגת תוצאות</Button>
        </div>
      </div>
    </Sheet>
  );
}

// ---------- selection + bulk edit ----------
export function SelectionBar({ scopeIds, scopeLabel }: { scopeIds: string[]; scopeLabel: string }) {
  const ui = useUi();
  const [edit, setEdit] = useState(false);
  if (!ui.selecting) return null;
  const all = scopeIds.length > 0 && scopeIds.every((id) => ui.selected.includes(id));
  return (
    <div className="sticky top-0 z-20 mx-0 mb-2 bg-bg/95 px-4 pb-2 pt-[max(env(safe-area-inset-top),0.5rem)] backdrop-blur" data-testid="selection-bar">
      <div className="flex items-center gap-2 rounded-2xl bg-ink p-2 ps-3 text-on-ink shadow-lift">
        <span className="flex-1 text-[15px] font-semibold" aria-live="polite">נבחרו {ui.selected.length}</span>
        <button type="button" className="rounded-full px-3 py-2 text-[14px] font-semibold" onClick={() => setUi((s) => ({ selected: all ? s.selected.filter((x) => !scopeIds.includes(x)) : [...new Set([...s.selected, ...scopeIds])] }))}>
          {all ? "ביטול הבחירה" : scopeLabel}
        </button>
        <button type="button" disabled={!ui.selected.length} className="rounded-full bg-on-ink px-3 py-2 text-[14px] font-semibold text-ink disabled:opacity-50" onClick={() => setEdit(true)}>עריכה</button>
        <button type="button" aria-label="יציאה ממצב בחירה" className="grid size-9 place-items-center rounded-full" onClick={() => setUi({ selecting: false, selected: [] })}><Icon name="x" /></button>
      </div>
      <BulkEditSheet open={edit} onClose={() => setEdit(false)} ids={ui.selected} />
    </div>
  );
}

type Mode = "keep" | "set" | "clear";
const BULK_FIELDS: { key: keyof PlantFields | "location"; label: string; kind: "text" | "number" | "date" | "location" | "substrate"; clearable: boolean }[] = [
  { key: "location", label: "מיקום", kind: "location", clearable: true },
  { key: "substrate", label: "מצע", kind: "substrate", clearable: true },
  { key: "potDiameterCm", label: "גודל עציץ (ס״מ)", kind: "number", clearable: true },
  { key: "store", label: "חנות / מקור", kind: "text", clearable: true },
  { key: "purchaseDate", label: "תאריך רכישה", kind: "date", clearable: true },
  { key: "purchasePrice", label: "מחיר רכישה (₪)", kind: "number", clearable: true },
  { key: "typeName", label: "סוג", kind: "text", clearable: false },
  { key: "variety", label: "זן", kind: "text", clearable: true },
];

export function BulkEditSheet({ open, onClose, ids }: { open: boolean; onClose: () => void; ids: string[] }) {
  const locations = useLocations() ?? [];
  const substrates = useSubstrates() ?? [];
  const profile = useProfile();
  const confirm = useConfirm();
  const toast = useToast();
  const [modes, setModes] = useState<Record<string, Mode>>({});
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const fields = BULK_FIELDS.filter((f) => !(profile?.hidePrices && f.key === "purchasePrice"));
  const changes = fields.filter((f) => (modes[f.key] ?? "keep") !== "keep");
  const display = (f: (typeof BULK_FIELDS)[number]) => {
    if (modes[f.key] === "clear") return f.key === "location" ? "ללא מיקום" : "ניקוי (לא ידוע)";
    const v = vals[f.key] ?? "";
    if (f.key === "location") return locations.find((l) => l.id === v)?.name ?? v;
    if (f.key === "purchasePrice") return formatPrice(Number(v));
    return v;
  };
  const build = (): PlantFields | null => {
    const set: Record<string, unknown> = {};
    for (const f of changes) {
      const clear = modes[f.key] === "clear";
      const v = (vals[f.key] ?? "").trim();
      if (!clear && !v) return null;
      if (f.key === "location") set.locationId = clear ? null : v;
      else if (f.kind === "number") set[f.key] = clear ? null : Number(v);
      else set[f.key] = clear ? (f.key === "variety" ? "" : null) : v;
    }
    return set as PlantFields;
  };
  const submit = async () => {
    const set = build();
    if (!set || !changes.length) { toast("צריך לבחור לפחות שדה אחד ולמלא ערך"); return; }
    const ok = await confirm({
      title: "עריכה מרובה", confirm: `עדכון ${ids.length} צמחים`,
      body: <div><p>לעדכן {ids.length} צמחים?</p><ul className="mt-2 space-y-1 text-start text-[15px]">{changes.map((f) => <li key={f.key}><b>{f.label}:</b> <bdi>{display(f)}</bdi></li>)}</ul><p className="mt-2 text-[14px] text-muted">שאר הפרטים לא ישתנו.</p></div>,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await runOp({ kind: "plant.update", plantIds: ids, set });
      toast(r.summary, { label: "ביטול", run: () => { void undoOp(r.opId).then((u) => toast(u.summary), (e) => toast(errorText(e))); } });
      setModes({}); setVals({}); onClose(); setUi({ selecting: false, selected: [] });
    } catch (e) { toast(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={`עריכת ${ids.length} צמחים`} full>
      <div className="space-y-4" data-testid="bulk-edit">
        <p className="text-center text-[14px] text-muted">רק שדות שתבחרי ישתנו. השאר נשארים כמו שהם.</p>
        {fields.map((f) => {
          const mode = modes[f.key] ?? "keep";
          return (
            <div key={f.key} className="rounded-2xl bg-card p-3" data-testid={`bulk-${f.key}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">{f.label}</span>
                <select aria-label={`${f.label} — פעולה`} value={mode} onChange={(e) => setModes({ ...modes, [f.key]: e.target.value as Mode })} className="rounded-full bg-bg px-3 py-1.5 text-[14px] text-ink">
                  <option value="keep">ללא שינוי</option>
                  <option value="set">ערך חדש</option>
                  {f.clearable && <option value="clear">{f.key === "location" ? "ללא מיקום" : "ניקוי"}</option>}
                </select>
              </div>
              {mode === "set" && (
                f.kind === "location" ? (
                  <Select aria-label={f.label} value={vals[f.key] ?? ""} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}>
                    <option value="">בחירה…</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </Select>
                ) : (
                  <>
                    <Input aria-label={f.label} type={f.kind === "date" ? "date" : "text"} inputMode={f.kind === "number" ? "decimal" : undefined} list={f.kind === "substrate" ? "bulk-substrates" : undefined}
                      value={vals[f.key] ?? ""} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
                    {f.kind === "substrate" && <datalist id="bulk-substrates">{substrates.map((s) => <option key={s.id} value={s.name} />)}</datalist>}
                  </>
                )
              )}
            </div>
          );
        })}
        <Button className="w-full" loading={busy} disabled={!changes.length} onClick={() => void submit()}>תצוגה מקדימה ושמירה</Button>
      </div>
    </Sheet>
  );
}

export function Pill({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center rounded-full bg-card px-3 py-1 text-[13px] font-medium text-ink">{children}</span>;
}

export function useGroupPhotos() {
  const photos = usePhotos();
  return useMemo(() => photos, [photos]);
}
