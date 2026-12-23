import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { buildCollection, classify, cleanName, formatDate, formatPrice, genusOf, purchaseDay, resolveGenus, wishlistName } from "../../shared/collection.ts";
import type { PlantFields } from "../../shared/ops.ts";
import type { Plant } from "../../shared/types.ts";
import { useCatalog } from "../data/catalog.ts";
import { addPhoto } from "../data/media.ts";
import { suggestTypes, suggestVarieties } from "../data/naming.ts";
import { errorText, runOp } from "../data/ops.ts";
import { useAllPlants, useLocations, useProfile, useSubstrates, useWishlist } from "../data/store.ts";
import { discardDraft, getDraft, saveDraft, useScreenContext } from "../data/ui-state.ts";
import { Icon } from "../ui/icons.tsx";
import { BackButton, Button, EmptyState, Field, Input, Photo as PhotoImg, Select, Textarea, TopBar, cx, useToast } from "../ui/ui.tsx";

// Add a plant · quick-add another plant of an existing variety (optionally copying chosen details from one of its
// plants) · edit a plant · move a wishlist item into the collection. Drafts of unfinished forms are kept on this
// device (per user) and never become collection records until saved.

interface FormState {
  typeName: string; genus: string | null; variety: string; scientificName: string; speciesId: string | null; nickname: string;
  purchaseDate: string; purchasePrice: string; store: string; locationId: string; newLocation: string; potDiameterCm: string; substrate: string; note: string;
}
const EMPTY: FormState = { typeName: "", genus: null, variety: "", scientificName: "", speciesId: null, nickname: "", purchaseDate: "", purchasePrice: "", store: "", locationId: "", newLocation: "", potDiameterCm: "", substrate: "", note: "" };
const NEW_LOC = "__new__";

function fromPlant(p: Plant, c: ReturnType<typeof classify>): FormState {
  return {
    typeName: p.typeName ?? c.typeLabel, genus: p.genus ?? c.genus, variety: p.variety ?? c.varietyLabel, scientificName: p.scientificName ?? "", speciesId: p.speciesId ?? null,
    nickname: p.nickname ?? "", purchaseDate: purchaseDay(p) ?? "", purchasePrice: p.purchasePrice == null ? "" : String(p.purchasePrice), store: p.store ?? "",
    locationId: p.locationId ?? "", newLocation: "", potDiameterCm: p.potDiameterCm == null ? "" : String(p.potDiameterCm), substrate: p.substrate ?? "", note: p.note ?? "",
  };
}

function toFields(f: FormState): PlantFields | string {
  const typeName = cleanName(f.typeName);
  if (!typeName) return "צריך לבחור או לכתוב סוג צמח.";
  const price = f.purchasePrice.trim() === "" ? null : Number(f.purchasePrice.replace(",", "."));
  if (price != null && (!Number.isFinite(price) || price < 0)) return "מחיר הרכישה אינו תקין.";
  const pot = f.potDiameterCm.trim() === "" ? null : Number(f.potDiameterCm.replace(",", "."));
  if (pot != null && (!Number.isFinite(pot) || pot <= 0 || pot > 500)) return "גודל העציץ אינו תקין.";
  if (f.purchaseDate && f.purchaseDate > new Date().toISOString().slice(0, 10)) return "תאריך הרכישה בעתיד.";
  const out: PlantFields = {
    typeName, variety: cleanName(f.variety), scientificName: cleanName(f.scientificName) || null, speciesId: f.speciesId, nickname: cleanName(f.nickname) || null,
    purchaseDate: f.purchaseDate || null, purchasePrice: price, store: cleanName(f.store) || null, potDiameterCm: pot, substrate: cleanName(f.substrate) || null, note: f.note.trim() || null,
  };
  if (f.locationId === NEW_LOC) { if (!cleanName(f.newLocation)) return "צריך לכתוב שם למיקום החדש."; out.locationName = cleanName(f.newLocation); }
  else out.locationId = f.locationId || null;
  return out;
}

export default function PlantForm() {
  const { id: editId } = useParams();
  const [sp] = useSearchParams();
  const fromId = sp.get("from");
  const wishId = sp.get("wishlist");
  const nav = useNavigate();
  const toast = useToast();
  const plants = useAllPlants();
  const locations = useLocations() ?? [];
  const substrates = useSubstrates() ?? [];
  const wishlist = useWishlist();
  const profile = useProfile();
  const catalog = useCatalog();
  const items = useMemo(() => (plants ? buildCollection(plants) : []), [plants]);
  const editing = editId ? items.find((i) => i.plant.id === editId) : undefined;
  const source = fromId ? items.find((i) => i.plant.id === fromId) : undefined;
  const wish = wishId ? wishlist?.find((w) => w.id === wishId) : undefined;
  const draftKey = editId ? `edit:${editId}` : wishId ? `wish:${wishId}` : fromId ? `from:${fromId}` : "add";
  useScreenContext({ screen: editId ? "edit-plant" : "add-plant", plantId: editId ?? null });

  const [f, setF] = useState<FormState>(EMPTY);
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ fields: FormState; photos?: File[]; savedAt: string } | null>(null);
  const [useWishPhoto, setUseWishPhoto] = useState(true);
  const [copyFrom, setCopyFrom] = useState<string>("");
  const [copy, setCopy] = useState<Record<string, boolean>>({});
  const dirty = useRef(false);
  const inited = useRef(false);

  // Initial values (+ an unfinished draft, offered — never applied silently).
  useEffect(() => {
    if (inited.current || plants === undefined || (wishId && wishlist === undefined)) return;
    inited.current = true;
    let base = EMPTY;
    if (editing) base = fromPlant(editing.plant, editing.c);
    else if (source) base = { ...EMPTY, typeName: source.plant.typeName ?? source.c.typeLabel, genus: source.plant.genus ?? source.c.genus, variety: source.plant.variety ?? source.c.varietyLabel, scientificName: source.plant.scientificName ?? "", speciesId: source.plant.speciesId ?? null };
    else if (wish) base = { ...EMPTY, typeName: cleanName(wish.typeName) || wishlistName(wish), genus: resolveGenus(wish.typeName, wish.scientificName), variety: wish.variety ?? "", scientificName: wish.scientificName ?? "", speciesId: wish.speciesId ?? null };
    else if (sp.get("type")) base = { ...EMPTY, typeName: sp.get("type")!, genus: resolveGenus(sp.get("type"), null) };
    setF(base);
    if (source) setCopyFrom(source.plant.id);
    void getDraft<FormState>(draftKey).then((d) => { if (d?.fields) setDraft(d as typeof draft); });
  }, [plants, wishlist, editing, source, wish, draftKey, wishId, sp]);

  // Draft autosave (debounced) once the user changed something.
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => void saveDraft(draftKey, { fields: f, photos }), 400);
    return () => clearTimeout(t);
  }, [f, photos, draftKey]);
  const set = (patch: Partial<FormState>) => { dirty.current = true; setDraft(null); setF((x) => ({ ...x, ...patch })); };

  if (plants === undefined) return <div className="p-4"><div className="skeleton h-60 rounded-card" /></div>;
  if (editId && !editing) return <div><TopBar start={<BackButton />} /><EmptyState title="הצמח לא נמצא באוסף" /></div>;
  if (wishId && wishlist !== undefined && !wish) return <div><TopBar start={<BackButton />} /><EmptyState title="הפריט כבר לא ברשימת המשאלות" text="ייתכן שכבר הועבר לאוסף." /></div>;

  const typeSugs = suggestTypes(f.typeName, items).filter((t) => cleanName(t.label) !== cleanName(f.typeName));
  const genus = f.genus ?? resolveGenus(f.typeName, f.scientificName) ?? genusOf(f.scientificName);
  const varSugs = f.typeName ? suggestVarieties(f.variety, f.typeName, genus, items, catalog).filter((v) => cleanName(v.label) !== cleanName(f.variety)) : [];
  const sameVariety = source ? items.filter((i) => i.c.varietyKey === source.c.varietyKey) : [];
  const stores = [...new Set(items.map((i) => cleanName(i.plant.store)).filter(Boolean))];
  const subNames = [...new Set([...substrates.map((s) => s.name), ...items.map((i) => cleanName(i.plant.substrate)).filter(Boolean)])];

  const applyCopy = (pid: string, which: Record<string, boolean>) => {
    const src = items.find((i) => i.plant.id === pid)?.plant;
    if (!src) return;
    const patch: Partial<FormState> = {};
    if (which.location) patch.locationId = src.locationId ?? "";
    if (which.pot) patch.potDiameterCm = src.potDiameterCm == null ? "" : String(src.potDiameterCm);
    if (which.substrate) patch.substrate = src.substrate ?? "";
    if (which.store) patch.store = src.store ?? "";
    set(patch);
  };

  const submit = async () => {
    const fields = toFields(f);
    if (typeof fields === "string") { setErr(fields); return; }
    setErr(null); setBusy(true);
    try {
      let plantId: string;
      if (editing) {
        const before = fromPlant(editing.plant, editing.c);
        const prev = toFields(before) as PlantFields;
        const changed: PlantFields = {};
        for (const k of Object.keys(fields) as (keyof PlantFields)[]) if (JSON.stringify(fields[k] ?? null) !== JSON.stringify(prev[k] ?? null)) (changed as Record<string, unknown>)[k] = fields[k];
        if ("locationId" in changed && changed.locationId === (editing.plant.locationId ?? null)) delete changed.locationId;
        if (Object.keys(changed).length) { const r = await runOp({ kind: "plant.update", plantIds: [editing.plant.id], set: changed }); toast(r.summary); }
        plantId = editing.plant.id;
      } else {
        const r = wish
          ? await runOp({ kind: "wishlist.transfer", wishlistId: wish.id, fields, usePhoto: useWishPhoto && Boolean(wish.photoId) }, `transfer:${wish.id}`)
          : await runOp({ kind: "plant.create", fields }, `create:${draftKey}`);
        plantId = r.created.find((x) => x.entity === "plant")!.id;
        toast(r.summary);
      }
      for (const file of photos) { try { await addPhoto({ plantId }, file); } catch { toast("אחת התמונות לא נקראה ולא נוספה"); } }
      await discardDraft(draftKey);
      dirty.current = false;
      nav(`/plant/${plantId}`, { replace: true });
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };

  const title = editing ? "עריכת צמח" : wish ? "העברה לאוסף" : source ? "עוד צמח מהזן" : "הוספת צמח";
  return (
    <div className="pb-10" data-testid="plant-form">
      <TopBar start={<BackButton />} center={<span className="display text-[20px] text-ink">{title}</span>} />
      <form className="space-y-4 px-4 pt-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {draft && (
          <div className="rounded-2xl bg-card p-3" role="status" data-testid="draft-banner">
            <p className="text-[15px] text-ink">יש טיוטה שלא נשמרה מ־{formatDate(draft.savedAt, true)}.</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" onClick={() => { setF(draft.fields); setPhotos(draft.photos ?? []); setDraft(null); dirty.current = true; }}>המשך הטיוטה</Button>
              <Button size="sm" variant="secondary" className="bg-bg" onClick={() => { void discardDraft(draftKey); setDraft(null); }}>מחיקת הטיוטה</Button>
            </div>
          </div>
        )}
        {wish && (
          <div className="rounded-2xl bg-card-soft p-3 text-[14.5px] text-ink">
            מעבירים את <b><bdi>{wishlistName(wish)}</bdi></b> מרשימת המשאלות. הפריט יוסר מהרשימה רק אחרי שהצמח נשמר באוסף.
          </div>
        )}
        <section className="space-y-3">
          <h2 className="display text-[19px] text-ink">זהות</h2>
          <Field label="סוג">
            <Input value={f.typeName} onChange={(e) => set({ typeName: e.target.value, genus: null })} placeholder="למשל: אלוקסיה, Monstera" required aria-required data-testid="field-type" />
          </Field>
          {f.typeName.trim() && typeSugs.length > 0 && <Suggestions items={typeSugs.map((t) => ({ key: `${t.label}|${t.genus}`, label: t.label, sub: t.mine ? `${t.count} באוסף` : t.genus ?? "", latin: t.genus }))} onPick={(k) => { const t = typeSugs.find((x) => `${x.label}|${x.genus}` === k)!; set({ typeName: t.label, genus: t.genus }); }} />}
          <Field label="זן" optional>
            <Input value={f.variety} onChange={(e) => set({ variety: e.target.value })} placeholder="למשל: Frydek" data-testid="field-variety" />
          </Field>
          {f.typeName.trim() && varSugs.length > 0 && <Suggestions items={varSugs.map((v) => ({ key: v.label, label: v.label, sub: v.mine ? `${v.count} באוסף` : v.scientificName ?? "", latin: v.mine ? null : v.scientificName }))} onPick={(k) => { const v = varSugs.find((x) => x.label === k)!; set({ variety: v.label, scientificName: v.scientificName ?? f.scientificName, speciesId: v.speciesId }); }} />}
          <Field label="שם מדעי" optional><Input dir="ltr" className="text-start italic" value={f.scientificName} onChange={(e) => set({ scientificName: e.target.value, speciesId: null })} placeholder="Alocasia micholitziana 'Frydek'" /></Field>
          <Field label="כינוי אישי" optional hint="הכינוי לא מחליף את שם הצמח ומספרו."><Input value={f.nickname} onChange={(e) => set({ nickname: e.target.value })} /></Field>
        </section>

        {source && !editing && sameVariety.length > 0 && (
          <section className="space-y-2 rounded-2xl bg-card p-3" data-testid="copy-details">
            <h2 className="text-[16px] font-semibold text-ink">העתקת פרטים מצמח קיים (לא חובה)</h2>
            <Select aria-label="צמח מקור" value={copyFrom} onChange={(e) => { setCopyFrom(e.target.value); applyCopy(e.target.value, copy); }}>
              {sameVariety.map((i) => <option key={i.plant.id} value={i.plant.id}>{i.name}{i.plant.nickname ? ` (${i.plant.nickname})` : ""}</option>)}
            </Select>
            <div className="flex flex-wrap gap-2">
              {([["location", "מיקום"], ["pot", "גודל עציץ"], ["substrate", "מצע"], ["store", "חנות / מקור"]] as const).map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 rounded-full bg-bg px-3 py-2 text-[14.5px] text-ink">
                  <input type="checkbox" checked={Boolean(copy[k])} onChange={(e) => { const next = { ...copy, [k]: e.target.checked }; setCopy(next); if (e.target.checked) applyCopy(copyFrom, { [k]: true }); }} />{label}
                </label>
              ))}
            </div>
            <p className="text-[13px] text-muted">תאריך ומחיר הרכישה לא מועתקים — צריך להזין אותם לצמח החדש.</p>
          </section>
        )}

        <section className="space-y-3">
          <h2 className="display text-[19px] text-ink">רכישה</h2>
          <Field label="תאריך רכישה" optional><Input type="date" max={new Date().toISOString().slice(0, 10)} value={f.purchaseDate} onChange={(e) => set({ purchaseDate: e.target.value })} /></Field>
          <Field label="מחיר רכישה (₪)" optional hint="ריק = לא ידוע. 0 = התקבל בחינם.">
            <Input inputMode="decimal" value={f.purchasePrice} onChange={(e) => set({ purchasePrice: e.target.value })} data-testid="field-price" />
          </Field>
          {wish && wish.estimatedPrice != null && !f.purchasePrice && (
            <button type="button" className="text-[14px] font-semibold text-ink underline" onClick={() => set({ purchasePrice: String(wish.estimatedPrice) })}>
              המחיר המשוער ברשימה: {formatPrice(wish.estimatedPrice, Boolean(profile?.hidePrices))} — להשתמש בו כמחיר בפועל?
            </button>
          )}
          <Field label="חנות / מקור" optional><Input list="stores" value={f.store} onChange={(e) => set({ store: e.target.value })} /><datalist id="stores">{stores.map((s) => <option key={s} value={s} />)}</datalist></Field>
        </section>

        <section className="space-y-3">
          <h2 className="display text-[19px] text-ink">מיקום ושתילה</h2>
          <Field label="מיקום" optional>
            <Select value={f.locationId} onChange={(e) => set({ locationId: e.target.value })} data-testid="field-location">
              <option value="">ללא מיקום</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              <option value={NEW_LOC}>+ מיקום חדש…</option>
            </Select>
          </Field>
          {f.locationId === NEW_LOC && <Field label="שם המיקום החדש"><Input value={f.newLocation} onChange={(e) => set({ newLocation: e.target.value })} placeholder="למשל: סלון" /></Field>}
          <Field label="גודל עציץ (ס״מ)" optional><Input inputMode="decimal" value={f.potDiameterCm} onChange={(e) => set({ potDiameterCm: e.target.value })} /></Field>
          <Field label="מצע" optional><Input list="subs" value={f.substrate} onChange={(e) => set({ substrate: e.target.value })} /><datalist id="subs">{subNames.map((s) => <option key={s} value={s} />)}</datalist></Field>
        </section>

        <section className="space-y-3">
          <h2 className="display text-[19px] text-ink">הערות</h2>
          <Textarea rows={3} value={f.note} onChange={(e) => set({ note: e.target.value })} aria-label="הערות" />
        </section>

        {!editing && (
          <section className="space-y-2">
            <h2 className="display text-[19px] text-ink">תמונות</h2>
            {wish?.photoId && (
              <label className="flex items-center gap-3 rounded-2xl bg-card p-2">
                <PhotoImg photoId={wish.photoId} className="size-14 rounded-xl" />
                <input type="checkbox" checked={useWishPhoto} onChange={(e) => setUseWishPhoto(e.target.checked)} /><span className="text-[15px] text-ink">להשתמש בתמונה מרשימת המשאלות</span>
              </label>
            )}
            <PhotoAdder files={photos} onChange={(fs) => { dirty.current = true; setPhotos(fs); }} />
          </section>
        )}
        {err && <p role="alert" className="rounded-2xl bg-danger-bg p-3 text-[15px] font-medium text-danger">{err}</p>}
        <Button type="submit" className="w-full" loading={busy} data-testid="save-plant">{editing ? "שמירת השינויים" : wish ? "העברה לאוסף" : "הוספה לאוסף"}</Button>
        {draft === null && dirty.current && !editing && <p className="text-center text-[12.5px] text-muted">הטיוטה נשמרת במכשיר עד השמירה.</p>}
      </form>
    </div>
  );
}

function Suggestions({ items, onPick }: { items: { key: string; label: string; sub?: string; latin?: string | null }[]; onPick: (key: string) => void }) {
  return (
    <ul className="-mt-1 space-y-1" aria-label="הצעות" data-testid="suggestions">
      {items.map((s) => (
        <li key={s.key}>
          <button type="button" className="pressable flex w-full items-center justify-between gap-2 rounded-xl bg-card-soft px-3 py-2 text-start" onClick={() => onPick(s.key)}>
            <span className="text-[15px] font-semibold text-ink"><bdi>{s.label}</bdi></span>
            {s.sub && <span className={cx("truncate text-[13px] text-muted", s.latin && "sci")}>{s.sub}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function PhotoAdder({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const cam = useRef<HTMLInputElement>(null);
  const lib = useRef<HTMLInputElement>(null);
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => { const u = files.map((f) => URL.createObjectURL(f)); setUrls(u); return () => u.forEach((x) => URL.revokeObjectURL(x)); }, [files]);
  const add = (list: FileList | null) => onChange([...files, ...Array.from(list ?? [])]);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {urls.map((u, i) => (
          <div key={u} className="relative size-20">
            <img src={u} alt="" className="size-20 rounded-xl object-cover" />
            <button type="button" aria-label="הסרת התמונה" onClick={() => onChange(files.filter((_, j) => j !== i))} className="absolute -end-1 -top-1 grid size-7 place-items-center rounded-full bg-ink text-on-ink"><Icon name="x" size={14} /></button>
          </div>
        ))}
        <button type="button" onClick={() => cam.current?.click()} className="grid size-20 place-items-center rounded-xl border-2 border-dashed border-line-strong text-ink" aria-label="צילום"><Icon name="camera" /></button>
        <button type="button" onClick={() => lib.current?.click()} className="grid size-20 place-items-center rounded-xl border-2 border-dashed border-line-strong text-ink" aria-label="בחירה מהגלריה"><Icon name="image" /></button>
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      <input ref={lib} type="file" accept="image/*" multiple hidden data-testid="form-photos" onChange={(e) => { const fs = e.target.files; add(fs); e.target.value = ""; }} />
    </div>
  );
}
