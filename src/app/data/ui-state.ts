import { useEffect, useState, useSyncExternalStore } from "react";
import type { CollectionFilters, SortDir } from "../../shared/collection.ts";
import type { CollectionSort } from "../../shared/types.ts";
import { currentUserId, getMeta, setMeta } from "./db.ts";

// Navigation state that must survive opening a plant (or the assistant) and coming back: view mode, search,
// filters, sorting, expanded variety accordions, scroll positions. Kept in memory and in sessionStorage (per
// signed-in user, so another user on the same device never inherits it).

export interface CollectionUi {
  view: "type" | "location";
  query: string;
  filters: CollectionFilters;
  sort: CollectionSort;
  dir: SortDir;
  expanded: string[];
  scroll: Record<string, number>;
  selecting: boolean;
  selected: string[];
}
const KEY = () => `leafling.ui.${currentUserId ?? "anon"}`;
const fresh = (): CollectionUi => ({ view: "type", query: "", filters: {}, sort: "recent", dir: "desc", expanded: [], scroll: {}, selecting: false, selected: [] });
let state: CollectionUi | null = null;
const listeners = new Set<() => void>();
function load(): CollectionUi {
  if (state) return state;
  try { state = { ...fresh(), ...JSON.parse(sessionStorage.getItem(KEY()) ?? "{}") }; } catch { state = fresh(); }
  state!.selecting = false; state!.selected = [];
  return state!;
}
export function getUi(): CollectionUi { return load(); }
export function setUi(patch: Partial<CollectionUi> | ((s: CollectionUi) => Partial<CollectionUi>)) {
  const cur = load();
  state = { ...cur, ...(typeof patch === "function" ? patch(cur) : patch) };
  try { const { selecting: _a, selected: _b, ...persist } = state; sessionStorage.setItem(KEY(), JSON.stringify(persist)); } catch { /* private mode */ }
  listeners.forEach((l) => l());
}
export function useUi(): CollectionUi {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, load, load);
}
/** Initialise view/sort from the user's saved defaults once per session. */
let defaultsApplied = false;
export function applyDefaults(view?: "type" | "location", sort?: CollectionSort) {
  if (defaultsApplied) return;
  defaultsApplied = true;
  if (sessionStorage.getItem(KEY())) return; // a restored session keeps its own state
  setUi({ ...(view ? { view } : {}), ...(sort ? { sort, dir: sort === "name" ? "asc" : "desc" } : {}) });
}

/** Restores the scroll position of `key` on mount and remembers it on unmount. */
export function useScrollMemory(key: string, ready = true) {
  useEffect(() => {
    if (!ready) return;
    const y = load().scroll[key];
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
    else window.scrollTo(0, 0);
    let last = window.scrollY;
    const on = () => { last = window.scrollY; };
    window.addEventListener("scroll", on, { passive: true });
    return () => { window.removeEventListener("scroll", on); setUi((s) => ({ scroll: { ...s.scroll, [key]: last } })); };
  }, [key, ready]);
}

// ---------- recently visited categories (persisted per user on this device) ----------
export type Visits = Record<string, string>;
let visitsCache: Visits | null = null;
const visitListeners = new Set<() => void>();
export async function recordVisit(key: string) {
  const v = { ...((await getMeta<Visits>("visits")) ?? {}), [key]: new Date().toISOString() };
  visitsCache = v;
  await setMeta("visits", v);
  visitListeners.forEach((l) => l());
}
export function useVisits(): Visits {
  const [v, setV] = useState<Visits>(visitsCache ?? {});
  useEffect(() => {
    let alive = true;
    const read = () => void getMeta<Visits>("visits").then((x) => { if (alive) { visitsCache = x ?? {}; setV(visitsCache); } });
    read();
    visitListeners.add(read);
    return () => { alive = false; visitListeners.delete(read); };
  }, []);
  return v;
}

// ---------- screen context for the AI assistant ----------
export interface ScreenContext { screen: string; plantId?: string | null; typeKey?: string | null; varietyKey?: string | null; locationId?: string | null }
let screen: ScreenContext = { screen: "collection" };
export const setScreenContext = (c: ScreenContext) => { screen = c; };
export const getScreenContext = (): ScreenContext & { selection: string[] } => ({ ...screen, selection: load().selecting ? load().selected : [] });
export function useScreenContext(c: ScreenContext) {
  const k = JSON.stringify(c);
  useEffect(() => { setScreenContext(c); }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ---------- drafts of unfinished forms (per user, on this device; never a collection record) ----------
export interface Draft<T> { fields: T; photos?: File[]; savedAt: string }
export const getDraft = <T,>(key: string) => getMeta<Draft<T>>(`draft:${key}`);
export const saveDraft = <T,>(key: string, d: Omit<Draft<T>, "savedAt">) => setMeta(`draft:${key}`, { ...d, savedAt: new Date().toISOString() });
export async function discardDraft(key: string) { await setMeta(`draft:${key}`, undefined); }
