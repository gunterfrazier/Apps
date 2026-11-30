// ---------- On a computer: the sidebar, and the reader's desk tools ----------
// From 1,100 px wide, the four tabs along the bottom become a sidebar with every part of the app by name, grouped
// the way people study (Read, Study, Guides, Library), with recent places under them. It folds down to icons.
// The reader uses the width for columns beside the text (a second and third translation, and the Hebrew or Greek of
// each verse), a study panel you can widen by dragging its edge, keyboard shortcuts, and a right-click menu on verses.
// Phones are unchanged.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getVerseIn, refOf, type TranslationId } from "../core/bible";
import { getVerseWords, normalizeStrongs, type WordTuple } from "../core/lexicon";
import { copyText } from "./files";
import { useAiOn } from "./ai-client";
import { askAbout, HIGHLIGHT_COLORS, update, useData, type HighlightColor } from "./store";
import { readHash } from "./routes";
import { bookName } from "../core/references";
import { pushHighlights } from "./youversion";
import { Sheet, useAsync } from "./ui";
import { isReaderRoute, toggleSearchBox } from "./tools";

/* ---------- Things kept on this computer only ---------- */
const local = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

/* ---------- The sidebar ---------- */
const I: Record<string, ReactNode> = {
  read: <path d="M3 5.5C5.5 4 8.5 4 12 6c3.5-2 6.5-2 9-.5V19c-2.5-1.5-5.5-1.5-9 .5-3.5-2-6.5-2-9-.5V5.5ZM12 6v13.5" />,
  study: <path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  tools: <><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></>,
  word: <path d="M4 19 9 5l5 14M6 14h6M15 9h5M17.5 9v10" />,
  people: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.7-3.4 3-5.2 6-5.2s5.3 1.8 6 5.2M16 4.8a3 3 0 0 1 0 6M18 14.6c1.6.6 2.6 2.4 3 5.4" /></>,
  timeline: <path d="M3 12h18M7 8v8M12 6v12M17 9v6" />,
  church: <path d="M12 2v4M10 4h4M5 21V11l7-5 7 5v10M9 21v-5a3 3 0 0 1 6 0v5" />,
  creed: <path d="M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6" />,
  writer: <path d="M4 20c4-1 9-6 14-14l2 2C14 14 9 18 4 20Zm0 0 3-5" />,
  term: <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4Zm0 13a3 3 0 0 1 3-3h11" />,
  ask: <path d="M4 5h16v11H9l-5 4V5Zm5 5h.01M12 10h.01M15 10h.01" />,
  guides: <path d="M6 3h9l4 4v14H6zM9 9h7M9 13h7M9 17h4" />,
  plus: <path d="M12 5v14M5 12h14" />,
  library: <path d="M4 4h4v16H4zM9 4h4v16H9zM15 5l3-1 4 15-4 1z" />,
  note: <path d="M5 4h14v12l-4 4H5zM15 20v-4h4M8 9h8M8 13h5" />,
  memory: <path d="M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10Z" />,
  progress: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  sources: <path d="M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Zm0 0v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />,
  family: <><circle cx="8" cy="7" r="2.6" /><circle cx="16.5" cy="9" r="2" /><path d="M3.5 20c.5-4 2.3-6 4.5-6s4 2 4.5 6M13 20c.4-3 1.8-4.6 3.5-4.6S19.6 17 20 20" /></>,
  compare: <path d="M4 5h6v14H4zM14 5h6v14h-6z" />,
  recent: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
};
type Item = { hash: string; label: string; icon: keyof typeof I; heads: string[] };
// The four destinations, in the order of the phone's tab bar. Every tool has one home here; links elsewhere in the
// app can still open it with a passage or word filled in.
const NAV: { title: string; items: Item[] }[] = [
  { title: "Read", items: [{ hash: "read", label: "Reader", icon: "read", heads: ["", "read", "picture"] }] },
  { title: "Tools", items: [
    { hash: "explore", label: "Search", icon: "search", heads: ["explore", "search", "books", "book", "topics", "topic", "letters"] },
    { hash: "tools", label: "Tool box", icon: "tools", heads: ["tools", "study", "compare", "synopsis", "textual", "dc", "originals", "af", "josephus", "symbols", "places", "place"] },
    { hash: "passages", label: "Compare passages", icon: "compare", heads: ["passages"] },
    { hash: "lexicon", label: "Hebrew and Greek", icon: "word", heads: ["lexicon", "word", "morph"] },
    { hash: "people", label: "People", icon: "people", heads: ["people", "person", "tree", "paths"] },
    { hash: "timeline", label: "Bible timeline", icon: "timeline", heads: ["timeline", "dating"] },
    { hash: "church", label: "Church history", icon: "church", heads: ["church", "event", "history"] },
    { hash: "creeds", label: "Creeds", icon: "creed", heads: ["creeds", "creed"] },
    { hash: "writers", label: "Writers", icon: "writer", heads: ["writers", "writer", "excerpt", "on"] },
    { hash: "glossary", label: "Theological terms", icon: "term", heads: ["glossary", "term", "dictionary"] },
    { hash: "ask", label: "Ask", icon: "ask", heads: ["ask", "ai"] },
    { hash: "new", label: "New guide", icon: "plus", heads: ["new"] },
  ] },
  { title: "My Library", items: [
    { hash: "library", label: "Recent work", icon: "recent", heads: [] },
    { hash: "guides", label: "Study guides", icon: "guides", heads: ["guides", "guide", "shared", "s"] },
    { hash: "notebook", label: "Notebook", icon: "note", heads: ["notebook", "note"] },
    { hash: "library-marks", label: "Saved passages", icon: "library", heads: [] },
    { hash: "memorize", label: "Memory verses", icon: "memory", heads: ["memorize"] },
    { hash: "reading", label: "Reading progress", icon: "progress", heads: ["reading"] },
    { hash: "sources", label: "My sources", icon: "sources", heads: ["sources"] },
    { hash: "family", label: "Family library", icon: "family", heads: ["family"] },
  ] },
];
const svg = (d: ReactNode) => <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;

export function useMini() {
  const [mini, setMini] = useState(() => local.get("vl.nav.mini") === "1");
  useEffect(() => { document.documentElement.classList.toggle("nav-mini", mini); local.set("vl.nav.mini", mini ? "1" : "0"); }, [mini]);
  return [mini, setMini] as const;
}

export function DeskNav({ route }: { route: string }) {
  const { recent } = useData();
  const [mini, setMini] = useMini();
  const head = route.split("-")[0];
  // Settings & downloads lives behind the header's settings button, so "library-settings" isn't My Library's home.
  // The Library page's own tabs: #library-marks is Saved passages, its notes tab sits with the Notebook.
  const active = (it: Item) => it.hash === route || it.heads.includes(head) || (it.hash === "library" && route === "library-recent") || (it.hash === "notebook" && route === "library-notes");
  // A short list of places you've been, without repeats of the same passage or of a link already in the sidebar.
  const permanent = new Set(NAV.flatMap((g) => g.items.map((it) => it.hash)));
  const seen = new Set<string>();
  const recents = recent.filter((r) => {
    const label = r.label.trim();
    if (r.hash === route || !label || permanent.has(r.hash) || seen.has(label.toLowerCase())) return false;
    seen.add(label.toLowerCase());
    return true;
  }).slice(0, 5);
  return (
    <nav className="desk-nav" aria-label="Main">
      <div className="desk-nav-scroll">
        {NAV.map((group) => (
          <div className="desk-nav-group" key={group.title}>
            <p className="desk-nav-title">{group.title}</p>
            {group.items.map((it) => {
              const on = active(it);
              // In the Reader, Search opens the search beside the text instead of leaving it.
              const inReader = it.hash === "explore" && isReaderRoute(route);
              return <a key={it.hash} href={`#${it.hash}`} className={on ? "on" : ""} aria-current={on ? "page" : undefined} title={mini ? it.label : undefined}
                onClick={inReader ? (e) => { e.preventDefault(); toggleSearchBox(); } : undefined}>{svg(I[it.icon])}<span>{it.label}</span></a>;
            })}
          </div>
        ))}
        {recents.length > 0 && (
          <div className="desk-nav-group desk-nav-recent">
            <p className="desk-nav-title">Recent</p>
            {recents.map((r) => <a key={r.hash} href={`#${r.hash}`} title={r.label}>{svg(I.recent)}<span>{r.label}</span></a>)}
          </div>
        )}
      </div>
      <button type="button" className="desk-nav-fold" onClick={() => setMini(!mini)} aria-pressed={mini} aria-label={mini ? "Show the sidebar's names" : "Fold the sidebar to icons"} title={mini ? "Show names" : "Icons only"}>
        {svg(<path d={mini ? "m10 7 5 5-5 5" : "m14 7-5 5 5 5"} />)}<span>Icons only</span>
      </button>
    </nav>
  );
}

/* ---------- The study panel's width ---------- */
const DOCK_MIN = 340, DOCK_MAX = 820;
const setDock = (w: number) => document.documentElement.style.setProperty("--dock-w", `${Math.round(w)}px`);
{ const saved = Number(local.get("vl.dock.w")); if (saved >= DOCK_MIN && saved <= DOCK_MAX) setDock(saved); }

/** The study panel's left edge: drag it to widen or narrow the panel, or use the arrow keys on it. Double-click resets. */
export function DockHandle() {
  const start = useRef<{ x: number; w: number } | null>(null);
  const width = () => (document.querySelector(".study-dock") as HTMLElement | null)?.offsetWidth ?? 480;
  const clamp = (w: number) => Math.max(DOCK_MIN, Math.min(DOCK_MAX, w, innerWidth - 520));
  const save = (w: number) => { setDock(w); local.set("vl.dock.w", String(Math.round(w))); };
  return (
    <div className="dock-resize" role="separator" aria-orientation="vertical" aria-label="Study panel width" tabIndex={0} title="Drag to resize. Double-click to reset."
      aria-valuemin={DOCK_MIN} aria-valuemax={DOCK_MAX}
      onPointerDown={(e) => { e.preventDefault(); (e.target as HTMLElement).setPointerCapture(e.pointerId); start.current = { x: e.clientX, w: width() }; document.documentElement.classList.add("dock-dragging"); }}
      onPointerMove={(e) => { if (start.current) setDock(clamp(start.current.w + (start.current.x - e.clientX))); }}
      onPointerUp={() => { if (start.current) save(width()); start.current = null; document.documentElement.classList.remove("dock-dragging"); }}
      onDoubleClick={() => { document.documentElement.style.removeProperty("--dock-w"); local.set("vl.dock.w", ""); }}
      onKeyDown={(e) => { const d = e.key === "ArrowLeft" ? 32 : e.key === "ArrowRight" ? -32 : 0; if (d) { e.preventDefault(); save(clamp(width() + d)); } }} />
  );
}

/* ---------- The Hebrew or Greek beside each verse ---------- */
export function useChapterWords(book: number, chapter: number, count: number, on: boolean) {
  const { data } = useAsync(async () => {
    if (!on || !count) return null;
    const verses = await Promise.all(Array.from({ length: count }, (_, i) => getVerseWords(book, chapter, i + 1)));
    return { key: `${book}:${chapter}`, verses };
  }, [book, chapter, count, on]);
  return data?.key === `${book}:${chapter}` ? data.verses : null;
}
export function OriginalCell({ words, hebrew }: { words: WordTuple[] | undefined; hebrew: boolean }) {
  if (!words) return <div className="orig-cell" aria-hidden="true" />;
  if (!words.length) return <div className="orig-cell"><span className="fine">No original-language words here.</span></div>;
  return (
    <div className={`orig-cell ${hebrew ? "rtl" : ""}`} dir={hebrew ? "rtl" : "ltr"} lang={hebrew ? "he" : "grc"} onClick={(e) => e.stopPropagation()}>
      {words.map((w, i) => {
        const id = normalizeStrongs(w[3]);
        const inner = <><b className={hebrew ? "hebrew" : "greek"}>{w[0]}</b><small dir="ltr" lang="en">{w[2]}</small></>;
        return id ? <a key={i} className="ow" href={`#word-${id.toLowerCase()}`} title={`${w[1]}: ${w[2]}`}>{inner}</a> : <span key={i} className="ow">{inner}</span>;
      })}
    </div>
  );
}

/* ---------- Right-click on a verse ---------- */
export function setHighlight(book: number, chapter: number, from: number, to: number, color: HighlightColor | null) {
  const keys = Array.from({ length: to - from + 1 }, (_, i) => `${book}:${chapter}:${from + i}`);
  update((d) => {
    const h = { ...d.highlights };
    for (const k of keys) { if (color) h[k] = color; else delete h[k]; }
    return { ...d, highlights: h };
  });
  pushHighlights(book, chapter, keys.map((_, i) => from + i), color);
}
/* ---------- Copying and sharing a verse, a passage or a chapter ---------- */
// The words, with a verse number before each verse after the first, then the reference, the translation and a link
// back to the passage in Veritas Logos, the way the Logos app copies Scripture:
//   Since, then, you have been raised with Christ... 2 Set your minds on things above...
//   (Colossians 3:1–5, NIV, https://veritaslogos.com/app/#read-colossians-3-1-5-niv)
const SHARE_HOME = "https://veritaslogos.com/app/";
export async function passageForSharing(translation: TranslationId, book: number, chapter: number, verse: number, end: number, whole = false) {
  const parts: string[] = [];
  let from: TranslationId = translation;
  for (let v = verse; v <= end; v++) {
    const r = await getVerseIn(translation, book, chapter, v);
    from = r.translation;
    if (r.text) parts.push(v === verse ? r.text : `${v} ${r.text}`);
  }
  const reference = whole ? `${bookName(book)} ${chapter}` : refOf(book, chapter, verse, end > verse ? end : undefined);
  const url = `${SHARE_HOME}#${readHash({ book, chapter, ...(whole ? {} : { verse, verseEnd: end }), translation: from })}`;
  return { reference, translation: from, url, text: `${parts.join(" ")}\n\n(${reference}, ${from}, ${url})` };
}
/** Opens the phone's share sheet with the passage, or copies it where there is none (most computers). */
export async function sharePassage(how: "share" | "copy", translation: TranslationId, book: number, chapter: number, verse: number, end: number, whole = false) {
  const p = await passageForSharing(translation, book, chapter, verse, end, whole);
  if (how === "share" && typeof navigator.share === "function") {
    try { await navigator.share({ title: `${p.reference} (${p.translation})`, text: p.text }); return; }
    catch (e) { if ((e as Error).name === "AbortError") return; }
  }
  await copyText(p.text, `${p.reference} copied`);
}
export const canShare = () => typeof navigator !== "undefined" && typeof navigator.share === "function";

export interface VerseMenuAt { x: number; y: number; verse: number; end: number; quote?: string }
export function VerseMenu({ at, book, chapter, translation, onStudy, onNote, onClose }: {
  at: VerseMenuAt; book: number; chapter: number; translation: TranslationId;
  onStudy: () => void; onNote: () => void; onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const { highlights, bookmarks } = useData();
  const { verse, end } = at, reference = refOf(book, chapter, verse, end > verse ? end : undefined);
  const key = `${book}:${chapter}:${verse}${end > verse ? `-${end}` : ""}`;
  const current = highlights[`${book}:${chapter}:${verse}`];
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("button")?.focus();
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = [...(box.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
        const i = items.indexOf(document.activeElement as HTMLElement);
        items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    setTimeout(() => document.addEventListener("pointerdown", out), 0);
    document.addEventListener("keydown", esc, true); addEventListener("scroll", onClose, { passive: true }); addEventListener("blur", onClose);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc, true); removeEventListener("scroll", onClose); removeEventListener("blur", onClose); };
  }, []);
  const quote = at.quote;
  const ai = useAiOn();
  const passage = refToHash(book, chapter, verse, end);
  const about = quote ? `“${quote}” (${reference}, ${translation})` : `${reference} (${translation})`;
  const copy = async () => {
    if (quote) {
      const p = await passageForSharing(translation, book, chapter, verse, end);
      await copyText(`“${quote}”\n\n(${p.reference}, ${p.translation}, ${p.url})`, "Copied with the reference");
    } else await sharePassage("copy", translation, book, chapter, verse, end);
    onClose();
  };
  const search = () => {
    try { sessionStorage.setItem("vl.search", JSON.stringify({ q: quote, mode: "phrase", scope: "all", translation: "" })); } catch { /* storage off */ }
    location.hash = "#explore"; onClose();
  };
  const x = Math.min(at.x, innerWidth - 250), y = Math.min(at.y, innerHeight - 440);
  const item = (label: string, act: () => void, hint?: string) => <button type="button" role="menuitem" onClick={act}><span>{label}</span>{hint && <kbd>{hint}</kbd>}</button>;
  return (
    <div className="verse-menu" role="menu" aria-label={`${reference} actions`} ref={box} style={{ left: x, top: y }}>
      <p className="verse-menu-head">{reference}</p>
      {quote && <p className="verse-menu-quote" title={quote}>“{quote.length > 70 ? `${quote.slice(0, 32)} …${quote.slice(-30)}` : quote}”</p>}
      {ai && item("Explain", () => { askAbout(`Explain ${about}: what it means in its context, and any words, customs or ideas a reader today might miss.`, passage); onClose(); })}
      {ai && item("Ask", () => { askAbout(`About ${about}: `, passage); onClose(); })}
      {ai && (end > verse || (quote?.length ?? 0) > 160) && item("Summarize", () => { askAbout(`Summarize ${about} in a few sentences, then list its main points.`, passage); onClose(); })}
      {quote && item("Search for these words", search)}
      {item("Study", () => { onStudy(); onClose(); }, "Enter")}
      {item("Add a note", () => { onNote(); onClose(); }, "N")}
      {item(quote ? "Copy the words with the reference" : "Copy with the reference and link", copy)}
      {item(bookmarks.includes(key) ? "Remove from saved" : "Save", () => { update((d) => ({ ...d, bookmarks: d.bookmarks.includes(key) ? d.bookmarks.filter((k) => k !== key) : [key, ...d.bookmarks] })); onClose(); })}
      <div className="verse-menu-colors" role="group" aria-label="Highlight">
        {HIGHLIGHT_COLORS.map((c) => <button type="button" role="menuitem" key={c} className={`swatch hl-${c} ${current === c ? "on" : ""}`} aria-label={`Highlight ${c}`} aria-pressed={current === c}
          onClick={() => { setHighlight(book, chapter, verse, end, current === c ? null : c); onClose(); }} />)}
      </div>
      {item("What the Fathers said", () => { location.hash = `#on-${refToHash(book, chapter, verse, end)}`; onClose(); })}
    </div>
  );
}
/** The part of a reader link after "read-": what #ask- and #on- take. */
const refToHash = (book: number, chapter: number, verse: number, end: number) => readHash({ book, chapter, verse, verseEnd: end > verse ? end : undefined }).slice(5);

/* ---------- The reader's keyboard ---------- */
export const READER_KEYS: [string, string][] = [
  ["J  K", "Next or previous verse, with its study panel"],
  ["Shift-click", "Extend the passage to that verse"],
  ["[  ]", "Previous or next chapter"],
  ["Enter", "Study the verse you're on"],
  ["N", "Add a note to the verse you're on"],
  ["O", "Show or hide the Hebrew or Greek column"],
  ["Esc", "Close the study panel"],
  ["Ctrl K  or  /", "Search or go to passage"],
  ["?", "These shortcuts"],
];
export function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Keyboard shortcuts" onClose={onClose} manageFocus>
      <p className="fine">In the reader, on a computer. Right-click a verse for its actions.</p>
      <dl className="keys-list">{READER_KEYS.map(([k, d]) => <div key={k}><dt>{k.split("  ").map((x, i) => <kbd key={i}>{x}</kbd>)}</dt><dd>{d}</dd></div>)}</dl>
    </Sheet>
  );
}

/* ---------- A list with the item beside it ---------- */
// People, writers, creeds, theological terms and the lexicon: on a computer the list stays on the left and the item
// you pick opens on the right, so you can go down the list without losing your place or your search.
export const SPLIT_LISTS: Record<string, { list: string; empty: string }> = {
  people: { list: "people", empty: "Pick someone in the list to see their family, their verses and their place in the story." },
  person: { list: "people", empty: "" },
  writers: { list: "writers", empty: "Pick a writer to read what they wrote and which passages they wrote on." },
  writer: { list: "writers", empty: "" },
  creeds: { list: "creeds", empty: "Pick a creed or confession to read it." },
  creed: { list: "creeds", empty: "" },
  glossary: { list: "glossary", empty: "Pick a term to see how it's defined and used." },
  term: { list: "glossary", empty: "" },
  lexicon: { list: "lexicon", empty: "Search above, then pick a word to see its meaning, forms and every place it's used." },
  word: { list: "lexicon", empty: "" },
};
export function SplitView({ route, list, detail }: { route: string; list: ReactNode; detail: ReactNode }) {
  const listBox = useRef<HTMLDivElement>(null), detailBox = useRef<HTMLDivElement>(null);
  const head = route.split("-")[0], isList = SPLIT_LISTS[head]?.list === head;
  useEffect(() => {
    // Mark the item that's open, and keep it in view in the list.
    const box = listBox.current; if (!box) return;
    box.querySelectorAll("a.split-on").forEach((a) => a.classList.remove("split-on"));
    if (isList) return;
    const hit = [...box.querySelectorAll<HTMLAnchorElement>(`a[href="#${CSS.escape(route)}"]`)];
    hit.forEach((a) => a.classList.add("split-on"));
    hit[0]?.scrollIntoView({ block: "nearest" });
    detailBox.current?.scrollTo({ top: 0 });
  }, [route]);
  return (
    <div className="split">
      <div className="split-list" ref={listBox}>{list}</div>
      <div className="split-detail" ref={detailBox} aria-live="polite">
        {isList ? <div className="page split-empty"><p>{SPLIT_LISTS[head].empty}</p></div> : detail}
      </div>
    </div>
  );
}

/* ---------- Details beside a chart ---------- */
// The Bible timeline, church history and the family tree open what you pick in a panel on the right, so the chart
// stays in view and keeps its place. On a phone it's the usual sheet.
export function ChartPanel({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const wide = useWide();
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    if (!wide) return;
    document.documentElement.classList.add("chart-panel-open");
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".sheet-wrap")) close.current(); };
    addEventListener("keydown", esc);
    return () => { document.documentElement.classList.remove("chart-panel-open"); removeEventListener("keydown", esc); };
  }, [wide]);
  if (!wide) return <Sheet title={title} onClose={onClose}>{children}</Sheet>;
  return (
    <aside className="chart-panel" aria-label={typeof title === "string" ? title : "Details"}>
      <div className="dock-head"><strong>{title}</strong><button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>×</button></div>
      <div className="dock-body">{children}</div>
    </aside>
  );
}
function useWide() {
  const q = "(min-width: 1100px)";
  const [on, setOn] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const f = () => setOn(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  return on;
}
