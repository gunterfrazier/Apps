import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { clearAsk, connectCloud, getData, isOwnNavigation, navigate, noteNavigation, onLeave, useData, useRoute, useUi } from "./store";
import { Loading, PassagePeek, Toast } from "./ui";
import { applyContrast, useContrast } from "./contrast";
import { Player } from "./player-ui";
import { hashForReference, parseReadParts, readHash } from "./routes";
import { refOf } from "../core/bible";
import { ReadPage } from "./pages/read";
import { BookPage, BooksPage, ExplorePage, LettersPage, LexiconPage, TopicPage, TopicsPage, WordPage } from "./pages/explore";
import { decodeTopic, GuidePage, GuidesPage, NewGuidePage, SharedGuidePage, ShortGuidePage } from "./pages/guides";
import { PathsPage, PeopleDataPage, PeoplePage, PersonPage, TreePage } from "./pages/people";
import { GlossaryPage, TermPage } from "./pages/glossary";
// Loaded when first opened (scripts/build.mjs splits them out), so the Reader doesn't wait for them.
const ChurchHistoryPage = lazy(() => import("./pages/timeline").then((m) => ({ default: m.ChurchHistoryPage })));
const DatingPage = lazy(() => import("./pages/timeline").then((m) => ({ default: m.DatingPage })));
const TimelinePage = lazy(() => import("./pages/timeline").then((m) => ({ default: m.TimelinePage })));
const FamilyPage = lazy(() => import("./pages/family").then((m) => ({ default: m.FamilyPage })));
const KidsPage = lazy(() => import("./pages/family").then((m) => ({ default: m.KidsPage })));
import { ApostolicPage, ComparePage, DcPage, JosephusPage, MorphPage, OriginalsPage, SynopsisPage, TextualPage } from "./pages/texts";
import { CreedPage, CreedsPage } from "./pages/creeds";
import { AdvancedSearchPage, NotebookPage, NotePage, SourcesPage } from "./pages/notebook";
import { CommandPalette, HistoryHub, StudyHome, rememberPlace } from "./pages/hubs";
import { PassageWritersPage, WriterExcerptPage, WriterPage, WritersPage } from "./pages/writers";
import { parseTimelineRoute } from "../core/timeline";
import { TyndaleDictionaryPage } from "./pages/tyndale-dictionary";
import { ComparePassagesPage } from "./pages/compare-passages";
import { PlacesPage, PlacePage } from "./pages/study-resources";
import { PicturePage } from "./pages/picture";
import { LibraryPage } from "./pages/library";
import { AccountPage } from "./pages/account";
import { MemorizePage, ReadingPage } from "./pages/practice";
import { ACCOUNTS_ON, initAccounts, useAccount } from "./account";
import { getGlossary } from "../core/glossary";
import { getWritingsIndex } from "../core/writings";
import { getChurchEvents, getCreedIndex } from "../core/scholar";
import { AskPage } from "./pages/ask";
import { AiWorkPage, AiWorkPill } from "./pages/ai-work";
import { SymbolsPage } from "./pages/symbols";
import { prepareOffline } from "./offline";
import { localTranslation } from "../core/bible";
import { initJobs } from "./ai-jobs";
import { initOnlineBible } from "./online-bible";
import { finishYouVersionReturn } from "./youversion";
import { DeskNav, SPLIT_LISTS, SplitView } from "./desk";
import { Dock } from "./dock";
import { ToolsPage } from "./pages/tools";
import { isReaderRoute, toggleSearchBox, useDock } from "./tools";
import { TeachScreen } from "./teach";
import { useMedia } from "./pages/scholar-ui";

class Boundary extends Component<{ children: ReactNode; route: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(prev: { route: string }) { if (prev.route !== this.props.route && this.state.failed) this.setState({ failed: false }); }
  render() {
    if (this.state.failed) return <div className="page"><p className="note warn">This screen hit a problem, or couldn't load. Your saved work is safe. <a href="#read">Go to the reader</a> or <a href="" onClick={() => location.reload()}>try again</a>.</p></div>;
    return <Suspense fallback={<div className="page"><Loading /></div>}>{this.props.children}</Suspense>;
  }
}

type MainTab = "read" | "tools" | "library";

function pageFor(route: string, askDraft: { text: string } | null, consumeAskDraft: () => void): { node: ReactNode; tab: MainTab } {
  const [head, ...rest] = route.split("-");
  const tail = rest.join("-");
  switch (head) {
    case "": case "read": return { node: <ReadPage route={tail ? parseReadParts(tail) : null} />, tab: "read" };
    case "tools": return { node: <ToolsPage />, tab: "tools" };
    case "study": return { node: <StudyHome />, tab: "tools" };
    case "explore": return { node: <ExplorePage />, tab: "tools" };
    case "family": return { node: <FamilyPage />, tab: "tools" };
    case "morph": return { node: <MorphPage key={tail} initial={tail || undefined} />, tab: "tools" };
    case "passages": return { node: <ComparePassagesPage tail={tail || undefined} />, tab: "tools" };
    case "compare": return { node: <ComparePage key={tail} tail={tail || undefined} />, tab: "tools" };
    case "synopsis": return { node: <SynopsisPage key={tail} n={tail ? Number(tail) : undefined} />, tab: "tools" };
    case "textual": return { node: <TextualPage />, tab: "tools" };
    case "dc": return { node: <DcPage key={tail} tail={tail || undefined} />, tab: "tools" };
    case "originals": return { node: <OriginalsPage />, tab: "tools" };
    case "af": return { node: <ApostolicPage key={tail} tail={tail} />, tab: "tools" };
    case "josephus": return { node: <JosephusPage key={tail} tail={tail} />, tab: "tools" };
    case "history": return { node: <HistoryHub />, tab: "tools" };
    case "church": return { node: <ChurchHistoryPage />, tab: "tools" };
    case "event": return { node: <ChurchHistoryPage eventId={tail} />, tab: "tools" };
    case "dating": return { node: <DatingPage />, tab: "tools" };
    case "creeds": return { node: <CreedsPage />, tab: "tools" };
    case "creed": return { node: <CreedPage key={tail} id={tail} />, tab: "tools" };
    case "notebook": return { node: <NotebookPage />, tab: "library" };
    case "note": return { node: <NotePage key={tail} id={tail} />, tab: "library" };
    case "sources": return { node: <SourcesPage />, tab: "library" };
    case "search": return { node: <AdvancedSearchPage key={tail} initial={tail ? decodeURIComponent(tail).replace(/-/g, " ") : undefined} />, tab: "tools" };
    case "lexicon": return { node: <LexiconPage key={tail} initial={tail ? decodeURIComponent(tail).replace(/-/g, " ") : undefined} />, tab: "tools" };
    case "word": return { node: <WordPage key={tail} id={tail} />, tab: "tools" };
    case "books": return { node: <BooksPage />, tab: "tools" };
    case "book": return { node: <BookPage slug={tail} />, tab: "tools" };
    case "topics": return { node: <TopicsPage />, tab: "tools" };
    case "topic": return { node: <TopicPage slug={tail} />, tab: "tools" };
    case "letters": return { node: <LettersPage />, tab: "tools" };
    case "guides": return { node: <GuidesPage />, tab: "library" };
    case "new": return { node: <NewGuidePage key={tail} initial={tail ? decodeTopic(tail) : undefined} />, tab: "tools" };
    case "guide": return { node: <GuidePage key={tail} id={tail} />, tab: "library" };
    case "shared": return { node: <SharedGuidePage code={tail} />, tab: "library" };
    case "s": return { node: <ShortGuidePage key={tail} code={tail} />, tab: "library" };
    case "people": return { node: tail === "data" ? <PeopleDataPage /> : <PeoplePage />, tab: "tools" };
    case "person": return { node: <PersonPage key={tail} id={tail} />, tab: "tools" };
    case "tree": return { node: <TreePage id={tail || undefined} />, tab: "tools" };
    case "paths": return { node: <PathsPage />, tab: "tools" };
    case "timeline": return { node: <TimelinePage at={parseTimelineRoute(tail)} />, tab: "tools" };
    case "writers": return { node: <WritersPage key={tail} initialSearch={tail.startsWith("q-") ? decodeURIComponent(tail.slice(2)).replace(/-/g, " ") : undefined} />, tab: "tools" };
    case "glossary": return { node: <GlossaryPage />, tab: "tools" };
    case "dictionary": return { node: <TyndaleDictionaryPage id={tail} />, tab: "tools" };
    case "term": return { node: <TermPage key={tail} id={tail} />, tab: "tools" };
    case "excerpt": return { node: <WriterExcerptPage key={tail} locator={tail} />, tab: "tools" };
    case "writer": return { node: <WriterPage key={tail} id={tail} />, tab: "tools" };
    case "on": {
      const r = tail ? parseReadParts(tail) : null;
      return r ? { node: <PassageWritersPage key={tail} reference={refOf(r.book, r.chapter, r.verse, r.verseEnd)} />, tab: "tools" } : { node: <WritersPage />, tab: "tools" };
    }
    case "ask": {
      const r = tail ? parseReadParts(tail) : null;
      return { node: <AskPage initialQuestion={askDraft} onQuestionUsed={consumeAskDraft} contextRef={r ? refOf(r.book, r.chapter, r.verse, r.verseEnd) : undefined} />, tab: "tools" };
    }
    case "ai": return { node: <AiWorkPage />, tab: "tools" };
    case "picture": return { node: <PicturePage key={tail} tail={tail} />, tab: "read" };
    case "place": return { node: <PlacePage key={tail} id={tail} />, tab: "tools" };
    case "places": {
      const selection = parseReadParts(tail);
      const r = selection ?? getData().lastRead;
      return { node: <PlacesPage key={tail} reference={refOf(r.book, r.chapter, selection?.verse, selection?.verseEnd)} />, tab: "tools" };
    }
    case "symbols": {
      const r = tail ? parseReadParts(tail) : null;
      return { node: <SymbolsPage key={tail} initial={r ? refOf(r.book, r.chapter, r.verse, r.verseEnd) : undefined} />, tab: "tools" };
    }
    case "library": return { node: <LibraryPage key={tail} initialTab={tail} />, tab: "library" };
    case "memorize": return { node: <MemorizePage />, tab: "library" };
    case "reading": return { node: <ReadingPage />, tab: "library" };
    case "account": return { node: <AccountPage />, tab: "library" };
    default: return { node: <ReadPage route={null} />, tab: "read" };
  }
}

const TABS: { id: MainTab; hash: string; label: string; icon: ReactNode }[] = [
  { id: "read", hash: "read", label: "Read", icon: <path d="M3 5.5C5.5 4 8.5 4 12 6c3.5-2 6.5-2 9-.5V19c-2.5-1.5-5.5-1.5-9 .5-3.5-2-6.5-2-9-.5V5.5ZM12 6v13.5" /> },
  { id: "tools", hash: "tools", label: "Tools", icon: <><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></> },
  { id: "library", hash: "library", label: "Library", icon: <path d="M4 4h4v16H4zM9 4h4v16H9zM15 5l3-1 4 15-4 1z" /> },
];

const ROOTS = new Set(["", "read", "tools", "study", "explore", "library"]);
// Settings and the account page open from the header's buttons. Tapping the lit button again, or Close, takes the
// reader back to where they were, as closing a menu would.
const PANELS = new Set(["library-settings", "account"]);
let panelFrom: string | null = null;
/** Set while closing steps back, so the page underneath comes back where it was, as with the Back button. */
let closingBack = false;
function closePanel() {
  if (panelFrom !== null) { closingBack = true; history.back(); }
  else navigate("read");
}
/** The header button for a page that opens like a menu: a second tap closes it. */
const toggleOnSecondTap = (on: boolean) => (e: React.MouseEvent) => { if (on) { e.preventDefault(); closePanel(); } };
/** On a computer, the list a detail page sits beside (desk.tsx). */
function splitList(route: string): ReactNode | null {
  const [head, ...rest] = route.split("-"), tail = rest.join("-");
  const list = SPLIT_LISTS[head]?.list;
  if (!list || (head === "people" && tail)) return null;
  if (list === "people") return <PeoplePage />;
  if (list === "writers") return <WritersPage initialSearch={head === "writers" && tail.startsWith("q-") ? decodeURIComponent(tail.slice(2)).replace(/-/g, " ") : undefined} />;
  if (list === "creeds") return <CreedsPage />;
  if (list === "glossary") return <GlossaryPage />;
  return <LexiconPage key={head === "lexicon" ? tail : ""} initial={head === "lexicon" && tail ? decodeURIComponent(tail).replace(/-/g, " ") : undefined} />;
}
/** Routes that show the same page stay mounted, so opening a church event keeps the chart as it was. */
const pageKey = (route: string) => { const head = route.split("-")[0]; return head === "event" ? "church" : head; };
const LABELS: Record<string, string> = { memorize: "Memory verses", reading: "Reading progress", church: "Church history", timeline: "Bible timeline", creeds: "Creeds", writers: "Writers", glossary: "Theological terms", notebook: "Notebook", places: "Bible places", dictionary: "Tyndale Bible Dictionary", compare: "Compare texts", passages: "Compare passages", synopsis: "Gospel synopsis", dc: "Deuterocanon", morph: "Search by grammar", textual: "Textual notes", originals: "Primary texts", people: "People" };
const labelFor = (route: string) => {
  const [head, ...rest] = route.split("-");
  if (LABELS[route]) return LABELS[route];
  const tail = rest.join(" ").replace(/\b\w/g, (c) => c.toUpperCase());
  const prefix: Record<string, string> = { symbols: "Symbols: ", read: "", term: "Term: ", writer: "", creed: "", event: "", person: "", on: "On ", note: "Note", compare: "Compare ", topic: "Topic: " };
  return head in prefix ? `${prefix[head]}${head === "note" ? "" : tail}` : "";
};

function App() {
  const route = useRoute();
  const [palette, setPalette] = useState(false);
  const [askDraft, setAskDraft] = useState<{ text: string } | null>(null);
  // Going back returns to where you were on the page. Going somewhere new starts at the top.
  const places = useRef(new Map<string, number>());
  const lastRoute = useRef(route);
  const wasPop = useRef(false);
  useEffect(() => {
    // Where you were is saved just before leaving, while the page is still there. Saved any later, the next
    // page has already replaced it and the browser has cut the position short.
    const save = () => { if (location.hash.slice(1) === lastRoute.current) places.current.set(lastRoute.current, window.scrollY); };
    const stopLeave = onLeave(save);
    // A link tap or navigate() also fires popstate, so only a move the app didn't make counts as Back or Forward.
    const onPop = () => {
      const own = isOwnNavigation() && !closingBack;
      closingBack = false;
      wasPop.current = !own;
      if (!own && !PANELS.has(lastRoute.current)) places.current.set(lastRoute.current, window.scrollY);
    };
    const onClick = (e: MouseEvent) => { if ((e.target as Element | null)?.closest?.('a[href^="#"]')) { noteNavigation(); wasPop.current = false; } };
    window.addEventListener("popstate", onPop);
    document.addEventListener("click", onClick, true);
    const onKey = (e: KeyboardEvent) => {
      if (location.hash.startsWith("#kids-")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); }
      else if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); setPalette(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => { stopLeave(); window.removeEventListener("popstate", onPop); document.removeEventListener("click", onClick, true); window.removeEventListener("keydown", onKey); };
  }, []);
  useEffect(() => {
    if (route === lastRoute.current) return;
    const was = lastRoute.current;
    if (PANELS.has(route) && !PANELS.has(was)) panelFrom = was;
    else if (!PANELS.has(route)) panelFrom = null;
    lastRoute.current = route;
    if (wasPop.current) {
      wasPop.current = false;
      const y = places.current.get(route) ?? 0;
      // A page that loads its data or measures itself first is short at the start, so keep trying for a moment,
      // and stop as soon as you scroll or touch the screen yourself.
      let stop = false;
      const halt = () => { stop = true; };
      for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"]) window.addEventListener(ev, halt, { once: true, passive: true });
      const restore = (tries: number) => {
        if (stop) return;
        window.scrollTo(0, y);
        if (Math.abs(window.scrollY - y) > 2 && tries < 150) requestAnimationFrame(() => restore(tries + 1));
      };
      requestAnimationFrame(() => requestAnimationFrame(() => restore(0)));
    } else if (!route.startsWith("event-") && !/^read-.*-\d+-\d+/.test(route) && pageKey(route) !== pageKey(was)) {
      window.scrollTo(0, 0);
    }
    const label = labelFor(route);
    if (label.trim()) rememberPlace(route, label);
  }, [route]);
  const { prefs } = useData();
  // A question from the search box, or from the verse menu (store.askAbout).
  const { ask: askFromMenu } = useUi();
  const contrast = useContrast();
  const dockState = useDock();
  // From 1,100 px wide: the sidebar instead of the tabs (desk.tsx).
  const wide = useMedia("(min-width: 1100px)");
  // Tablets and up: the dock sits beside the Reader instead of under it.
  const narrowSide = useMedia("(min-width: 820px)");
  useEffect(() => prepareOffline(localTranslation(prefs.translation)), [prefs.translation]);
  useEffect(() => {
    const el = document.documentElement;
    if (prefs.theme === "system") el.removeAttribute("data-theme");
    else el.setAttribute("data-theme", prefs.theme);
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const deviceScheme = window.matchMedia("(prefers-color-scheme: dark)");
    // The palette for this theme at this device's contrast (contrast.ts), and the browser bar to match the page.
    const updateThemeColor = () => {
      const theme = prefs.theme === "sepia" ? "sepia" : prefs.theme === "dark" || (prefs.theme === "system" && deviceScheme.matches) ? "dark" : "light";
      applyContrast(theme, contrast);
      if (themeColor) themeColor.content = getComputedStyle(el).getPropertyValue("--bg").trim() || (theme === "dark" ? "#171c23" : theme === "sepia" ? "#f4ead7" : "#faf8f4");
    };
    updateThemeColor();
    if (prefs.theme !== "system") return;
    deviceScheme.addEventListener("change", updateThemeColor);
    return () => deviceScheme.removeEventListener("change", updateThemeColor);
  }, [prefs.theme, contrast]);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = header.current;
    if (!el) return;
    const measure = () => el.parentElement?.style.setProperty("--header-height", `${el.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [route.startsWith("kids-")]);
  // The Kids pages have no tabs along the bottom, so the mini player sits lower there.
  useEffect(() => { document.documentElement.classList.toggle("no-tabbar", route.startsWith("kids-")); }, [route.startsWith("kids-")]);
  if (route.startsWith("teach-")) return <Boundary route={route}><TeachScreen route={route.slice(6)} /></Boundary>;
  if (route.startsWith("kids-")) return <><Boundary route={route}><KidsPage route={route.slice(5)} /></Boundary><Player /></>;
  const { node, tab } = pageFor(route, askDraft ?? askFromMenu, () => { setAskDraft(null); clearAsk(); });
  const split = wide ? splitList(route) : null;
  // In the Reader, Tools opens the search box over the text; on any other page it opens the tool box.
  const searchHere = isReaderRoute(route);
  const toolsLit = tab === "tools" || (searchHere && dockState.mode !== "closed" && !(dockState.mode === "open" && dockState.active === null));
  return (
    <div className={`app${wide ? " desk" : ""}`}>
      <header ref={header} className="top">
        <div className="top-left">
          {!ROOTS.has(route.split("-")[0]) && <button type="button" className="back-btn" aria-label="Back" onClick={() => history.back()}>‹</button>}
          <a href="#read" className="brand" aria-label="Veritas Logos">
            <svg className="brand-mark" viewBox="0 0 48 52" aria-hidden="true">
              <path className="leaf-blue" d="M2 51 14 12 38 1 31 24Z" />
              <path className="leaf-silver" d="M4 51 30 31 47 27 42 42Z" />
            </svg>
            <span className="brand-name" aria-hidden="true"><strong>Veritas</strong><span>Logos</span></span>
          </a>
        </div>
        <div className="top-right">
          <button type="button" className="find-btn" aria-label="Search or go to passage" aria-expanded={palette} onClick={() => setPalette((p) => !p)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            <span className="find-label">Search or go to passage</span><kbd className="find-kbd">Ctrl K</kbd>
          </button>
          <a href="#library-settings" onClick={toggleOnSecondTap(route === "library-settings")} aria-expanded={route === "library-settings"} className={`acct-btn settings-btn${route === "library-settings" ? " on" : ""}`} aria-label={route === "library-settings" ? "Close settings" : "Settings and downloads"} title={route === "library-settings" ? "Close settings" : "Settings and downloads"}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
          </a>
          {ACCOUNTS_ON && <AccountButton on={route === "account"} />}
        </div>
      </header>
      <main key={split ? `split-${SPLIT_LISTS[route.split("-")[0]].list}` : pageKey(route)} className={`route-fade${split ? " split-main" : ""}`}>
        {PANELS.has(route) && (
          <div className="panel-close"><button type="button" className="btn small" onClick={closePanel} aria-label={route === "account" ? "Close your account" : "Close settings"}>
            <span aria-hidden="true">×</span> Close</button></div>
        )}
        <Boundary route={route}>{split ? <SplitView route={route} list={split} detail={node} /> : node}</Boundary>
      </main>
      {wide && <DeskNav route={route} tab={tab} />}
      <nav className="tabbar" aria-label="Main" hidden={wide}>
        {TABS.map((t) => {
          const on = t.id === "tools" ? toolsLit : t.id === "read" ? tab === "read" && !toolsLit : tab === t.id;
          return (
          <a key={t.id} href={`#${t.hash}`} className={on ? "on" : ""} aria-current={on ? "page" : undefined}
            aria-label={t.id === "tools" && searchHere ? (toolsLit ? "Close search" : "Tools: search or open a tool") : undefined}
            onClick={t.id === "tools" && searchHere ? (e) => { e.preventDefault(); toggleSearchBox(); } : undefined}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{t.icon}</svg>
            <span>{t.label}</span>
          </a>
          );
        })}
      </nav>
      {palette && <CommandPalette onClose={() => setPalette(false)} onAsk={(text) => { setAskDraft({ text }); navigate("ask"); }} />}
      <Dock route={route} wide={wide || narrowSide} render={(r) => <Boundary route={r}>{pageFor(r, null, () => {}).node}</Boundary>} />
      <PassagePeek />
      <Player />
      <AiWorkPill route={route} />
      <Toast />
    </div>
  );
}

/** The header's way into the account: a person outline before signing in, the reader's initial after. */
function AccountButton({ on }: { on: boolean }) {
  const { status, user } = useAccount();
  const initial = status === "signed-in" ? (user?.email || "?").trim().charAt(0).toUpperCase() : "";
  return (
    <a href="#account" onClick={toggleOnSecondTap(on)} aria-expanded={on} className={`acct-btn${on ? " on" : ""}${initial ? " signed-in" : ""}`} aria-label={on ? "Close your account" : initial ? `Your account, ${user?.email}` : "Sign in"} title={on ? "Close" : initial ? user?.email : "Sign in"}>
      {initial || <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6" /><path d="M5 20c.9-3.6 3.6-5.6 7-5.6s6.1 2 7 5.6" /></svg>}
    </a>
  );
}

initJobs();
createRoot(document.getElementById("root")!).render(<App />);
connectCloud();
initAccounts();
initOnlineBible();
finishYouVersionReturn();

// Small lookups used everywhere load quietly once the app is idle, so later screens open at once.
const idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1200));
idle(() => { getGlossary().catch(() => {}); getWritingsIndex().catch(() => {}); getChurchEvents().catch(() => {}); getCreedIndex().catch(() => {}); });

export { navigate, hashForReference, readHash };
