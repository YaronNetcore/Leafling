import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { buildCollection, formatDate, groupByType, isActivePlant, normalizeName } from "../../shared/collection.ts";
import type { CollectionSort, Profile } from "../../shared/types.ts";
import { currentUserId, deleteLocalUserDb } from "../data/db.ts";
import { backupJson, collectionRows, parseBackup, shareOrDownload, toCsv, toXlsx } from "../data/export.ts";
import { me, signOut } from "../data/identity.ts";
import { errorText, runOp, undoOp } from "../data/ops.ts";
import { saveProfile, useAllPlants, useLocations, useOps, useProfile, useSubstrates, useWishlist } from "../data/store.ts";
import { onSync, resyncFromServer, type SyncState } from "../data/sync.ts";
import { useScreenContext } from "../data/ui-state.ts";
import { SORTS } from "../ui/collection.tsx";
import { ActionRow, BackButton, Button, Chip, EmptyState, Field, Input, Sheet, TopBar, useConfirm, useToast } from "../ui/ui.tsx";

export function applyTheme(theme: Profile["theme"]) {
  const dark = theme === "dark" || (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "hsl(140, 12%, 11%)" : "hsl(128, 22%, 82%)");
}

const SECTIONS: { id: string; icon: Parameters<typeof ActionRow>[0]["icon"]; title: string; sub: string }[] = [
  { id: "types", icon: "leaf", title: "סוגים וזנים", sub: "תיקון שמות של סוגים וזנים" },
  { id: "locations", icon: "pin", title: "מיקומים", sub: "יצירה, שינוי שם ומחיקה" },
  { id: "substrates", icon: "layers", title: "מצעים", sub: "שמות המצעים שבשימוש" },
  { id: "export", icon: "download", title: "ייצוא ל־Excel ו־CSV", sub: "רשימת האוסף כקובץ" },
  { id: "backup", icon: "cloud", title: "גיבוי ושחזור", sub: "קובץ גיבוי של הנתונים" },
  { id: "ai-history", icon: "history", title: "היסטוריית פעולות העוזר", sub: "מה העוזר ביצע באישורך" },
  { id: "data", icon: "user", title: "ניהול הנתונים האישיים", sub: "החשבון והנתונים במכשיר" },
];

export default function Settings() {
  const { section } = useParams();
  useScreenContext({ screen: `settings${section ? `:${section}` : ""}` });
  if (section === "types") return <TypesPage />;
  if (section === "locations") return <LocationsPage />;
  if (section === "substrates") return <SubstratesPage />;
  if (section === "export") return <ExportPage />;
  if (section === "backup") return <BackupPage />;
  if (section === "ai-history") return <AiHistoryPage />;
  if (section === "data") return <DataPage />;
  return <Main />;
}

function Page({ title, children, back = "/settings" }: { title: string; children: React.ReactNode; back?: string }) {
  return (
    <div data-testid={`settings-${title}`}>
      <TopBar start={<BackButton to={back} />} center={<span className="display text-[20px] text-ink">{title}</span>} />
      <div className="space-y-3 px-4 pt-2">{children}</div>
    </div>
  );
}

function Main() {
  const nav = useNavigate();
  const profile = useProfile();
  const toast = useToast();
  const [name, setName] = useState<string | null>(null);
  const theme = profile?.theme ?? "system";
  return (
    <Page title="הגדרות" back="/">
      <section className="rounded-card bg-card p-4" data-testid="settings-name">
        <Field label="השם שלי">
          <div className="flex gap-2">
            <div className="flex-1"><Input value={name ?? profile?.displayName ?? ""} onChange={(e) => setName(e.target.value)} placeholder="איך לקרוא לך?" /></div>
            <Button size="md" disabled={name == null} onClick={async () => { await saveProfile({ displayName: (name ?? "").trim() || null }); setName(null); toast("השם נשמר"); }}>שמירה</Button>
          </div>
        </Field>
      </section>
      <section className="space-y-3 rounded-card bg-card p-4" data-testid="settings-appearance">
        <h2 className="display text-[18px] text-ink">מראה</h2>
        <div className="flex flex-wrap gap-2">
          {([["system", "לפי המכשיר"], ["light", "בהיר"], ["dark", "כהה"]] as const).map(([k, t]) => <Chip key={k} selected={theme === k} onClick={() => { applyTheme(k); void saveProfile({ theme: k }); }}>{t}</Chip>)}
        </div>
      </section>
      <section className="space-y-3 rounded-card bg-card p-4" data-testid="settings-display">
        <h2 className="display text-[18px] text-ink">תצוגת האוסף</h2>
        <div>
          <div className="mb-1.5 text-[15px] text-ink">תצוגת ברירת מחדל</div>
          <div className="flex gap-2">{([["type", "לפי סוג"], ["location", "לפי מיקום"]] as const).map(([k, t]) => <Chip key={k} selected={(profile?.collectionView ?? "type") === k} onClick={() => void saveProfile({ collectionView: k })}>{t}</Chip>)}</div>
        </div>
        <label className="flex items-center justify-between gap-3 text-[15px] text-ink">
          <span>הסתרת מחירים ונתונים כספיים<span className="block text-[13px] text-muted">תצוגה בלבד — המחירים לא נמחקים.</span></span>
          <input type="checkbox" role="switch" className="size-6 accent-[var(--ink)]" checked={Boolean(profile?.hidePrices)} onChange={(e) => void saveProfile({ hidePrices: e.target.checked })} data-testid="hide-prices" />
        </label>
      </section>
      <section className="space-y-2 rounded-card bg-card p-4" data-testid="settings-sort">
        <h2 className="display text-[18px] text-ink">מיון ברירת מחדל</h2>
        <div className="flex flex-wrap gap-2">{SORTS.map((s) => <Chip key={s.id} selected={(profile?.defaultSort ?? "recent") === s.id} onClick={() => void saveProfile({ defaultSort: s.id as CollectionSort })}>{s.label}</Chip>)}</div>
      </section>
      <div className="space-y-2">{SECTIONS.map((s) => <ActionRow key={s.id} icon={s.icon} title={s.title} subtitle={s.sub} onClick={() => nav(`/settings/${s.id}`)} />)}</div>
      <p className="py-4 text-center text-[12px] text-muted">Leafling 2.0 · כניסה מאובטחת דרך Cloudflare Access · <span dir="ltr">{__BUILD_COMMIT__.slice(0, 7)}</span></p>
    </Page>
  );
}

function RenameSheet({ open, title, initial, onClose, onSave }: { open: boolean; title: string; initial: string; onClose: () => void; onSave: (v: string) => Promise<void> }) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setV(initial); }, [open, initial]);
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (!v.trim()) return; setBusy(true); try { await onSave(v.trim()); onClose(); } finally { setBusy(false); } }}>
        <Input value={v} onChange={(e) => setV(e.target.value)} aria-label="שם" autoFocus />
        <Button type="submit" className="w-full" loading={busy} disabled={!v.trim()}>שמירה</Button>
      </form>
    </Sheet>
  );
}

function useRun() {
  const toast = useToast();
  return async (fn: () => Promise<{ summary: string; opId: string; undoable?: boolean }>) => {
    try { const r = await fn(); toast(r.summary, r.undoable ? { label: "ביטול", run: () => void undoOp(r.opId).then((u) => toast(u.summary), (e) => toast(errorText(e))) } : undefined); }
    catch (e) { toast(errorText(e)); }
  };
}

function TypesPage() {
  const plants = useAllPlants();
  const types = useMemo(() => groupByType(buildCollection(plants ?? [])).sort((a, b) => a.label.localeCompare(b.label, "he")), [plants]);
  const [open, setOpen] = useState<string | null>(null);
  const [rename, setRename] = useState<{ scope: "type" | "variety"; key: string; label: string } | null>(null);
  const run = useRun();
  return (
    <Page title="סוגים וזנים">
      <p className="text-[14px] text-muted">שינוי שם משנה את השם בכל הצמחים של הסוג או הזן. הצמחים, היומנים והתמונות נשארים כפי שהם.</p>
      {!types.length && <EmptyState title="אין עדיין סוגים" />}
      {types.map((t) => (
        <div key={t.key} className="rounded-card bg-card p-3">
          <div className="flex items-center gap-2">
            <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setOpen(open === t.key ? null : t.key)} aria-expanded={open === t.key}>
              <span className="display block text-[18px] text-ink"><bdi>{t.label}</bdi></span>
              <span className="text-[13.5px] text-muted">{t.plants.length} צמחים · {t.varieties.length} זנים{t.genus ? <span className="sci ms-1">{t.genus}</span> : null}</span>
            </button>
            <Button size="sm" variant="secondary" className="bg-bg" onClick={() => setRename({ scope: "type", key: t.key, label: t.label })}>שינוי שם</Button>
          </div>
          {open === t.key && (
            <ul className="mt-2 space-y-1.5">
              {t.varieties.map((v) => (
                <li key={v.key} className="flex items-center justify-between gap-2 rounded-xl bg-bg px-3 py-2">
                  <span className="text-[15px] text-ink"><bdi>{v.label || "ללא זן"}</bdi> <span className="text-muted">· {v.plants.length}</span></span>
                  <button type="button" className="text-[14px] font-semibold text-ink underline" onClick={() => setRename({ scope: "variety", key: v.key, label: v.label })}>שינוי שם</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      <RenameSheet open={Boolean(rename)} title={rename?.scope === "type" ? "שם הסוג" : "שם הזן"} initial={rename?.label ?? ""} onClose={() => setRename(null)}
        onSave={(name) => run(() => runOp(rename!.scope === "type" ? { kind: "type.rename", typeKey: rename!.key, name } : { kind: "variety.rename", varietyKey: rename!.key, name }))} />
    </Page>
  );
}

function LocationsPage() {
  const locations = useLocations() ?? [];
  const plants = useAllPlants() ?? [];
  const confirm = useConfirm();
  const run = useRun();
  const [name, setName] = useState("");
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);
  const count = (id: string) => plants.filter((p) => isActivePlant(p) && p.locationId === id).length;
  return (
    <Page title="מיקומים">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; void run(() => runOp({ kind: "location.create", name: name.trim() })).then(() => setName("")); }}>
        <div className="flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="מיקום חדש, למשל: סלון" aria-label="שם מיקום חדש" /></div>
        <Button type="submit" size="md" disabled={!name.trim()}>הוספה</Button>
      </form>
      {!locations.length && <EmptyState icon="pin" title="אין עדיין מיקומים" />}
      {locations.map((l) => (
        <div key={l.id} className="flex items-center gap-2 rounded-2xl bg-card p-3" data-testid="location-row">
          <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold text-ink">{l.name}</span><span className="text-[13.5px] text-muted">{count(l.id)} צמחים</span></span>
          <Button size="sm" variant="secondary" className="bg-bg" onClick={() => setRename({ id: l.id, name: l.name })}>שינוי שם</Button>
          <Button size="sm" variant="danger" onClick={async () => {
            const n = count(l.id);
            if (!(await confirm({ title: "מחיקת מיקום", body: n ? `למחוק את "${l.name}"? ${n} צמחים יעברו ל"ללא מיקום" — הצמחים עצמם לא נמחקים.` : `למחוק את "${l.name}"?`, confirm: "מחיקה", danger: true }))) return;
            await run(() => runOp({ kind: "location.delete", id: l.id }));
          }}>מחיקה</Button>
        </div>
      ))}
      <RenameSheet open={Boolean(rename)} title="שם המיקום" initial={rename?.name ?? ""} onClose={() => setRename(null)} onSave={(n) => run(() => runOp({ kind: "location.rename", id: rename!.id, name: n }))} />
    </Page>
  );
}

function SubstratesPage() {
  const subs = useSubstrates() ?? [];
  const plants = useAllPlants() ?? [];
  const run = useRun();
  const confirm = useConfirm();
  const [name, setName] = useState("");
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);
  const used = [...new Set(plants.filter(isActivePlant).map((p) => (p.substrate ?? "").trim()).filter(Boolean))].filter((x) => !subs.some((s) => normalizeName(s.name) === normalizeName(x)));
  const count = (n: string) => plants.filter((p) => isActivePlant(p) && normalizeName(p.substrate) === normalizeName(n)).length;
  return (
    <Page title="מצעים">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; void run(() => runOp({ kind: "substrate.create", name: name.trim() })).then(() => setName("")); }}>
        <div className="flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="מצע חדש" aria-label="שם מצע חדש" /></div>
        <Button type="submit" size="md" disabled={!name.trim()}>הוספה</Button>
      </form>
      {subs.map((s) => (
        <div key={s.id} className="flex items-center gap-2 rounded-2xl bg-card p-3">
          <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold text-ink">{s.name}</span><span className="text-[13.5px] text-muted">{count(s.name)} צמחים</span></span>
          <Button size="sm" variant="secondary" className="bg-bg" onClick={() => setRename({ id: s.id, name: s.name })}>שינוי שם</Button>
          <Button size="sm" variant="danger" onClick={async () => { if (await confirm({ title: "הסרת מצע", body: `להסיר את "${s.name}" מהרשימה? הצמחים שמסומן אצלם המצע הזה לא ישתנו.`, confirm: "הסרה", danger: true })) await run(() => runOp({ kind: "substrate.delete", id: s.id })); }}>הסרה</Button>
        </div>
      ))}
      {used.length > 0 && (
        <div className="rounded-2xl bg-card-soft p-3">
          <p className="mb-2 text-[14px] text-muted">מצעים שרשומים בצמחים ועוד לא ברשימה:</p>
          <div className="flex flex-wrap gap-2">{used.map((u) => <Chip key={u} onClick={() => void run(() => runOp({ kind: "substrate.create", name: u }))}>+ {u}</Chip>)}</div>
        </div>
      )}
      {!subs.length && !used.length && <EmptyState icon="layers" title="אין עדיין מצעים" />}
      <RenameSheet open={Boolean(rename)} title="שם המצע" initial={rename?.name ?? ""} onClose={() => setRename(null)} onSave={(n) => run(() => runOp({ kind: "substrate.rename", id: rename!.id, name: n }))} />
    </Page>
  );
}

function ExportPage() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const day = new Date().toISOString().slice(0, 10);
  const go = async (kind: "xlsx" | "csv") => {
    setBusy(kind);
    try {
      const { plants, wishlist } = await collectionRows();
      if (kind === "xlsx") await shareOrDownload(toXlsx([{ name: "האוסף", rows: plants }, { name: "רשימת משאלות", rows: wishlist }]), `leafling-${day}.xlsx`);
      else await shareOrDownload(toCsv(plants), `leafling-${day}.csv`);
    } catch { toast("הייצוא לא הצליח — אפשר לנסות שוב."); } finally { setBusy(null); }
  };
  return (
    <Page title="ייצוא">
      <p className="text-[14.5px] text-muted">כל הצמחים הפעילים באוסף עם הפרטים שלהם, ובקובץ Excel גם רשימת המשאלות. הקובץ נוצר במכשיר מהנתונים שלך.</p>
      <Button className="w-full" icon="download" loading={busy === "xlsx"} onClick={() => void go("xlsx")} data-testid="export-xlsx">ייצוא ל־Excel</Button>
      <Button variant="secondary" className="w-full" icon="download" loading={busy === "csv"} onClick={() => void go("csv")} data-testid="export-csv">ייצוא ל־CSV</Button>
    </Page>
  );
}

function BackupPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Page title="גיבוי ושחזור">
      <p className="text-[14.5px] text-muted">הגיבוי כולל את כל הרשומות שלך (צמחים, יומנים, מיקומים, רשימת משאלות, פרטי תמונות). קובצי התמונות עצמם שמורים בענן הפרטי של Leafling.</p>
      <Button className="w-full" icon="download" loading={busy} onClick={async () => {
        setBusy(true);
        try { const { blob, count } = await backupJson(); await shareOrDownload(blob, `leafling-backup-${new Date().toISOString().slice(0, 10)}.json`); toast(`גיבוי של ${count} רשומות נוצר`); }
        catch { toast("צריך חיבור לאינטרנט כדי ליצור גיבוי."); } finally { setBusy(false); }
      }}>הורדת גיבוי</Button>
      <Button variant="secondary" className="w-full" icon="upload" onClick={() => file.current?.click()}>שחזור מקובץ גיבוי</Button>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = "";
        if (!f) return;
        let records;
        try { records = parseBackup(await f.text()); } catch { toast("הקובץ אינו גיבוי של Leafling."); return; }
        if (!(await confirm({ title: "שחזור מגיבוי", body: `בקובץ ${records.length} רשומות. ישוחזרו רק רשומות שחסרות באוסף שלך — שום רשומה קיימת לא תשתנה או תימחק.`, confirm: "שחזור" }))) return;
        try { const r = await runOp({ kind: "data.restore", records }); toast(r.summary); } catch (x) { toast(errorText(x)); }
      }} />
    </Page>
  );
}

function AiHistoryPage() {
  const ops = useOps();
  const run = useRun();
  const ai = (ops ?? []).filter((o) => o.source === "ai");
  return (
    <Page title="היסטוריית העוזר">
      {!ai.length ? <EmptyState icon="history" title="העוזר עוד לא ביצע פעולות" text="כל פעולה שהעוזר מבצע — רק אחרי אישורך — תופיע כאן." /> : (
        <ul className="space-y-2" data-testid="ai-history">
          {ai.map((o) => (
            <li key={o.id} className="rounded-2xl bg-card p-3">
              <div className="flex items-baseline justify-between gap-2"><span className="text-[15.5px] font-semibold text-ink">{o.summary}</span><time className="shrink-0 text-[12.5px] text-muted">{formatDate(o.at, true)}</time></div>
              {o.request && <p className="mt-0.5 text-[14px] text-muted">בקשה: <bdi>״{o.request}״</bdi></p>}
              <p className="text-[13px] text-muted">{o.status === "undone" ? `בוטל ${formatDate(o.undoneAt, true)}` : "בוצע"} · {o.affected.plants} צמחים · {o.affected.records} רשומות</p>
              {o.status === "done" && o.undo && <Button size="sm" variant="secondary" className="mt-2 bg-bg" onClick={() => void run(() => undoOp(o.id))}>ביטול הפעולה</Button>}
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

function DataPage() {
  const plants = useAllPlants() ?? [];
  const wish = useWishlist() ?? [];
  const locations = useLocations() ?? [];
  const confirm = useConfirm();
  const toast = useToast();
  const [s, setS] = useState<SyncState>({ status: "idle", pending: 0 });
  useEffect(() => onSync(setS), []);
  const active = plants.filter(isActivePlant);
  return (
    <Page title="הנתונים שלי">
      <div className="rounded-card bg-card p-4 text-[15px] text-ink">
        <p>מחובר/ת בתור <span dir="ltr" className="font-semibold">{me?.email ?? "—"}</span>.</p>
        <p className="mt-1 text-muted">{active.length} צמחים באוסף · {locations.length} מיקומים · {wish.length} ברשימת המשאלות. הנתונים פרטיים ונפרדים מכל משתמש אחר.</p>
        <p className="mt-1 text-[13px] text-muted">סנכרון: {s.status === "idle" ? "מעודכן" : s.status === "offline" ? "אין חיבור" : s.status === "syncing" ? "מסנכרן…" : "דורש תשומת לב"}{s.pending ? ` · ${s.pending} שינויים ממתינים` : ""}</p>
      </div>
      <Button variant="secondary" className="w-full" icon="refresh" onClick={() => void resyncFromServer().then(() => toast("הנתונים נטענו מחדש מהענן"))}>טעינה מחדש מהענן</Button>
      <Button variant="secondary" className="w-full" icon="logout" onClick={async () => { if (!s.pending || (await confirm({ title: "התנתקות", body: `יש ${s.pending} שינויים שעוד לא סונכרנו; הם יישמרו במכשיר.`, confirm: "התנתקות" }))) signOut(); }}>התנתקות / החלפת משתמש</Button>
      <Button variant="secondary" className="w-full" disabled={s.pending > 0} onClick={async () => {
        if (!currentUserId || !(await confirm({ title: "מחיקת העותק במכשיר", body: "למחוק את העותק המקומי של הנתונים מהמכשיר הזה? הנתונים בענן נשמרים.", confirm: "מחיקה מהמכשיר", danger: true }))) return;
        await deleteLocalUserDb(currentUserId); signOut();
      }}>מחיקת העותק המקומי מהמכשיר</Button>
      <div className="rounded-2xl bg-danger-bg p-3">
        <p className="text-[14px] text-danger">מחיקת כל הצמחים מהאוסף (אפשר לבטל מיד אחרי, או בהיסטוריה). יומנים ותמונות נשמרים.</p>
        <Button variant="danger" className="mt-2 w-full border border-danger/40" disabled={!active.length} onClick={async () => {
          if (!(await confirm({ title: "מחיקת כל האוסף", body: `למחוק את כל ${active.length} הצמחים מהאוסף?`, confirm: `מחיקת ${active.length} צמחים`, danger: true }))) return;
          try { const r = await runOp({ kind: "plant.delete", plantIds: active.map((p) => p.id) }); toast(r.summary, { label: "ביטול", run: () => void undoOp(r.opId).then((u) => toast(u.summary)) }); }
          catch (e) { toast(errorText(e)); }
        }}>מחיקת כל הצמחים</Button>
      </div>
    </Page>
  );
}

