// ---------- The tool box, the search dock and Deep dive view ----------
// The Tools tab holds every tool as a block. Blocks start in the order the reader uses them; a reader can drag a block
// to where they want it, which pins it there, or switch to their own order only. All of this stays on the device.
//
// The dock is the search box and the pages opened from it, beside the Reader: a small box over the text, then the
// lower half (or the right half on a wide screen), then the whole screen. With Deep dive view on, each page opened
// from the dock or the tool box becomes a tab next to the Reader, so the reader can swap between them.
import { useSyncExternalStore } from "react";

const local = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const session = {
  get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* private mode */ } },
};

/** A small store React can follow. */
function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next: T) => { value = next; listeners.forEach((l) => l()); },
    subscribe: (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
  };
}

// ---------- Tools ----------
/** What a block does: open a page, or change the Reader (word study, the Related tab, parallel translations). */
export type ToolAction = { page: (passage: string) => string } | { reader: "word-study" | "related" | "parallel" };
export interface Tool { id: string; name: string; sub: string; icon: string; color: string; action: ToolAction }

export const TOOLS: Tool[] = [
  { id: "word-study", name: "Word Study", sub: "Tap any word", icon: "word", color: "#254ffe", action: { reader: "word-study" } },
  { id: "related", name: "Related", sub: "Cross references", icon: "related", color: "#0f766e", action: { reader: "related" } },
  { id: "parallel", name: "Parallel", sub: "Two translations", icon: "parallel", color: "#7c3aed", action: { reader: "parallel" } },
  { id: "lexicon", name: "Lexicon", sub: "Hebrew & Greek", icon: "lexicon", color: "#b45309", action: { page: () => "lexicon" } },
  { id: "passages", name: "Compare Passages", sub: "Side by side", icon: "compare", color: "#be185d", action: { page: (p) => `passages-${p}` } },
  { id: "guides", name: "Study Guides", sub: "Your guides", icon: "guide", color: "#2043c5", action: { page: () => "guides" } },
  { id: "highlights", name: "Highlights", sub: "Notes & marks", icon: "highlight", color: "#a16207", action: { page: () => "library-marks" } },
  { id: "timeline", name: "Timeline", sub: "People & events", icon: "timeline", color: "#4d7c0f", action: { page: () => "timeline" } },
  { id: "tree", name: "Family Tree", sub: "Genealogies", icon: "tree", color: "#9f1239", action: { page: () => "tree" } },
];
const TOOL_IDS = new Set(TOOLS.map((t) => t.id));

export interface ToolPrefs {
  /** How many times each tool has been opened. */
  uses: Record<string, number>;
  /** Pinned tools, each at the place the reader put it. */
  pinned: Record<string, number>;
  /** "used": pinned blocks where they were put, the rest by use. "mine": the reader's own order only. */
  mode: "used" | "mine";
  /** The reader's own order (mode "mine"). */
  order: string[];
}
const TOOLS_KEY = "vl.tools";
function loadToolPrefs(): ToolPrefs {
  const blank: ToolPrefs = { uses: {}, pinned: {}, mode: "used", order: [] };
  try {
    const raw = JSON.parse(local.get(TOOLS_KEY) ?? "null");
    if (!raw || typeof raw !== "object") return blank;
    return {
      uses: raw.uses && typeof raw.uses === "object" ? raw.uses : {},
      pinned: raw.pinned && typeof raw.pinned === "object" ? raw.pinned : {},
      mode: raw.mode === "mine" ? "mine" : "used",
      order: Array.isArray(raw.order) ? raw.order.filter((id: unknown) => typeof id === "string" && TOOL_IDS.has(id)) : [],
    };
  } catch { return blank; }
}
const toolPrefs = store<ToolPrefs>(loadToolPrefs());
const saveToolPrefs = (next: ToolPrefs) => { toolPrefs.set(next); local.set(TOOLS_KEY, JSON.stringify(next)); };
export const useToolPrefs = () => useSyncExternalStore(toolPrefs.subscribe, toolPrefs.get);

/** The blocks in order: pinned ones at their places, the rest by use (ties keep the starting order). */
export function orderTools(p: ToolPrefs, tools: Tool[] = TOOLS): Tool[] {
  const base = tools.map((t, i) => ({ t, i }));
  if (p.mode === "mine") {
    const at = (id: string) => { const n = p.order.indexOf(id); return n < 0 ? p.order.length + tools.findIndex((t) => t.id === id) : n; };
    return [...tools].sort((a, b) => at(a.id) - at(b.id));
  }
  const loose = base.filter(({ t }) => p.pinned[t.id] === undefined)
    .sort((a, b) => (p.uses[b.t.id] ?? 0) - (p.uses[a.t.id] ?? 0) || a.i - b.i).map(({ t }) => t);
  const pinned = base.filter(({ t }) => p.pinned[t.id] !== undefined).sort((a, b) => p.pinned[a.t.id] - p.pinned[b.t.id] || a.i - b.i);
  const out = [...loose];
  for (const { t } of pinned) out.splice(Math.min(Math.max(0, p.pinned[t.id]), out.length), 0, t);
  return out;
}

export function noteToolUse(id: string) {
  const p = toolPrefs.get();
  saveToolPrefs({ ...p, uses: { ...p.uses, [id]: (p.uses[id] ?? 0) + 1 } });
}
/** Moves a block to a place. In most-used order the block is pinned there; in the reader's order the order changes. */
export function moveTool(id: string, to: number) {
  const p = toolPrefs.get();
  const now = orderTools(p).map((t) => t.id).filter((x) => x !== id);
  now.splice(Math.max(0, Math.min(to, now.length)), 0, id);
  if (p.mode === "mine") { saveToolPrefs({ ...p, order: now }); return; }
  // Pinned blocks keep their new places, so a later change in use doesn't move them.
  const pinned: Record<string, number> = {};
  now.forEach((x, i) => { if (x === id || p.pinned[x] !== undefined) pinned[x] = i; });
  saveToolPrefs({ ...p, pinned });
}
export function togglePin(id: string) {
  const p = toolPrefs.get();
  const pinned = { ...p.pinned };
  if (pinned[id] !== undefined) delete pinned[id];
  else pinned[id] = orderTools(p).findIndex((t) => t.id === id);
  saveToolPrefs({ ...p, pinned });
}
export function setToolMode(mode: ToolPrefs["mode"]) {
  const p = toolPrefs.get();
  saveToolPrefs({ ...p, mode, order: mode === "mine" && !p.order.length ? orderTools(p).map((t) => t.id) : p.order });
}
export function resetToolOrder() {
  const p = toolPrefs.get();
  saveToolPrefs({ ...p, pinned: {}, order: [], mode: "used" });
}

// ---------- Deep dive view ----------
// Kept on this device from the Aa menu, or for this visit only from the prompt. "Don't ask me again" stops the prompt.
const DEEP_KEY = "vl.deepDive";
const DEEP_SESSION_KEY = "vl.deepDive.session";
const NO_ASK_KEY = "vl.deepDive.noAsk";
interface DeepDive { kept: boolean; session: boolean; noAsk: boolean }
const deep = store<DeepDive>({ kept: local.get(DEEP_KEY) === "1", session: session.get(DEEP_SESSION_KEY) === "1", noAsk: local.get(NO_ASK_KEY) === "1" });
export const useDeepDive = () => { const d = useSyncExternalStore(deep.subscribe, deep.get); return { ...d, on: d.kept || d.session }; };
export const deepDiveOn = () => deep.get().kept || deep.get().session;
/** The Aa menu's checkbox: on or off on this device. Turning it off also ends this visit's Deep dive. */
export function setDeepDiveKept(on: boolean) {
  local.set(DEEP_KEY, on ? "1" : null);
  if (!on) session.set(DEEP_SESSION_KEY, null);
  deep.set({ ...deep.get(), kept: on, session: on ? deep.get().session : false });
  if (!on) closeAllTabs();
}
export function setDeepDiveSession() { session.set(DEEP_SESSION_KEY, "1"); deep.set({ ...deep.get(), session: true }); }
export function setDeepDiveNoAsk(noAsk: boolean) { local.set(NO_ASK_KEY, noAsk ? "1" : null); deep.set({ ...deep.get(), noAsk }); }

// ---------- The dock ----------
export interface DockTab { id: number; route: string }
export interface DockState {
  /** closed: nothing over the Reader. box: the small search box. open: a page beside or over the Reader. */
  mode: "closed" | "box" | "open";
  /** split: the Reader and the page share the screen. full: the page fills it. */
  view: "split" | "full";
  /** The pages opened in the dock. The search is a page like the others ("dock-search"). */
  tabs: DockTab[];
  /** The tab on show; null shows the Reader alone. */
  active: number | null;
  /** A tool waiting on the Deep dive question. */
  asking: { route: string; label: string } | null;
  /** Shown once Deep dive is turned on from the prompt. */
  notice: boolean;
}
export const SEARCH_ROUTE = "dock-search";
// The open tabs last through a reload in this visit, as the search does.
const DOCK_KEY = "vl.dock";
function loadDock(): DockState {
  const blank: DockState = { mode: "closed", view: "split", tabs: [], active: null, asking: null, notice: false };
  try {
    const raw = JSON.parse(session.get(DOCK_KEY) ?? "null");
    if (!raw || !Array.isArray(raw.tabs) || !raw.tabs.length) return blank;
    const tabs: DockTab[] = raw.tabs.filter((t: any) => t && typeof t.id === "number" && typeof t.route === "string");
    if (!tabs.length) return blank;
    const active = tabs.some((t) => t.id === raw.active) ? raw.active : null;
    return { ...blank, mode: "open", view: raw.view === "full" ? "full" : "split", tabs, active };
  } catch { return blank; }
}
const dock = store<DockState>(loadDock());
dock.subscribe(() => {
  const d = dock.get();
  session.set(DOCK_KEY, d.tabs.length ? JSON.stringify({ tabs: d.tabs, active: d.active, view: d.view }) : null);
});
export const useDock = () => useSyncExternalStore(dock.subscribe, dock.get);
export const getDock = dock.get;
const setDock = (patch: Partial<DockState>) => dock.set({ ...dock.get(), ...patch });
let nextTab = Math.max(0, ...dock.get().tabs.map((t) => t.id)) + 1;

/** The Tools tab on the Reader: opens the small search box, or closes the dock if it is showing. */
export function toggleSearchBox() {
  const d = dock.get();
  if (d.mode !== "closed" && !(d.mode === "open" && d.active === null)) { closeDock(); return; }
  setDock({ mode: "box" });
}
export function closeDock() {
  // With Deep dive on, the tabs stay next to the Reader; only the page on show is put away.
  if (deepDiveOn() && dock.get().tabs.length) setDock({ mode: "open", active: null });
  else setDock({ mode: "closed", tabs: [], active: null, view: "split" });
}
/** Runs a search in the dock: the search tab, beside the Reader. */
export function openSearch({ fresh = false } = {}) {
  const d = dock.get();
  const found = d.tabs.find((t) => t.route === SEARCH_ROUTE);
  // A new query from the search box starts the search again (a new id remounts it with the query).
  if (found && fresh) { const id = nextTab++; setDock({ mode: "open", tabs: d.tabs.map((t) => (t.id === found.id ? { ...t, id } : t)), active: id }); return; }
  if (found) { setDock({ mode: "open", active: found.id }); return; }
  const tab = { id: nextTab++, route: SEARCH_ROUTE };
  setDock({ mode: "open", tabs: deepDiveOn() ? [...d.tabs, tab] : [tab], active: tab.id });
}
/** Opens a page in the dock: a new tab with Deep dive on, else in place of what was there. */
export function openInDock(route: string, { newTab = deepDiveOn() } = {}) {
  const d = dock.get();
  if (newTab) {
    const same = d.tabs.find((t) => t.route === route);
    if (same) { setDock({ mode: "open", active: same.id }); return; }
    const tab = { id: nextTab++, route };
    setDock({ mode: "open", tabs: [...d.tabs, tab], active: tab.id });
    return;
  }
  const active = d.tabs.find((t) => t.id === d.active);
  if (active) setDock({ mode: "open", tabs: d.tabs.map((t) => (t.id === active.id ? { ...t, route } : t)) });
  else { const tab = { id: nextTab++, route }; setDock({ mode: "open", tabs: [tab], active: tab.id }); }
}
export function showTab(id: number | null) { setDock({ mode: "open", active: id }); }
export function closeTab(id: number) {
  const d = dock.get();
  const i = d.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const tabs = d.tabs.filter((t) => t.id !== id);
  if (!tabs.length) { setDock({ mode: "closed", tabs: [], active: null, view: "split" }); return; }
  const active = d.active === id ? (deepDiveOn() ? null : tabs[Math.max(0, i - 1)].id) : d.active;
  setDock({ tabs, active });
}
export function closeAllTabs() { setDock({ mode: "closed", tabs: [], active: null, view: "split" }); }
export const setDockView = (view: DockState["view"]) => setDock({ view });

/** Before a page opens from the tool box or the dock with Deep dive off, ask once (unless told not to ask). */
export function askDeepDive(route: string, label: string): boolean {
  const d = deep.get();
  if (d.kept || d.session || d.noAsk) return false;
  setDock({ asking: { route, label } });
  return true;
}
export const clearAsking = () => setDock({ asking: null });
export const showNotice = (on: boolean) => setDock({ notice: on });

// ---------- Reader requests ----------
// A block that changes the Reader (the Related tab, parallel translations) leaves a request the Reader picks up.
const readerRequest = store<"related" | "parallel" | null>(null);
export const useReaderRequest = () => useSyncExternalStore(readerRequest.subscribe, readerRequest.get);
export const requestReader = (r: "related" | "parallel" | null) => readerRequest.set(r);

/** Whether a route is the Reader. */
export const isReaderRoute = (route: string) => { const head = route.split("-")[0]; return head === "" || head === "read"; };
