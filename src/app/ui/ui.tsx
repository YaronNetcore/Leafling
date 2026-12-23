import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { usePhotoUrl } from "../data/media.ts";
import { Icon, type IconName } from "./icons.tsx";

// Leafling 2.0 UI kit — Botanical Editorial (tokens in styles.css). Surfaces use the approved card colour,
// text and icons the approved ink colour; primary emphasis is ink on the light theme.

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ---------- Buttons ----------
type BtnVariant = "primary" | "secondary" | "outline" | "text" | "danger";
const BTN: Record<BtnVariant, string> = {
  primary: "bg-ink text-on-ink shadow-soft",
  secondary: "bg-card text-ink",
  outline: "bg-transparent text-ink border border-line-strong",
  text: "bg-transparent text-ink underline-offset-4 hover:underline",
  danger: "bg-danger-bg text-danger",
};
export function Button({ variant = "primary", icon, loading, size = "lg", className, children, ...rest }:
  { variant?: BtnVariant; icon?: IconName; loading?: boolean; size?: "lg" | "md" | "sm" } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const sz = size === "lg" ? "min-h-13 px-6 text-[17px]" : size === "md" ? "min-h-11 px-5 text-[16px]" : "min-h-10 px-4 text-[15px]";
  return (
    <button type="button" {...rest} disabled={rest.disabled || loading} aria-busy={loading || undefined}
      className={cx("pressable inline-flex items-center justify-center gap-2 rounded-full font-semibold disabled:opacity-50", sz, BTN[variant], className)}>
      {loading ? <Spinner /> : icon ? <Icon name={icon} size={20} /> : null}
      <span>{children}</span>
    </button>
  );
}
export const Spinner = ({ className }: { className?: string }) => <span className={cx("inline-block size-5 animate-spin rounded-full border-2 border-current border-t-transparent", className)} aria-hidden />;

export function IconButton({ icon, label, className, filled, ...rest }: { icon: IconName; label: string; filled?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={label} title={label} {...rest}
      className={cx("pressable grid size-11 shrink-0 place-items-center rounded-full", filled ? "bg-ink text-on-ink shadow-soft" : "bg-card text-ink", className)}>
      <Icon name={icon} size={22} />
    </button>
  );
}

export function BackButton({ to, className, label = "חזרה" }: { to?: string; className?: string; label?: string }) {
  const nav = useNavigate();
  return <IconButton icon="back" label={label} className={className} onClick={() => (to ? nav(to) : history.length > 1 ? nav(-1) : nav("/"))} />;
}

// ---------- Surfaces ----------
export function Card({ className, children, onClick }: { className?: string; children: ReactNode; onClick?: () => void }) {
  if (onClick) return <button type="button" onClick={onClick} className={cx("pressable block w-full rounded-card bg-card text-start", className)}>{children}</button>;
  return <div className={cx("rounded-card bg-card", className)}>{children}</div>;
}

export function Chip({ selected, children, onClick, className, count }: { selected?: boolean; children: ReactNode; onClick?: () => void; className?: string; count?: number }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected}
      className={cx("pressable inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[15px] font-medium",
        selected ? "bg-ink text-on-ink" : "bg-card text-ink", className)}>
      {children}{count != null && <span className={cx("text-[13px]", selected ? "opacity-80" : "text-muted")}>{count}</span>}
    </button>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full bg-card p-1">
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} onClick={() => onChange(o.id)}
          className={cx("pressable min-h-10 flex-1 rounded-full px-3 text-[15px] font-semibold", o.id === value ? "bg-ink text-on-ink shadow-soft" : "text-ink")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------- Brand (the original approved logo: smiling-pot icon + wordmark) ----------
export function Logo({ className }: { className?: string }) {
  // The approved original icon itself (smiling pot + "Leafling" wordmark) — unmodified, only scaled.
  return <img src="/icons/icon-192.png" alt="Leafling" className={cx("inline-block size-12 rounded-2xl shadow-soft", className)} draggable={false} />;
}
export const Wordmark = Logo;

export function PageTitle({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="px-4 pt-2">
      <h1 className="display text-[30px] text-ink">{title}</h1>
      {subtitle && <div className="mt-1 text-[15px] text-muted">{subtitle}</div>}
      {children}
    </div>
  );
}

export function TopBar({ start, end, center }: { start?: ReactNode; end?: ReactNode; center?: ReactNode }) {
  return (
    <header className="safe-top flex items-center justify-between gap-3 px-4 pb-1">
      <div className="flex min-w-11 justify-start">{start}</div>
      <div className="min-w-0 flex-1 truncate text-center">{center}</div>
      <div className="flex min-w-11 justify-end">{end}</div>
    </header>
  );
}

// ---------- Photos ----------
/** A personal photo (by id) or the neutral placeholder. Never a stock image. */
export function Photo({ photoId, variant = "thumb", className, alt = "" }: { photoId?: string | null; variant?: "thumb" | "display"; className?: string; alt?: string }) {
  const url = usePhotoUrl(photoId, variant);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  if (!url || failed) return <Placeholder className={className} />;
  return <img src={url} alt={alt} loading="lazy" onError={() => setFailed(true)} className={cx("object-cover", className)} />;
}
export function Placeholder({ className }: { className?: string }) {
  return (
    <div className={cx("grid place-items-center text-ink/45", className)} style={{ background: "linear-gradient(140deg, var(--placeholder-a), var(--placeholder-b))" }} aria-hidden>
      <Icon name="leaf" size={36} strokeWidth={1.2} />
    </div>
  );
}

// ---------- Text blocks ----------
export function EmptyState({ title, text, action, icon = "sprout" }: { title: string; text?: string; action?: ReactNode; icon?: IconName }) {
  return (
    <div className="rise flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-4 grid size-20 place-items-center rounded-full bg-card text-ink"><Icon name={icon} size={38} strokeWidth={1.4} /></div>
      <h2 className="display text-[21px] text-ink">{title}</h2>
      {text && <p className="mt-2 max-w-xs text-[15px] leading-relaxed text-muted">{text}</p>}
      {action && <div className="mt-5 flex w-full max-w-xs flex-col gap-2">{action}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 mt-6 flex items-center justify-between gap-2 px-1">
      <h2 className="display text-[20px] text-ink">{children}</h2>
      {action}
    </div>
  );
}

export function InfoNote({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-2xl bg-card-soft p-3 text-[14px] leading-relaxed text-muted", className)}>{children}</div>;
}

// ---------- Forms ----------
export function Field({ label, optional, children, hint }: { label: string; optional?: boolean; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block px-1 text-[15px] font-semibold text-ink">{label}{optional && <span className="font-normal text-muted"> (לא חובה)</span>}</span>
      {children}
      {hint && <span className="mt-1 block px-1 text-[13px] text-muted">{hint}</span>}
    </label>
  );
}

export function Input({ icon, className, ...rest }: { icon?: IconName } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="flex min-h-13 items-center gap-3 rounded-2xl bg-card px-4">
      {icon && <Icon name={icon} className="shrink-0 text-ink/70" />}
      <input {...rest} className={cx("min-w-0 flex-1 bg-transparent py-3 text-[17px] text-ink outline-none placeholder:text-faint", className)} />
    </div>
  );
}

export function Select({ icon, children, ...rest }: { icon?: IconName } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative flex min-h-13 items-center gap-3 rounded-2xl bg-card px-4">
      {icon && <Icon name={icon} className="shrink-0 text-ink/70" />}
      <select {...rest} className="min-w-0 flex-1 appearance-none bg-transparent py-3 text-[17px] text-ink outline-none">{children}</select>
      <Icon name="down" size={20} className="pointer-events-none shrink-0 text-muted" />
    </div>
  );
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx("w-full rounded-2xl bg-card p-4 text-[17px] text-ink outline-none placeholder:text-faint", props.className)} />;
}

// ---------- Bottom sheet & dialogs ----------
export function Sheet({ open, onClose, title, children, full }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; full?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="סגירה" className="fade-in absolute inset-0" style={{ background: "var(--overlay)" }} onClick={onClose} />
      <div ref={ref} tabIndex={-1} className={cx("sheet-in relative overflow-y-auto overscroll-contain rounded-t-[26px] bg-bg px-4 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-3 shadow-lift outline-none", full ? "h-[92dvh]" : "max-h-[90dvh]")}>
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-line-strong" aria-hidden />
        {title && <h2 className="display mb-4 text-center text-[21px] text-ink">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

interface ConfirmOpts { title: string; body?: ReactNode; confirm: string; cancel?: string; danger?: boolean }
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), []);
  const done = (v: boolean) => { state?.resolve(v); setState(null); };
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      <Sheet open={Boolean(state)} onClose={() => done(false)} title={state?.title}>
        {state && (
          <div className="space-y-4" data-testid="confirm-dialog">
            {state.body && <div className="text-center text-[16px] leading-relaxed text-ink">{state.body}</div>}
            <div className="flex flex-col gap-2">
              <Button variant={state.danger ? "danger" : "primary"} onClick={() => done(true)}>{state.confirm}</Button>
              <Button variant="secondary" onClick={() => done(false)}>{state.cancel ?? "ביטול"}</Button>
            </div>
          </div>
        )}
      </Sheet>
    </ConfirmCtx.Provider>
  );
}
export const useConfirm = () => useContext(ConfirmCtx);

export function ActionRow({ icon, title, subtitle, onClick, trailing = true }: { icon: IconName; title: string; subtitle?: string; onClick?: () => void; trailing?: boolean }) {
  return (
    <button type="button" onClick={onClick} className="pressable flex w-full items-center gap-3 rounded-2xl bg-card p-3 text-start">
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-bg text-ink"><Icon name={icon} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold text-ink">{title}</span>
        {subtitle && <span className="block truncate text-[14px] leading-snug text-muted">{subtitle}</span>}
      </span>
      {trailing && <Icon name="forward" size={20} className="shrink-0 text-muted" />}
    </button>
  );
}

// ---------- Toast (with an optional action, e.g. undo) ----------
interface ToastMsg { text: string; action?: { label: string; run: () => void }; id: number }
const ToastCtx = createContext<(text: string, action?: ToastMsg["action"]) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, action?: ToastMsg["action"]) => {
    if (timer.current) clearTimeout(timer.current);
    setMsg({ text, action, id: Date.now() });
    timer.current = setTimeout(() => setMsg(null), action ? 7000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <div role="status" aria-live="polite" key={msg.id} className="rise fixed inset-x-4 top-[max(env(safe-area-inset-top),12px)] z-[70] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-[15px] font-medium text-on-ink shadow-lift">
          <span className="flex-1">{msg.text}</span>
          {msg.action && <button type="button" className="rounded-full bg-on-ink/15 px-3 py-1.5 font-semibold" onClick={() => { msg.action!.run(); setMsg(null); }}>{msg.action.label}</button>}
        </div>
      )}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);
