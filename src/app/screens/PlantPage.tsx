import { useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  JOURNAL_LABEL, TREATMENT_LABEL, buildCollection, formatDate, formatPrice, isActivePlant, journalFor, lastTreatments, purchaseDay, treatmentOf, type TreatmentKind,
} from "../../shared/collection.ts";
import type { Photo, PlantEvent } from "../../shared/types.ts";
import { addPhoto, retryUpload } from "../data/media.ts";
import { errorText, runOp, undoOp } from "../data/ops.ts";
import { primaryPhotoId, useAllPlants, useLocations, usePhotos, usePlantEvents, useProfile } from "../data/store.ts";
import { mutate, syncNow } from "../data/sync.ts";
import { useScreenContext } from "../data/ui-state.ts";
import { PlantTreatments } from "../ui/collection.tsx";
import { Icon, type IconName } from "../ui/icons.tsx";
import { BackButton, Button, EmptyState, Field, IconButton, Input, Photo as PhotoImg, Select, Sheet, Textarea, TopBar, cx, useConfirm, useToast } from "../ui/ui.tsx";

type Tab = "details" | "journal" | "gallery";
const TABS: { id: Tab; label: string }[] = [{ id: "details", label: "פרטים" }, { id: "journal", label: "יומן" }, { id: "gallery", label: "גלריה" }];

export default function PlantPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get("tab") as Tab) || "details";
  const plants = useAllPlants();
  const events = usePlantEvents(id);
  const photos = usePhotos(id);
  const allPhotos = usePhotos();
  const locations = useLocations();
  const profile = useProfile();
  const toast = useToast();
  const confirm = useConfirm();
  const [menu, setMenu] = useState(false);
  useScreenContext({ screen: "plant", plantId: id });
  const items = useMemo(() => (plants ? buildCollection(plants) : []), [plants]);
  const item = items.find((i) => i.plant.id === id);
  const hidePrices = Boolean(profile?.hidePrices);

  if (plants === undefined) return <div className="p-4"><div className="skeleton aspect-[4/3] rounded-card" /></div>;
  const raw = plants.find((p) => p.id === id);
  if (!item || !raw || !isActivePlant(raw)) {
    return <div><TopBar start={<BackButton to="/" />} /><EmptyState title="הצמח לא נמצא באוסף" text="ייתכן שנמחק." action={<Button variant="secondary" onClick={() => nav("/")}>לאוסף</Button>} /></div>;
  }
  const p = item.plant;
  const last = lastTreatments(events ?? []);
  const primary = primaryPhotoId(p, allPhotos);
  const loc = locations?.find((l) => l.id === p.locationId);
  const del = async () => {
    const ok = await confirm({ title: "מחיקת צמח", body: <>למחוק את <b><bdi>{item.name}</bdi></b> מהאוסף? היומן והתמונות שלו יישמרו ואפשר לבטל מיד אחרי.</>, confirm: "מחיקה", danger: true });
    if (!ok) return;
    try {
      const r = await runOp({ kind: "plant.delete", plantIds: [p.id] });
      nav("/", { replace: true });
      toast(r.summary, { label: "ביטול", run: () => { void undoOp(r.opId).then((u) => toast(u.summary), (e) => toast(errorText(e))); } });
    } catch (e) { toast(errorText(e)); }
  };
  return (
    <div data-testid="plant-page">
      <TopBar start={<BackButton />} end={<IconButton icon="more" label="פעולות נוספות" onClick={() => setMenu(true)} data-testid="plant-menu" />} />
      <div className="px-4">
        <div className="relative overflow-hidden rounded-card">
          <PhotoImg photoId={primary} variant="display" className="aspect-[4/3] w-full" alt={item.name} />
        </div>
        <h1 className="display mt-4 text-[28px] text-ink" data-testid="plant-name"><bdi>{item.name}</bdi></h1>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-[15px] text-muted">
          {p.nickname && <span className="font-semibold text-ink">״{p.nickname}״</span>}
          <span>{item.c.typeLabel}{item.c.varietyLabel ? ` · ${item.c.varietyLabel}` : ""}</span>
          {p.scientificName && <span className="sci">{p.scientificName}</span>}
        </div>
        <dl className="mt-4 grid grid-cols-3 gap-2 text-center" data-testid="last-treatments">
          {(["watering", "fertilizing", "pest"] as TreatmentKind[]).map((k) => (
            <div key={k} className="rounded-2xl bg-card-soft px-1 py-2">
              <dt className="text-[12.5px] text-muted">{k === "watering" ? "השקיה אחרונה" : k === "fertilizing" ? "דישון אחרון" : "טיפול מזיקים אחרון"}</dt>
              <dd className="mt-0.5 text-[14.5px] font-semibold text-ink" data-testid={`last-${k}`}>{last[k] ? formatDate(last[k]) : "טרם תועד"}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-3"><PlantTreatments plantId={p.id} name={item.name} /></div>
        <div role="tablist" aria-label="מידע על הצמח" className="mt-5 flex rounded-full bg-card p-1">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setSp({ tab: t.id }, { replace: true })}
              className={cx("pressable min-h-10 flex-1 rounded-full text-[15px] font-semibold", tab === t.id ? "bg-ink text-on-ink" : "text-ink")}>{t.label}</button>
          ))}
        </div>
        <div className="mt-4" role="tabpanel">
          {tab === "details" && <Details item={item} locName={loc?.name ?? null} hidePrices={hidePrices} />}
          {tab === "journal" && <Journal plantId={p.id} events={events ?? []} locNames={new Map((locations ?? []).map((l) => [l.id, l.name]))} />}
          {tab === "gallery" && <Gallery plantId={p.id} photos={photos ?? []} primary={primary} typeKey={item.c.typeKey} varietyKey={item.c.varietyKey} />}
        </div>
      </div>
      <Sheet open={menu} onClose={() => setMenu(false)} title={item.name}>
        <div className="space-y-2">
          <Button variant="secondary" icon="edit" className="w-full" onClick={() => nav(`/plant/${p.id}/edit`)}>עריכת פרטים</Button>
          <Button variant="secondary" icon="plus" className="w-full" onClick={() => nav(`/add?from=${p.id}`)}>הוספת צמח נוסף מאותו זן</Button>
          <Button variant="danger" icon="trash" className="w-full" onClick={() => { setMenu(false); void del(); }}>מחיקת הצמח</Button>
        </div>
      </Sheet>
    </div>
  );
}

function Row({ label, value, ltr }: { label: string; value: React.ReactNode; ltr?: boolean }) {
  return <div className="flex items-baseline justify-between gap-3 border-b border-line py-2.5 last:border-0"><dt className="text-[15px] text-muted">{label}</dt><dd className={cx("text-end text-[15.5px] font-semibold text-ink", ltr && "sci")}>{value}</dd></div>;
}
const unknown = <span className="font-normal text-muted">לא ידוע</span>;

function Details({ item, locName, hidePrices }: { item: ReturnType<typeof buildCollection>[number]; locName: string | null; hidePrices: boolean }) {
  const nav = useNavigate();
  const p = item.plant;
  const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="rounded-card bg-card p-4"><h3 className="display mb-1 text-[18px] text-ink">{title}</h3><dl>{children}</dl></section>
  );
  return (
    <div className="space-y-3" data-testid="details">
      <Group title="זהות">
        <Row label="סוג" value={<bdi>{item.c.typeLabel}</bdi>} />
        <Row label="זן" value={item.c.varietyLabel ? <bdi>{item.c.varietyLabel}</bdi> : unknown} />
        <Row label="מספר אישי" value={<span className="ltr">{item.number}</span>} />
        <Row label="שם מדעי" value={p.scientificName || unknown} ltr={Boolean(p.scientificName)} />
        <Row label="כינוי" value={p.nickname || <span className="font-normal text-muted">אין</span>} />
      </Group>
      <Group title="רכישה">
        <Row label="תאריך רכישה" value={purchaseDay(p) ? formatDate(p.acquiredAt) : unknown} />
        <Row label="מחיר רכישה" value={p.purchasePrice == null ? unknown : formatPrice(p.purchasePrice, hidePrices)} />
        <Row label="חנות / מקור" value={p.store || unknown} />
      </Group>
      <Group title="מיקום ושתילה">
        <Row label="מיקום" value={locName ?? <span className="font-normal text-muted">ללא מיקום</span>} />
        <Row label="גודל עציץ" value={p.potDiameterCm != null ? <span>{p.potDiameterCm} ס״מ</span> : unknown} />
        <Row label="מצע" value={p.substrate || unknown} />
      </Group>
      <Group title="הערות אישיות">
        <p className="whitespace-pre-wrap py-1 text-[15.5px] leading-relaxed text-ink">{p.note || <span className="text-muted">אין הערות</span>}</p>
      </Group>
      <Button variant="secondary" icon="edit" className="w-full" onClick={() => nav(`/plant/${p.id}/edit`)}>עריכת פרטים</Button>
    </div>
  );
}

// ---------- journal ----------
const EVENT_ICON: Record<string, IconName> = { watering: "drop", fertilizing: "sprout", pest_treatment: "bug", treatment_started: "bug", note: "edit", photo_added: "image", location_changed: "pin", pot_changed: "pot", substrate_changed: "layers", plant_created: "plus", type_changed: "leaf" };
const EDITABLE = new Set(["watering", "fertilizing", "pest_treatment", "treatment_started", "note"]);
const toLocalInput = (iso: string) => { const d = new Date(iso); const z = new Date(d.getTime() - d.getTimezoneOffset() * 60_000); return z.toISOString().slice(0, 16); };
const fromLocalInput = (v: string) => new Date(v).toISOString();

function describe(e: PlantEvent, locNames: Map<string, string>): string {
  const pl = (e.payload ?? {}) as Record<string, unknown>;
  const loc = (id: unknown, name: unknown) => (typeof name === "string" ? name : id ? locNames.get(String(id)) ?? "מיקום שנמחק" : "ללא מיקום");
  switch (e.type) {
    case "location_changed": return `מ${loc(pl.from, pl.fromName)} אל ${loc(pl.to, pl.toName)}`;
    case "pot_changed": return `מ־${pl.from ?? "לא ידוע"} ס״מ ל־${pl.to ?? "לא ידוע"} ס״מ`;
    case "substrate_changed": return `מ"${pl.from ?? "לא ידוע"}" ל"${pl.to ?? "לא ידוע"}"`;
    case "type_changed": return `${pl.from ?? ""} ← ${pl.to ?? ""}`;
    case "note": return String(pl.text ?? "");
    case "treatment_started": return [pl.title, pl.pest, pl.product].filter(Boolean).join(" · ");
    case "diagnosis": return String(pl.title ?? "");
    default: return [pl.product, pl.notes, pl.text, pl.note].filter(Boolean).join(" · ");
  }
}

function Journal({ plantId, events, locNames }: { plantId: string; events: PlantEvent[]; locNames: Map<string, string> }) {
  const toast = useToast();
  const confirm = useConfirm();
  const list = journalFor(events);
  const [edit, setEdit] = useState<PlantEvent | "note" | "treatment" | null>(null);
  const remove = async (e: PlantEvent) => {
    if (!(await confirm({ title: "מחיקת רשומה", body: `למחוק את "${JOURNAL_LABEL[e.type] ?? e.type}" מ־${formatDate(e.occurredAt)}?`, confirm: "מחיקה", danger: true }))) return;
    try { const r = await runOp({ kind: "event.delete", eventId: e.id }); toast(r.summary, { label: "ביטול", run: () => void undoOp(r.opId).then((u) => toast(u.summary), (x) => toast(errorText(x))) }); }
    catch (x) { toast(errorText(x)); }
  };
  return (
    <div data-testid="journal">
      <div className="mb-3 flex gap-2">
        <Button size="md" variant="secondary" icon="edit" className="flex-1" onClick={() => setEdit("note")}>רשומה חדשה</Button>
        <Button size="md" variant="secondary" icon="calendar" className="flex-1" onClick={() => setEdit("treatment")}>טיפול בדיעבד</Button>
      </div>
      {!list.length ? <EmptyState icon="book" title="היומן ריק" text="טיפולים, שינויים ורשומות יופיעו כאן לפי הסדר." /> : (
        <ol className="space-y-2">
          {list.map((e) => (
            <li key={e.id} className="flex gap-3 rounded-2xl bg-card p-3" data-testid="journal-entry" data-type={e.type}>
              <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-full bg-bg text-ink"><Icon name={EVENT_ICON[e.type] ?? "leaf"} size={20} /></span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[15.5px] font-semibold text-ink">{JOURNAL_LABEL[e.type] ?? "רשומה"}</span>
                  <time className="shrink-0 text-[13px] text-muted" dateTime={e.occurredAt}>{formatDate(e.occurredAt, e.precision !== "day")}</time>
                </div>
                {describe(e, locNames) && <p className="mt-0.5 whitespace-pre-wrap text-[14.5px] leading-relaxed text-ink/90"><bdi>{describe(e, locNames)}</bdi></p>}
                {e.source === "ai_confirmed" && <p className="text-[12px] text-muted">תועד דרך העוזר, באישורך</p>}
                {EDITABLE.has(e.type) && (
                  <div className="mt-1.5 flex gap-3 text-[13.5px] font-semibold">
                    <button type="button" className="text-ink underline-offset-2 hover:underline" onClick={() => setEdit(e)}>עריכה</button>
                    <button type="button" className="text-danger underline-offset-2 hover:underline" onClick={() => void remove(e)}>מחיקה</button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      <EntrySheet plantId={plantId} value={edit} onClose={() => setEdit(null)} />
    </div>
  );
}

function EntrySheet({ plantId, value, onClose }: { plantId: string; value: PlantEvent | "note" | "treatment" | null; onClose: () => void }) {
  const toast = useToast();
  const ev = value && typeof value === "object" ? value : null;
  const isNote = value === "note" || ev?.type === "note";
  const isTreatment = value === "treatment" || (ev && treatmentOf(ev) != null);
  const pl = (ev?.payload ?? {}) as Record<string, string | undefined>;
  const [kind, setKind] = useState<TreatmentKind>("watering");
  const [at, setAt] = useState("");
  const [text, setText] = useState("");
  const [product, setProduct] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const key = ev?.id ?? String(value);
  const inited = useRef<string | null>(null);
  if (value && inited.current !== key) {
    inited.current = key;
    setAt(toLocalInput(ev?.occurredAt ?? new Date().toISOString()));
    setText(pl.text ?? ""); setProduct(pl.product ?? ""); setNotes(pl.notes ?? ""); setKind("watering");
  }
  if (!value && inited.current) inited.current = null;
  const save = async () => {
    setBusy(true);
    try {
      const when = at ? fromLocalInput(at) : null;
      const r = ev
        ? await runOp({ kind: "event.update", eventId: ev.id, set: { ...(when ? { occurredAt: when } : {}), ...(isNote ? { text } : { product: product || null, notes: notes || null }) } })
        : isNote ? await runOp({ kind: "note.add", plantId, text, at: when })
        : await runOp({ kind: "treatment.log", treatment: kind, target: [plantId], at: when, product: kind === "pest" ? product || null : null, notes: notes || null });
      toast(r.summary); onClose();
    } catch (e) { toast(errorText(e)); } finally { setBusy(false); }
  };
  const title = ev ? `עריכת ${JOURNAL_LABEL[ev.type] ?? "רשומה"}` : isNote ? "רשומה חדשה ביומן" : "תיעוד טיפול בדיעבד";
  const showPest = (ev && treatmentOf(ev) === "pest") || (!ev && !isNote && kind === "pest");
  return (
    <Sheet open={Boolean(value)} onClose={onClose} title={title}>
      <div className="space-y-3" data-testid="entry-sheet">
        {!ev && isTreatment && (
          <Field label="טיפול">
            <Select value={kind} onChange={(e) => setKind(e.target.value as TreatmentKind)}>
              {(["watering", "fertilizing", "pest"] as TreatmentKind[]).map((k) => <option key={k} value={k}>{TREATMENT_LABEL[k]}</option>)}
            </Select>
          </Field>
        )}
        <Field label="תאריך ושעה"><Input type="datetime-local" value={at} max={toLocalInput(new Date().toISOString())} onChange={(e) => setAt(e.target.value)} /></Field>
        {isNote && <Field label="טקסט"><Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} /></Field>}
        {showPest && <Field label="חומר או מוצר" optional><Input value={product} onChange={(e) => setProduct(e.target.value)} /></Field>}
        {isTreatment && <Field label="הערות" optional><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>}
        <Button className="w-full" loading={busy} disabled={isNote && !text.trim()} onClick={() => void save()}>שמירה</Button>
      </div>
    </Sheet>
  );
}

// ---------- gallery ----------
function Gallery({ plantId, photos, primary, typeKey, varietyKey }: { plantId: string; photos: Photo[]; primary: string | null; typeKey: string; varietyKey: string }) {
  const toast = useToast();
  const cam = useRef<HTMLInputElement>(null);
  const lib = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const [open, setOpen] = useState<Photo | null>(null);
  const list = [...photos].sort((a, b) => (b.capturedAt ?? b.createdAt).localeCompare(a.capturedAt ?? a.createdAt));
  const add = async (fs: File[]) => {
    if (!fs.length) return;
    setBusy(fs.length);
    let ok = 0;
    for (const f of fs) { try { await addPhoto({ plantId }, f); ok++; } catch { toast("לא הצלחנו לקרוא אחת התמונות — היא לא נוספה"); } finally { setBusy((n) => n - 1); } }
    if (ok) toast(ok === 1 ? "התמונה נוספה — מעלה לענן…" : `${ok} תמונות נוספו — מעלה לענן…`);
  };
  return (
    <div data-testid="gallery">
      <div className="mb-3 flex gap-2">
        <Button size="md" variant="secondary" icon="camera" className="flex-1" onClick={() => cam.current?.click()}>צילום</Button>
        <Button size="md" variant="secondary" icon="image" className="flex-1" onClick={() => lib.current?.click()}>מהגלריה</Button>
        <input ref={cam} data-testid="gallery-camera" type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; void add(fs); }} />
        <input ref={lib} data-testid="gallery-library" type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; void add(fs); }} />
      </div>
      {busy > 0 && <p className="mb-2 text-center text-[14px] text-muted" aria-live="polite">מכינים {busy} תמונות…</p>}
      {!list.length ? <EmptyState icon="image" title="אין עדיין תמונות" text="אפשר לצלם או לבחור כמה תמונות מהגלריה." /> : (
        <div className="grid grid-cols-3 gap-2">
          {list.map((ph) => (
            <button key={ph.id} type="button" onClick={() => setOpen(ph)} className="pressable relative overflow-hidden rounded-xl" data-testid="gallery-photo" aria-label={`תמונה מ־${formatDate(ph.capturedAt ?? ph.createdAt)}`}>
              <PhotoImg photoId={ph.id} className="aspect-square w-full" />
              {ph.id === primary && <span className="absolute start-1 top-1 rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold text-on-ink">ראשית</span>}
              {ph.uploadState !== "uploaded" && <span className={cx("absolute inset-x-1 bottom-1 rounded-full px-2 py-0.5 text-center text-[11px] font-semibold", ph.uploadState === "failed" ? "bg-danger-bg text-danger" : "bg-bg/90 text-ink")}>{ph.uploadState === "failed" ? "ההעלאה נכשלה" : "מעלה…"}</span>}
            </button>
          ))}
        </div>
      )}
      <PhotoViewer photo={open} onClose={() => setOpen(null)} plantId={plantId} isPrimary={open?.id === primary} typeKey={typeKey} varietyKey={varietyKey} />
    </div>
  );
}

function PhotoViewer({ photo, onClose, plantId, isPrimary, typeKey, varietyKey }: { photo: Photo | null; onClose: () => void; plantId: string; isPrimary: boolean; typeKey: string; varietyKey: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  if (!photo) return null;
  // A photo added a moment ago may still be on its way to the server: sync first, then the server can verify it.
  const op = async (fn: () => Promise<{ summary: string }>) => { try { await syncNow(); toast((await fn()).summary); } catch (e) { toast(errorText(e)); } };
  return (
    <Sheet open onClose={() => { setEditing(false); onClose(); }} title="תמונה" full>
      <div className="space-y-3" data-testid="photo-viewer">
        <PhotoImg photoId={photo.id} variant="display" className="max-h-[52dvh] w-full rounded-2xl object-contain" />
        <p className="text-center text-[14px] text-muted">{formatDate(photo.capturedAt ?? photo.createdAt)}{photo.note ? ` · ${photo.note}` : ""}</p>
        {photo.uploadState === "failed" && <Button variant="secondary" className="w-full" onClick={() => void retryUpload(photo.id)}>לנסות להעלות שוב</Button>}
        {editing ? (
          <div className="space-y-2">
            <Field label="תיאור" optional><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <Field label="תאריך הצילום"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <Button className="w-full" onClick={async () => { await mutate<Photo>("photo", photo.id, { note: note.trim() || null, capturedAt: date ? new Date(`${date}T12:00:00`).toISOString() : photo.capturedAt ?? null, capturedSource: date ? "user" : photo.capturedSource }); toast("נשמר"); setEditing(false); onClose(); }}>שמירה</Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Button size="md" variant="secondary" disabled={isPrimary} onClick={() => void op(() => runOp({ kind: "plant.update", plantIds: [plantId], set: { mainPhotoId: photo.id } }))}>{isPrimary ? "התמונה הראשית" : "קביעה כראשית"}</Button>
            <Button size="md" variant="secondary" onClick={() => { setNote(photo.note ?? ""); setDate((photo.capturedAt ?? photo.createdAt).slice(0, 10)); setEditing(true); }}>עריכת פרטים</Button>
            <Button size="md" variant="secondary" onClick={() => void op(() => runOp({ kind: "representative.set", scope: "variety", key: varietyKey, photoId: photo.id }))}>מייצגת לזן</Button>
            <Button size="md" variant="secondary" onClick={() => void op(() => runOp({ kind: "representative.set", scope: "type", key: typeKey, photoId: photo.id }))}>מייצגת לסוג</Button>
            <Button size="md" variant="danger" className="col-span-2" onClick={async () => {
              if (!(await confirm({ title: "מחיקת תמונה", body: "למחוק את התמונה מהגלריה של הצמח?", confirm: "מחיקה", danger: true }))) return;
              await mutate<Photo>("photo", photo.id, { deletedAt: new Date().toISOString() });
              if (isPrimary) await runOp({ kind: "plant.update", plantIds: [plantId], set: { mainPhotoId: null } }).catch(() => {});
              toast("התמונה נמחקה"); onClose();
            }}>מחיקת התמונה</Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
