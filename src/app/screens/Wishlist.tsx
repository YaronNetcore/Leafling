import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { buildCollection, cleanName, formatDate, formatPrice, resolveGenus, wishlistName } from "../../shared/collection.ts";
import type { WishFields } from "../../shared/ops.ts";
import { useCatalog } from "../data/catalog.ts";
import { addPhoto } from "../data/media.ts";
import { suggestTypes, suggestVarieties } from "../data/naming.ts";
import { errorText, runOp, undoOp } from "../data/ops.ts";
import { useAllPlants, useProfile, useWishlist } from "../data/store.ts";
import { syncNow } from "../data/sync.ts";
import { useScreenContext } from "../data/ui-state.ts";
import { BackButton, Button, Card, EmptyState, Field, Input, Photo as PhotoImg, Sheet, TopBar, useConfirm, useToast } from "../ui/ui.tsx";

// רשימת משאלות — only: type, variety, scientific name, photo, estimated price, date added (automatic).

export default function Wishlist() {
  const nav = useNavigate();
  const items = useWishlist();
  const profile = useProfile();
  const toast = useToast();
  const confirm = useConfirm();
  const [menu, setMenu] = useState<string | null>(null);
  useScreenContext({ screen: "wishlist" });
  const hide = Boolean(profile?.hidePrices);
  if (items === undefined) return <div className="p-4"><div className="skeleton h-40 rounded-card" /></div>;
  const known = items.filter((w) => w.estimatedPrice != null);
  const total = known.reduce((s, w) => s + (w.estimatedPrice ?? 0), 0);
  const current = items.find((w) => w.id === menu);
  return (
    <div data-testid="wishlist">
      <div className="safe-top px-4 pt-2">
        <h1 className="display text-[30px] text-ink">רשימת משאלות</h1>
        <p className="mt-1 text-[15px] text-muted" data-testid="wishlist-summary">
          {items.length === 1 ? "פריט אחד" : `${items.length} פריטים`}
          {items.length > 0 && <> · שווי משוער {formatPrice(total, hide)}{known.length < items.length && <> ({items.length - known.length} בלי מחיר ידוע)</>}</>}
        </p>
      </div>
      <div className="mt-4 px-4">
        <Button icon="plus" className="w-full" onClick={() => nav("/wishlist/new")}>הוספה לרשימה</Button>
        {!items.length ? <EmptyState icon="heart" title="הרשימה ריקה" text="צמחים שתרצי להוסיף לאוסף יופיעו כאן." /> : (
          <ul className="mt-4 space-y-2">
            {items.map((w) => (
              <li key={w.id}>
                <Card onClick={() => setMenu(w.id)} className="flex items-center gap-3 p-2.5">
                  <PhotoImg photoId={w.photoId} className="size-16 shrink-0 rounded-xl" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16.5px] font-semibold text-ink"><bdi>{wishlistName(w)}</bdi></span>
                    {w.scientificName && <span className="sci block truncate text-[13.5px] text-muted">{w.scientificName}</span>}
                    <span className="block text-[13px] text-muted">נוסף {formatDate(w.createdAt)}</span>
                  </span>
                  <span className="shrink-0 text-[15px] font-semibold text-ink">{w.estimatedPrice == null ? <span className="font-normal text-muted">מחיר לא ידוע</span> : formatPrice(w.estimatedPrice, hide)}</span>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Sheet open={Boolean(current)} onClose={() => setMenu(null)} title={current ? wishlistName(current) : ""}>
        {current && (
          <div className="space-y-2">
            <Button className="w-full" icon="leaf" onClick={() => nav(`/add?wishlist=${current.id}`)}>קניתי — העברה לאוסף</Button>
            <Button variant="secondary" className="w-full" icon="edit" onClick={() => nav(`/wishlist/${current.id}`)}>עריכה</Button>
            <Button variant="danger" className="w-full" icon="trash" onClick={async () => {
              setMenu(null);
              if (!(await confirm({ title: "הסרה מהרשימה", body: `להסיר את "${wishlistName(current)}"?`, confirm: "הסרה", danger: true }))) return;
              try { const r = await runOp({ kind: "wishlist.delete", id: current.id }); toast(r.summary, { label: "ביטול", run: () => void undoOp(r.opId).then((u) => toast(u.summary)) }); }
              catch (e) { toast(errorText(e)); }
            }}>הסרה מהרשימה</Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}

export function WishlistForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const items = useWishlist();
  const plants = useAllPlants();
  const catalog = useCatalog();
  const coll = useMemo(() => (plants ? buildCollection(plants) : []), [plants]);
  const editing = id ? items?.find((w) => w.id === id) : undefined;
  const [f, setF] = useState({ typeName: "", genus: null as string | null, variety: "", scientificName: "", speciesId: null as string | null, price: "" });
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inited = useRef(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inited.current || !editing) return;
    inited.current = true;
    setF({ typeName: editing.typeName ?? wishlistName(editing), genus: resolveGenus(editing.typeName, editing.scientificName), variety: editing.variety ?? "", scientificName: editing.scientificName ?? "", speciesId: editing.speciesId ?? null, price: editing.estimatedPrice == null ? "" : String(editing.estimatedPrice) });
  }, [editing]);
  if (id && items !== undefined && !editing) return <div><TopBar start={<BackButton />} /><EmptyState title="הפריט לא נמצא ברשימה" /></div>;
  const typeSugs = suggestTypes(f.typeName, coll).filter((t) => cleanName(t.label) !== cleanName(f.typeName));
  const varSugs = f.typeName ? suggestVarieties(f.variety, f.typeName, f.genus ?? resolveGenus(f.typeName, f.scientificName), coll, catalog).filter((v) => cleanName(v.label) !== cleanName(f.variety)) : [];
  const save = async () => {
    if (!cleanName(f.typeName)) { setErr("צריך לבחור או לכתוב סוג צמח."); return; }
    const price = f.price.trim() === "" ? null : Number(f.price.replace(",", "."));
    if (price != null && (!Number.isFinite(price) || price < 0)) { setErr("המחיר אינו תקין."); return; }
    setErr(null); setBusy(true);
    try {
      let photoId: string | undefined;
      if (photo) { const ph = await addPhoto({ wishlistId: id ?? undefined }, photo); photoId = ph.id; await syncNow(); }
      const fields: WishFields = { typeName: cleanName(f.typeName), variety: cleanName(f.variety) || null, scientificName: cleanName(f.scientificName) || null, speciesId: f.speciesId, estimatedPrice: price, ...(photoId ? { photoId } : {}) };
      const r = editing ? await runOp({ kind: "wishlist.update", id: editing.id, set: fields }) : await runOp({ kind: "wishlist.create", fields }, "wish-create");
      toast(r.summary);
      nav("/wishlist", { replace: true });
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <div className="pb-10" data-testid="wishlist-form">
      <TopBar start={<BackButton />} center={<span className="display text-[20px] text-ink">{editing ? "עריכת פריט" : "הוספה לרשימת המשאלות"}</span>} />
      <form className="space-y-3 px-4 pt-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label="סוג"><Input value={f.typeName} onChange={(e) => setF({ ...f, typeName: e.target.value, genus: null })} required /></Field>
        {f.typeName.trim() && typeSugs.length > 0 && (
          <div className="flex flex-wrap gap-2">{typeSugs.map((t) => <button type="button" key={`${t.label}${t.genus}`} className="rounded-full bg-card-soft px-3 py-1.5 text-[14px] text-ink" onClick={() => setF({ ...f, typeName: t.label, genus: t.genus })}>{t.label}</button>)}</div>
        )}
        <Field label="זן" optional><Input value={f.variety} onChange={(e) => setF({ ...f, variety: e.target.value })} /></Field>
        {varSugs.length > 0 && (
          <div className="flex flex-wrap gap-2">{varSugs.map((v) => <button type="button" key={v.label} className="rounded-full bg-card-soft px-3 py-1.5 text-[14px] text-ink" onClick={() => setF({ ...f, variety: v.label, scientificName: v.scientificName ?? f.scientificName, speciesId: v.speciesId })}>{v.label}</button>)}</div>
        )}
        <Field label="שם מדעי" optional><Input dir="ltr" className="text-start italic" value={f.scientificName} onChange={(e) => setF({ ...f, scientificName: e.target.value })} /></Field>
        <Field label="מחיר משוער (₪)" optional hint="ריק = לא ידוע."><Input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        <Field label="תמונה" optional>
          <div className="flex items-center gap-3">
            {photo ? <img src={URL.createObjectURL(photo)} alt="" className="size-16 rounded-xl object-cover" /> : <PhotoImg photoId={editing?.photoId} className="size-16 rounded-xl" />}
            <Button size="sm" variant="secondary" icon="image" onClick={() => file.current?.click()}>{photo || editing?.photoId ? "החלפת תמונה" : "הוספת תמונה"}</Button>
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { setPhoto(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          </div>
        </Field>
        {err && <p role="alert" className="rounded-2xl bg-danger-bg p-3 text-[15px] text-danger">{err}</p>}
        <Button type="submit" className="w-full" loading={busy}>{editing ? "שמירה" : "הוספה לרשימה"}</Button>
      </form>
    </div>
  );
}

