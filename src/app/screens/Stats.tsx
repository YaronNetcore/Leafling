import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { computeStats, formatPrice } from "../../shared/collection.ts";
import { saveProfile, useAllPlants, useLocations, useProfile, useWishlistAll } from "../data/store.ts";
import { useScreenContext } from "../data/ui-state.ts";
import { Icon } from "../ui/icons.tsx";
import { Card, EmptyState, cx } from "../ui/ui.tsx";

// סטטיסטיקות — the 13 approved statistics, computed from the actual records by shared/collection.ts.
// Charts are single-series (ink on the card colour): thin rounded bars, a 2px line, tap/hover values, and a
// table view for each chart. With prices hidden, money values, money bars and their tooltips are not rendered.

const MONTH = new Intl.DateTimeFormat("he-IL", { month: "short", year: "2-digit" });
const monthLabel = (m: string) => MONTH.format(new Date(`${m}-15T12:00:00Z`));

export default function Stats() {
  const plants = useAllPlants();
  const locations = useLocations();
  const wishlist = useWishlistAll();
  const profile = useProfile();
  const nav = useNavigate();
  useScreenContext({ screen: "stats" });
  const hide = Boolean(profile?.hidePrices);
  const s = useMemo(() => (plants && locations && wishlist ? computeStats(plants, locations, wishlist) : null), [plants, locations, wishlist]);
  const [period, setPeriod] = useState<"month" | "year">("month");
  if (!s) return <div className="space-y-3 p-4"><div className="skeleton h-24 rounded-card" /><div className="skeleton h-48 rounded-card" /></div>;
  const money = (n: number | null | undefined) => formatPrice(n, hide);
  const purchases = period === "month" ? s.byMonth.map((m) => ({ key: m.month, label: monthLabel(m.month), count: m.count, amount: m.amount, unknownPrice: m.unknownPrice }))
    : s.byYear.map((y) => ({ key: y.year, label: y.year, count: y.count, amount: y.amount, unknownPrice: y.unknownPrice }));
  return (
    <div data-testid="stats">
      <div className="safe-top flex items-start justify-between gap-3 px-4 pt-2">
        <div>
          <h1 className="display text-[30px] text-ink">סטטיסטיקות</h1>
          <p className="mt-1 text-[15px] text-muted">מחושב מהרשומות באוסף שלך</p>
        </div>
        <button type="button" onClick={() => void saveProfile({ hidePrices: !hide })} aria-pressed={hide} data-testid="toggle-prices"
          className="pressable mt-2 flex items-center gap-1.5 rounded-full bg-card px-3 py-2 text-[13.5px] font-semibold text-ink">
          <Icon name={hide ? "eye" : "eyeOff"} size={18} />{hide ? "הצגת מחירים" : "הסתרת מחירים"}
        </button>
      </div>
      {!s.plants ? (
        <EmptyState icon="chart" title="עוד אין נתונים" text="אחרי שיתווספו צמחים לאוסף, יופיעו כאן הנתונים שלהם." />
      ) : (
        <div className="mt-4 space-y-4 px-4">
          <div className="grid grid-cols-3 gap-2" data-testid="stat-totals">
            <Tile label="צמחים" value={s.plants} />
            <Tile label="סוגים" value={s.types} />
            <Tile label="זנים" value={s.varieties} />
          </div>
          {s.mostCommonVariety && (
            <Card className="p-4">
              <div className="text-[13.5px] text-muted">הזן הנפוץ ביותר</div>
              <div className="display mt-0.5 text-[21px] text-ink" data-testid="most-common"><bdi>{s.mostCommonVariety.typeLabel} {s.mostCommonVariety.label}</bdi></div>
              <div className="text-[14px] text-muted">{s.mostCommonVariety.count} צמחים</div>
            </Card>
          )}

          <Section title="כסף" note={s.spend.unknownCount ? `${s.spend.unknownCount} צמחים בלי מחיר רכישה ידוע — לא נספרו בסכומים ובממוצע.` : undefined}>
            <div className="grid grid-cols-2 gap-2" data-testid="money">
              <Tile small label="הוצאה כוללת" value={money(s.spend.total)} />
              <Tile small label="מחיר ממוצע" value={s.spend.average == null ? "אין נתונים" : money(s.spend.average)} />
              <div className="col-span-2 rounded-2xl bg-card-soft p-3">
                <div className="text-[13.5px] text-muted">הצמח היקר ביותר</div>
                {s.mostExpensive
                  ? <button type="button" className="mt-0.5 flex w-full items-baseline justify-between gap-2 text-start" onClick={() => nav(`/plant/${s.mostExpensive!.plantId}`)}><bdi className="text-[16px] font-semibold text-ink">{s.mostExpensive.name}</bdi><span className="font-semibold text-ink">{money(s.mostExpensive.price)}</span></button>
                  : <div className="text-[15px] text-muted">אין מחירים ידועים</div>}
              </div>
            </div>
          </Section>

          <Section title="רכישות לאורך זמן" note={s.unknownDate.count ? `${s.unknownDate.count} צמחים בלי תאריך רכישה ידוע — לא שויכו לחודש או לשנה.` : undefined}
            action={<div className="flex rounded-full bg-bg p-0.5 text-[13px]">{(["month", "year"] as const).map((p) => <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)} className={cx("rounded-full px-3 py-1 font-semibold", period === p ? "bg-ink text-on-ink" : "text-ink")}>{p === "month" ? "חודשי" : "שנתי"}</button>)}</div>}>
            {!purchases.length ? <p className="text-[14.5px] text-muted">אין צמחים עם תאריך רכישה ידוע.</p> : (
              <>
                <ColumnChart title="מספר צמחים שנרכשו" data={purchases.map((p) => ({ key: p.key, label: p.label, value: p.count, text: `${p.count} צמחים` }))} />
                {!hide && <ColumnChart title="הוצאה (מחירים ידועים)" data={purchases.map((p) => ({ key: p.key, label: p.label, value: p.amount, text: `${money(p.amount)}${p.unknownPrice ? ` (+${p.unknownPrice} בלי מחיר)` : ""}` }))} />}
              </>
            )}
          </Section>

          <Section title="גידול האוסף" note="מספר הצמחים שבאוסף היום, לפי החודש שבו כל אחד נוסף ל־Leafling. צמחים שנמחקו אינם נספרים, ולכן זה לא שחזור מדויק של גודל האוסף בעבר.">
            <GrowthChart data={s.growth} />
          </Section>

          <Section title="לפי סוג"><Bars data={s.byType.map((t) => ({ key: t.key, label: t.label, value: t.count }))} testid="by-type" /></Section>
          <Section title="לפי זן"><Bars data={s.byVariety.map((v) => ({ key: v.key, label: `${v.typeLabel} ${v.label}`, value: v.count }))} limit={10} testid="by-variety" /></Section>
          <Section title="לפי מיקום"><Bars data={s.byLocation.map((l) => ({ key: l.id ?? "none", label: l.label, value: l.count }))} testid="by-location" /></Section>

          <Section title="רשימת המשאלות">
            <div className="grid grid-cols-2 gap-2" data-testid="wish-stats">
              <Tile small label="פריטים" value={s.wishlist.items} />
              <Tile small label="שווי משוער" value={money(s.wishlist.value)} />
            </div>
            {s.wishlist.unknownPrice > 0 && <p className="mt-2 text-[13px] text-muted">{s.wishlist.unknownPrice} פריטים בלי מחיר משוער — לא נכללו בשווי.</p>}
          </Section>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, small }: { label: string; value: ReactNode; small?: boolean }) {
  return (
    <div className={cx("rounded-2xl bg-card p-3", !small && "text-center")}>
      <div className={cx("display text-ink", small ? "text-[20px]" : "text-[28px]")}><bdi>{value}</bdi></div>
      <div className="text-[13.5px] text-muted">{label}</div>
    </div>
  );
}

function Section({ title, children, note, action }: { title: string; children: ReactNode; note?: string; action?: ReactNode }) {
  return (
    <section className="rounded-card bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2"><h2 className="display text-[19px] text-ink">{title}</h2>{action}</div>
      {children}
      {note && <p className="mt-3 text-[12.5px] leading-relaxed text-muted">{note}</p>}
    </section>
  );
}

/** Horizontal bars, direct-labelled (category name + count), longest first. */
function Bars({ data, limit, testid }: { data: { key: string; label: string; value: number }[]; limit?: number; testid?: string }) {
  const [all, setAll] = useState(false);
  const shown = limit && !all ? data.slice(0, limit) : data;
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div data-testid={testid}>
      <ul className="space-y-2">
        {shown.map((d) => (
          <li key={d.key}>
            <div className="flex items-baseline justify-between gap-2 text-[14.5px]"><bdi className="truncate text-ink">{d.label}</bdi><span className="shrink-0 font-semibold text-ink">{d.value}</span></div>
            <div className="mt-1 h-2 rounded-full bg-bg" aria-hidden><div className="h-2 rounded-full bg-ink" style={{ width: `${(d.value / max) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
      {limit && data.length > limit && <button type="button" className="mt-2 text-[14px] font-semibold text-ink underline" onClick={() => setAll(!all)}>{all ? "פחות" : `הצגת כל ${data.length}`}</button>}
    </div>
  );
}

/** Vertical columns over time (oldest → newest, reading in time order), tap/hover for the value, table view. */
function ColumnChart({ title, data }: { title: string; data: { key: string; label: string; value: number; text: string }[] }) {
  const [sel, setSel] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...data.map((d) => d.value));
  const cur = data.find((d) => d.key === sel) ?? data[data.length - 1];
  return (
    <figure className="mb-4 last:mb-0">
      <figcaption className="mb-1 flex items-center justify-between text-[14px] text-muted">
        <span>{title}</span>
        <button type="button" className="text-[13px] font-semibold text-ink underline" onClick={() => setTable(!table)}>{table ? "גרף" : "טבלה"}</button>
      </figcaption>
      {table ? <DataTable rows={data.map((d) => [d.label, d.text])} /> : (
        <>
          <div className="text-[14.5px] font-semibold text-ink" aria-live="polite">{cur.label}: {cur.text}</div>
          <div dir="ltr" className="mt-2 flex h-28 items-end gap-1 border-b border-line-strong" role="img" aria-label={`${title}: ${data.map((d) => `${d.label} ${d.text}`).join(", ")}`}>
            {data.map((d) => (
              <button key={d.key} type="button" onClick={() => setSel(d.key)} onMouseEnter={() => setSel(d.key)} aria-label={`${d.label}: ${d.text}`}
                className="group flex h-full min-w-2 flex-1 items-end justify-center" style={{ maxWidth: 36 }}>
                <span className={cx("block w-full max-w-5 rounded-t-[4px]", (sel ?? data[data.length - 1].key) === d.key ? "bg-ink" : "bg-ink/55")} style={{ height: `${Math.max(2, (d.value / max) * 100)}%` }} />
              </button>
            ))}
          </div>
          <div dir="ltr" className="mt-1 flex justify-between text-[11.5px] text-muted"><span>{data[0].label}</span>{data.length > 1 && <span>{data[data.length - 1].label}</span>}</div>
        </>
      )}
    </figure>
  );
}

function GrowthChart({ data }: { data: { month: string; added: number; total: number }[] }) {
  const [sel, setSel] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  if (!data.length) return <p className="text-[14.5px] text-muted">אין עדיין נתונים.</p>;
  const W = 320, H = 120, P = 6;
  const max = Math.max(1, ...data.map((d) => d.total));
  const x = (i: number) => (data.length === 1 ? W / 2 : P + (i * (W - 2 * P)) / (data.length - 1));
  const y = (v: number) => H - P - (v / max) * (H - 2 * P);
  const i = sel ?? data.length - 1;
  return (
    <figure data-testid="growth">
      <figcaption className="mb-1 flex items-center justify-between text-[14px] text-muted">
        <span>סך הצמחים לפי חודש ההוספה</span>
        <button type="button" className="text-[13px] font-semibold text-ink underline" onClick={() => setTable(!table)}>{table ? "גרף" : "טבלה"}</button>
      </figcaption>
      {table ? <DataTable rows={data.map((d) => [monthLabel(d.month), `${d.total} (נוספו ${d.added})`])} /> : (
        <>
          <div className="text-[14.5px] font-semibold text-ink" aria-live="polite">{monthLabel(data[i].month)}: {data[i].total} צמחים (נוספו {data[i].added})</div>
          <svg direction="ltr" viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label={`גידול האוסף: ${data.map((d) => `${monthLabel(d.month)} ${d.total}`).join(", ")}`}>
            <line x1={0} x2={W} y1={H - P} y2={H - P} stroke="var(--line-strong)" strokeWidth={1} />
            <polyline fill="none" stroke="var(--ink)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" points={data.map((d, k) => `${x(k)},${y(d.total)}`).join(" ")} />
            {data.map((d, k) => (
              <g key={d.month}>
                <circle cx={x(k)} cy={y(d.total)} r={k === i ? 5 : 3.5} fill="var(--ink)" stroke="var(--card)" strokeWidth={2} />
                <rect x={x(k) - 14} y={0} width={28} height={H} fill="transparent" onClick={() => setSel(k)} onMouseEnter={() => setSel(k)} />
              </g>
            ))}
          </svg>
          <div dir="ltr" className="mt-1 flex justify-between text-[11.5px] text-muted"><span>{monthLabel(data[0].month)}</span>{data.length > 1 && <span>{monthLabel(data[data.length - 1].month)}</span>}</div>
        </>
      )}
    </figure>
  );
}

function DataTable({ rows }: { rows: string[][] }) {
  return (
    <table className="w-full text-[14px]">
      <tbody>{rows.map((r, k) => <tr key={k} className="border-b border-line last:border-0">{r.map((c, j) => <td key={j} className={cx("py-1.5", j ? "text-end font-semibold text-ink" : "text-muted")}><bdi>{c}</bdi></td>)}</tr>)}</tbody>
    </table>
  );
}
