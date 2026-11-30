// ---------- The Reader's dock: the search box, the half-screen view and Deep dive tabs ----------
// Tapping Tools in the Reader opens a small search box over the text with the reader's top tools. A search opens the
// results in the lower half (the right half on a wide screen), with the Reader still live above; each half scrolls on
// its own. The results can fill the screen, or close so the Reader fills it again. With Deep dive view on, pages opened
// from the dock or the tool box open as tabs next to the Reader, and any of them can sit beside the Reader the same way.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { setNavigateHook, setPref, getData, navigate, toast } from "./store";
import { hashForReference, readHash, readingSpot } from "./routes";
import { parseReference } from "../core/references";
import { refOf } from "../core/bible";
import {
  askDeepDive, clearAsking, closeDock, closeTab, deepDiveOn, getDock, isReaderRoute, noteToolUse, openInDock, openSearch, orderTools,
  requestReader, SEARCH_ROUTE, setDeepDiveKept, setDeepDiveNoAsk, setDeepDiveSession, setDockView, showNotice, showTab,
  TOOLS, useDeepDive, useDock, useToolPrefs, type Tool,
} from "./tools";
import { SearchView, setSearchQuery } from "./pages/explore";
import { Sheet } from "./ui";

// ---------- Icons ----------
const ICONS: Record<string, ReactNode> = {
  word: <><path d="M5 19 10 5h1l5 14M7 14h7" /><path d="M18 9v10" /></>,
  related: <><rect x="3" y="3" width="8" height="10" rx="1.5" /><rect x="13" y="11" width="8" height="10" rx="1.5" /><path d="M11 7h3.5A2.5 2.5 0 0 1 17 9.5V11" /><path d="m15 9 2 2 2-2" /></>,
  parallel: <path d="M4 5h6v14H4zM14 5h6v14h-6z" />,
  lexicon: <><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4Z" /><path d="M5 17a3 3 0 0 1 3-3h11" /></>,
  compare: <path d="M8 4v16M16 4v16M4 8h4M16 12h4M4 16h4" />,
  guide: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h5" /></>,
  highlight: <><path d="m14 4 6 6-9 9H5v-6z" /><path d="M4 21h16" /></>,
  timeline: <><path d="M3 12h18" /><circle cx="7" cy="12" r="2" /><circle cx="14" cy="12" r="2" /><path d="M7 6v4M14 14v4M19 7v3" /></>,
  tree: <><circle cx="12" cy="5" r="2.5" /><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M12 7.5V12M6 15.5V12h12v3.5" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  grammar: <><path d="M4 7h10M4 12h7M4 17h10" /><path d="m16 10 2.5 7L21 10" /></>,
  synopsis: <><rect x="3" y="4" width="4" height="16" rx="1" /><rect x="10" y="4" width="4" height="16" rx="1" /><rect x="17" y="4" width="4" height="16" rx="1" /></>,
  textual: <><path d="M6 3h9l4 4v14H6z" /><path d="M9 12h7M9 16h4" /><path d="m14 15 3 3" /></>,
  symbols: <><path d="M12 3 4 7v6c0 4 3.5 7 8 8 4.5-1 8-4 8-8V7z" /><path d="M12 8v8M8 12h8" /></>,
  scroll: <><path d="M7 4h11a2 2 0 0 1 2 2v1h-4" /><path d="M16 7v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1h10" /><path d="M7 4a2 2 0 0 0-2 2v11M9 9h4M9 13h4" /></>,
  quill: <><path d="M20 4C12 5 7 10 5 19" /><path d="M20 4c-1 6-5 10-11 11" /><path d="M4 21l2-2" /></>,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14c3 0 5 2 5 5" /></>,
  paths: <><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M8.5 6H14a3 3 0 0 1 0 6h-4a3 3 0 0 0 0 6h5.5" /></>,
  places: <><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" /><circle cx="12" cy="10" r="2.5" /></>,
  dictionary: <><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" /><path d="M4 21a2 2 0 0 1 2-2h13v2M9 7h6M9 11h4" /></>,
  church: <><path d="M12 2v4M10 4h4" /><path d="M5 21V11l7-5 7 5v10z" /><path d="M10 21v-5h4v5" /></>,
  dating: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path d="M12 14v3M12 19h.01" /></>,
  writers: <><circle cx="12" cy="7" r="3.5" /><path d="M5 21c0-4 3-7 7-7s7 3 7 7" /><path d="M9 3.5 12 2l3 1.5" /></>,
  creeds: <><path d="M5 3h14v18l-7-4-7 4z" /><path d="M12 7v6M9 10h6" /></>,
  glossary: <><path d="M4 19V5l8-2 8 2v14l-8 2z" /><path d="M12 3v18M7 8h2M7 12h2M15 8h2M15 12h2" /></>,
  family: <><circle cx="8" cy="6" r="2.5" /><circle cx="16" cy="6" r="2.5" /><circle cx="12" cy="13" r="2" /><path d="M3 21c0-4 2.5-7 5-7M21 21c0-4-2.5-7-5-7M9 21c0-2.5 1.5-4 3-4s3 1.5 3 4" /></>,
  ai: <><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /><path d="m12 8 1.5 2.5L16 12l-2.5 1.5L12 16l-1.5-2.5L8 12l2.5-1.5Z" /></>,
  read: <path d="M3 5.5C5.5 4 8.5 4 12 6c3.5-2 6.5-2 9-.5V19c-2.5-1.5-5.5-1.5-9 .5-3.5-2-6.5-2-9-.5V5.5ZM12 6v13.5" />,
  page: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  expand: <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />,
  shrink: <path d="M4 14h6v6M20 10h-6V4M10 14l-7 7M14 10l7-7" />,
  tabs: <><rect x="3" y="7" width="14" height="13" rx="2" /><path d="M7 7V5a1 1 0 0 1 1-1h11a2 2 0 0 1 2 2v10a1 1 0 0 1-1 1h-3" /></>,
  pin: <><path d="M9 4h6l-1 6 3 3H7l3-3z" /><path d="M12 13v7" /></>,
  grip: <><circle cx="9" cy="6" r="1.3" /><circle cx="15" cy="6" r="1.3" /><circle cx="9" cy="12" r="1.3" /><circle cx="15" cy="12" r="1.3" /><circle cx="9" cy="18" r="1.3" /><circle cx="15" cy="18" r="1.3" /></>,
};
export const Icon = ({ name, size = 18, width = 1.9 }: { name: string; size?: number; width?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name] ?? ICONS.page}</svg>
);
export const ToolIcon = ({ tool }: { tool: Tool }) => <span className="tool-ic" style={{ background: tool.color }}><Icon name={tool.icon} size={19} width={2} /></span>;

// ---------- Opening tools ----------
/** The passage the reader is on, for tools that start from it ("john-13-34"). */
export function currentPassage(): string {
  const { lastRead: { book, chapter } } = getData();
  const spot = readingSpot();
  const reference = spot?.label && parseReference(spot.label) ? spot.label : refOf(book, chapter);
  return (hashForReference(reference) ?? readHash({ book, chapter })).slice(5);
}
const readerHome = () => { const { lastRead: { book, chapter } } = getData(); return readHash({ book, chapter }); };

const HEAD_LABELS: Record<string, string> = {
  lexicon: "Lexicon", word: "Word Study", passages: "Compare Passages", guides: "Study Guides", guide: "Study guide", library: "Highlights",
  timeline: "Timeline", tree: "Family Tree", people: "People", person: "Person", topic: "Topic", topics: "Topics", explore: "Search", search: "Search",
  writers: "Writers", writer: "Writer", creeds: "Creeds", creed: "Creed", glossary: "Terms", term: "Term", places: "Places", place: "Place",
  church: "Church history", event: "Church history", compare: "Compare texts", synopsis: "Synopsis", symbols: "Symbols", morph: "Grammar",
  note: "Note", notebook: "Notebook", dictionary: "Dictionary", book: "Book", books: "Books", on: "Writers", ask: "Ask", paths: "Relatives",
};
/** A short name for a tab. */
export function tabLabel(route: string): string {
  if (route === SEARCH_ROUTE) return "Search";
  const [head, ...rest] = route.split("-");
  const tail = rest.join(" ");
  if (head === "word" && tail) return tail.toUpperCase();
  if ((head === "topic" || head === "person" || head === "writer" || head === "term" || head === "creed") && tail) return tail.replace(/\b\w/g, (c) => c.toUpperCase());
  return HEAD_LABELS[head] ?? (head ? head[0].toUpperCase() + head.slice(1) : "Page");
}

/** A tool block: the Reader changes for the first three; the rest open a page (a tab with Deep dive on). */
export function openTool(tool: Tool, from: "toolbox" | "dock") {
  noteToolUse(tool.id);
  if ("reader" in tool.action) {
    if (tool.action.reader === "word-study") { setPref("wordStudy", true); toast("Word study is on. Tap any word to look it up."); }
    else requestReader(tool.action.reader);
    if (from === "dock") closeDock();
    if (!isReaderRoute(location.hash.slice(1))) navigate(readerHome());
    return;
  }
  openPage(tool.action.page(currentPassage()), tool.name);
}
/** Opens a page from the tool box or the dock: as a tab beside the Reader with Deep dive on, else as a page. */
export function openPage(route: string, label = tabLabel(route)) {
  if (askDeepDive(route, label)) return;
  if (deepDiveOn()) { openAsTab(route); return; }
  navigate(route);
}
function openAsTab(route: string) {
  openInDock(route, { newTab: true });
  setDockView("full");
  if (!isReaderRoute(location.hash.slice(1))) navigate(readerHome());
}

// ---------- The dock ----------
/** Mounted once by the app. `render` draws a page for a route, as the main view would. */
export function Dock({ route, wide, render }: { route: string; wide: boolean; render: (route: string) => ReactNode }) {
  const d = useDock();
  const deep = useDeepDive();
  const onReader = isReaderRoute(route);
  const shown = onReader && d.mode === "open" && d.active !== null;
  const active = d.tabs.find((t) => t.id === d.active);
  const showStrip = onReader && deep.on && d.tabs.length > 0;
  const split = shown && d.view === "split";
  const full = shown && d.view === "full";

  // The page under the dock: room below (or beside) the Reader for the half-screen view, and hidden from a screen
  // reader and the keyboard while a page fills the screen.
  useEffect(() => {
    const el = document.documentElement;
    el.classList.toggle("vdock-split", split);
    el.classList.toggle("vdock-full", full);
    el.classList.toggle("vdock-strip", showStrip);
    const main = document.querySelector("main");
    if (main) { if (full) main.setAttribute("inert", ""); else main.removeAttribute("inert"); }
    return () => { el.classList.remove("vdock-split", "vdock-full", "vdock-strip"); main?.removeAttribute("inert"); };
  }, [split, full, showStrip]);

  // Escape closes the box, or puts the page away, unless a sheet or menu is open over it.
  useEffect(() => {
    if (!onReader || d.mode === "closed") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".sheet-wrap, .verse-menu")) return;
      if (d.mode === "box" || (active && !deep.on)) closeDock(); else if (active) showTab(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onReader, d.mode, active, deep.on]);

  // A move made from inside the dock page (a result, a button that calls navigate) stays in the dock: in a new tab
  // from the search with Deep dive on, else in the same tab. Moves to the Reader go to the Reader above.
  const inside = useRef(false);
  useEffect(() => {
    setNavigateHook((hash) => {
      if (!inside.current) return false;
      return routeFromDock(hash);
    });
    return () => setNavigateHook(null);
  }, []);
  const mark = () => { inside.current = true; setTimeout(() => { inside.current = false; }, 0); };
  const onLinkClick = (e: React.MouseEvent) => {
    const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || a.target || a.hasAttribute("download") || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const href = a.getAttribute("href") ?? "";
    if (!href.startsWith("#") || href.length < 2) return;
    if (routeFromDock(href.slice(1))) e.preventDefault();
  };

  return (
    <>
      {showStrip && <TabStrip active={full ? d.active : null} />}
      {onReader && d.mode === "box" && <SearchBox />}
      {shown && active && (
        <section className={`vdock-pane ${d.view}${wide ? " side" : ""}`} aria-label={tabLabel(active.route)}
          onClickCapture={(e) => { mark(); onLinkClick(e); }} onKeyDownCapture={mark} onSubmitCapture={mark} onChangeCapture={mark}>
          <PaneHead tabs={d.tabs} active={active.id} view={d.view} deep={deep.on} />
          <div className="vdock-body">
            {active.route === SEARCH_ROUTE ? <SearchView dock key={active.id} autoFocus={false} /> : <div key={active.id} className="vdock-page">{render(active.route)}</div>}
          </div>
        </section>
      )}
      {d.asking && <DeepDivePrompt route={d.asking.route} label={d.asking.label} />}
      {d.notice && <SessionNotice />}
    </>
  );
}

/** Where a link or move from the dock goes. Returns true when the dock took it. */
function routeFromDock(hash: string): boolean {
  if (isReaderRoute(hash)) return false;
  const d = getDock();
  const active = d.tabs.find((t) => t.id === d.active);
  if (!active) return false;
  const deep = deepDiveOn();
  if (deep) { openInDock(hash, { newTab: active.route === SEARCH_ROUTE }); return true; }
  // Deep dive off: from the search, ask first (the prompt then opens it); else the page opens in place of the Reader.
  if (askDeepDive(hash, tabLabel(hash))) return true;
  return false;
}

function PaneHead({ tabs, active, view, deep }: { tabs: { id: number; route: string }[]; active: number; view: "split" | "full"; deep: boolean }) {
  const current = tabs.find((t) => t.id === active)!;
  return (
    <div className="vdock-head">
      {view === "split" && <div className="vdock-grip" aria-hidden="true" />}
      <div className="vdock-head-row">
        {deep && view === "split" && tabs.length > 1 ? (
          <div className="seg vdock-seg" role="tablist" aria-label="Pages beside the Reader">
            {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={t.id === active} className={t.id === active ? "on" : ""} onClick={() => showTab(t.id)}>{tabLabel(t.route)}</button>)}
          </div>
        ) : <h2 className="vdock-title">{tabLabel(current.route)}</h2>}
        <div className="vdock-actions">
          {view === "split"
            ? <button type="button" className="icon-btn" aria-label="Full screen" title="Full screen" onClick={() => setDockView("full")}><Icon name="expand" size={17} /></button>
            : <button type="button" className="icon-btn" aria-label="Share the screen with the Reader" title="Beside the Reader" onClick={() => setDockView("split")}><Icon name="shrink" size={17} /></button>}
          <button type="button" className="icon-btn" aria-label={deep ? `Close ${tabLabel(current.route)}` : "Close and return to the Reader"} title="Close" onClick={() => closeTab(active)}><Icon name="close" size={17} width={2.2} /></button>
        </div>
      </div>
    </div>
  );
}

function TabStrip({ active }: { active: number | null }) {
  const d = useDock();
  return (
    <div className="vdock-tabs" role="tablist" aria-label="Open pages">
      <button type="button" role="tab" aria-selected={active === null} className={`vdock-tab${active === null ? " on" : ""}`} onClick={() => showTab(null)}>
        <Icon name="read" size={15} /><span>Reader</span>
      </button>
      {d.tabs.map((t) => (
        <span key={t.id} className={`vdock-tab${active === t.id ? " on" : ""}`}>
          <button type="button" role="tab" aria-selected={active === t.id} onClick={() => { showTab(t.id); if (d.view === "split" && active !== null) setDockView("full"); }}>
            <Icon name={t.route === SEARCH_ROUTE ? "search" : "page"} size={15} /><span>{tabLabel(t.route)}</span>
          </button>
          <button type="button" className="vdock-tab-x" aria-label={`Close ${tabLabel(t.route)}`} onClick={() => closeTab(t.id)}><Icon name="close" size={13} width={2.4} /></button>
        </span>
      ))}
    </div>
  );
}

/** The small search box over the Reader, with the reader's top four tools. */
function SearchBox() {
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const prefs = useToolPrefs();
  const top = orderTools(prefs).slice(0, 4);
  // On a computer the cursor goes straight into the box. On a phone or tablet the keyboard waits for a tap on the
  // field, so the box and the top tools stay in view when it opens.
  useEffect(() => { if (matchMedia("(hover: hover) and (pointer: fine)").matches) input.current?.focus({ preventScroll: true }); }, []);
  // When the keyboard is up, the box sits just above it rather than behind it.
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setLift(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => { vv.removeEventListener("resize", update); vv.removeEventListener("scroll", update); };
  }, []);
  const run = (e: React.FormEvent) => {
    e.preventDefault();
    const text = q.trim();
    if (!text) return;
    const hash = hashForReference(text);
    if (hash && parseReference(text)) { closeDock(); navigate(hash); return; }
    setSearchQuery(text);
    openSearch({ fresh: true });
  };
  return (
    <div className={`vdock-box${lift > 80 ? " keyboard" : ""}`} role="dialog" aria-label="Search or open a tool" style={lift > 80 ? { bottom: lift + 8 } : undefined}>
      <div className="vdock-box-head">
        <span className="fine">Search or open a tool</span>
        <button type="button" className="icon-btn" aria-label="Close search" onClick={closeDock}><Icon name="close" size={16} width={2.2} /></button>
      </div>
      <form className="vdock-field" onSubmit={run} role="search">
        <Icon name="search" />
        <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search words, verses or topics" aria-label="Search words, verses or topics" enterKeyHint="search" />
        <button type="submit" className="btn small primary" disabled={!q.trim()}>Search</button>
      </form>
      <p className="vdock-label">Your top tools</p>
      <div className="vdock-top">
        {top.map((t) => <button key={t.id} type="button" className="vdock-top-tool" onClick={() => openTool(t, "dock")}><ToolIcon tool={t} /><span>{t.name.split(" ")[0]}</span></button>)}
      </div>
      <a className="btn small vdock-all" href="#tools" onClick={() => closeDock()}>Open tool box (all {TOOLS.length} tools)</a>
    </div>
  );
}

/** Asked when a page opens from the tool box or the dock and Deep dive is off. */
function DeepDivePrompt({ route, label }: { route: string; label: string }) {
  const [noAsk, setNoAsk] = useState(false);
  const yes = () => {
    clearAsking();
    setDeepDiveSession();
    openAsTab(route);
    showNotice(true);
  };
  const no = () => {
    clearAsking();
    if (noAsk) setDeepDiveNoAsk(true);
    const d = getDock();
    // From the dock, the page opens on its own, with the search kept for when the reader comes back.
    if (d.mode === "open") showTab(null);
    navigate(route);
  };
  return (
    <Sheet title={`Open ${label} in its own tab?`} onClose={() => clearAsking()} manageFocus>
      <div className="deep-prompt">
        <span className="deep-prompt-ic" aria-hidden="true"><Icon name="tabs" size={22} /></span>
        <p>With Deep dive view, each search or tool opens as a tab next to the Reader, so you can swap back and forth. Your place in the Reader stays put while you study.</p>
        <button type="button" className="btn primary" onClick={yes}>Turn on Deep dive</button>
        <button type="button" className="btn" onClick={no}>Not now</button>
        <label className="reader-check"><input type="checkbox" checked={noAsk} onChange={(e) => setNoAsk(e.target.checked)} /> Don't ask me again</label>
      </div>
    </Sheet>
  );
}

/** After turning Deep dive on from the prompt: it lasts this visit; the Aa menu keeps it on. */
function SessionNotice() {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => { const t = setTimeout(() => showNotice(false), 12000); return () => clearTimeout(t); }, []);
  return (
    <div className="deep-notice" role="status">
      <div>
        <strong>Deep dive is on for this session</strong>
        <p>To keep it on, turn on Deep dive view in the Aa menu.</p>
      </div>
      <div className="deep-notice-actions">
        <button type="button" className="link-btn" onClick={() => showNotice(false)}>OK</button>
        <button ref={button} type="button" className="btn small primary" onClick={() => { setDeepDiveKept(true); showNotice(false); toast("Deep dive view stays on. Change it any time in Aa."); }}>Keep it on</button>
      </div>
    </div>
  );
}
