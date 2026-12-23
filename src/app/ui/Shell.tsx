import { createContext, useContext, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useUi } from "../data/ui-state.ts";
import { onSync, type SyncState } from "../data/sync.ts";
import { Icon, type IconName } from "./icons.tsx";
import { cx } from "./ui.tsx";
import { useEffect } from "react";

// App frame: exactly three primary tabs (right → left: האוסף שלי · רשימת משאלות · סטטיסטיקות), the floating AI
// assistant (physical bottom-LEFT, every screen) and Add Plant (physical bottom-RIGHT, collection screens). The
// assistant opens as an overlay, so the current screen, its scroll position and filters stay as they are.

const TABS: { to: string; label: string; icon: IconName; match: (p: string) => boolean }[] = [
  { to: "/", label: "האוסף שלי", icon: "leaf", match: (p) => p === "/" || p.startsWith("/type/") || p.startsWith("/location/") || p.startsWith("/plant/") },
  { to: "/wishlist", label: "רשימת משאלות", icon: "heart", match: (p) => p.startsWith("/wishlist") },
  { to: "/stats", label: "סטטיסטיקות", icon: "chart", match: (p) => p.startsWith("/stats") },
];

const AssistantCtx = createContext<{ open: boolean; setOpen: (v: boolean) => void }>({ open: false, setOpen: () => {} });
export const useAssistant = () => useContext(AssistantCtx);
export function AssistantProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <AssistantCtx.Provider value={{ open, setOpen }}>{children}</AssistantCtx.Provider>;
}

export function BottomNav() {
  const { pathname } = useLocation();
  return (
    <nav aria-label="ניווט ראשי" className="nav-pad fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card" data-testid="bottom-nav">
      <ul className="mx-auto flex max-w-xl">
        {TABS.map((t) => {
          const active = t.match(pathname);
          return (
            <li key={t.to} className="flex-1">
              <NavLink to={t.to} aria-current={active ? "page" : undefined} className={cx("flex min-h-14 flex-col items-center justify-center gap-0.5 pt-1.5 text-[12.5px]", active ? "font-bold text-ink" : "font-medium text-muted")}>
                <span className={cx("grid h-7 w-12 place-items-center rounded-full", active && "bg-bg")}><Icon name={t.icon} size={21} strokeWidth={active ? 2.2 : 1.8} /></span>
                {t.label}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const FAB = "pressable fixed z-30 grid size-14 place-items-center rounded-full bg-ink text-on-ink shadow-lift";
const fabBottom = { bottom: "calc(env(safe-area-inset-bottom) + 4.6rem)" };

export function AssistantButton() {
  const { setOpen } = useAssistant();
  return (
    <button type="button" aria-label="העוזר האישי (AI)" data-testid="fab-ai" onClick={() => setOpen(true)} className={cx(FAB, "left-4")} style={fabBottom}>
      <Icon name="sparkles" size={26} />
    </button>
  );
}
export function AddPlantButton() {
  const nav = useNavigate();
  const ui = useUi();
  if (ui.selecting) return null;
  return (
    <button type="button" aria-label="הוספת צמח" data-testid="fab-add" onClick={() => nav("/add")} className={cx(FAB, "right-4")} style={fabBottom}>
      <Icon name="plus" size={28} strokeWidth={2.2} />
    </button>
  );
}

export function SyncNotice() {
  const [s, setS] = useState<SyncState>({ status: "idle", pending: 0 });
  useEffect(() => onSync(setS), []);
  if (s.status === "needs-login") {
    return (
      <div className="mx-4 mt-2 flex items-center gap-3 rounded-2xl bg-card p-3 text-[14px]" role="alert">
        <Icon name="cloud" />
        <span className="flex-1">{s.message === "user_changed" ? "החשבון התחלף — טוענים את הנתונים של המשתמש המחובר…" : "צריך להתחבר מחדש כדי לשמור ולסנכרן."}</span>
        <button type="button" className="rounded-full bg-ink px-3 py-1.5 font-semibold text-on-ink" onClick={() => { location.href = `/?reauth=${Date.now()}`; }}>התחברות</button>
      </div>
    );
  }
  if (s.status === "offline") return <div className="mx-4 mt-2 rounded-full bg-card px-4 py-1.5 text-center text-[13px] text-muted">אין חיבור — מוצג העותק שבמכשיר. שינויים נשמרים רק עם חיבור.</div>;
  return null;
}

/** Layout of the three primary screens and everything under them. */
export function MainLayout({ withAdd }: { withAdd?: boolean }) {
  return (
    <div className="pb-nav mx-auto min-h-dvh max-w-xl">
      <SyncNotice />
      <Outlet />
      <AssistantButton />
      {withAdd && <AddPlantButton />}
      <BottomNav />
    </div>
  );
}
