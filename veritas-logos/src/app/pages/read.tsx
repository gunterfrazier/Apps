import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useChapterRead, useMemorizing, toggleChapterRead, toggleMemory } from "./practice";
import { pushHighlights, syncChapter } from "../youversion";
import { chapterCount, getChapter, getPassage, getVerseIn, isOnline, onlineNotice, OnlineTextError, GROUP_NAMES, OFFERED, refOf, translationInfo, verseCount, DEFAULT_TRANSLATION, type TranslationId } from "../../core/bible";
import { decodeMorph, getVerseWords, normalizeStrongs, type WordTuple } from "../../core/lexicon";
import { getSectionHeadings, readingWords, wordDifferences } from "../../core/reader-text";
import { newId } from "../../core/guide";
import { peopleInPassage } from "../../core/people";
import { BOOKS, bookName, parseReference } from "../../core/references";
import { BUILT_IN, builtInSaved, canReadAloud, mb, NO_SPEECH, usesBuiltIn } from "../speech";
import { openPlayer, playChapter, resumeVerse, usePlayer } from "../player";
import { hashForReference, readHash, rememberReadingSpot, type ReadRoute } from "../routes";
import { askAbout, getData, HIGHLIGHT_COLORS, navigate, saveNow, setPref, toast, update, useData, type HighlightColor } from "../store";
import { copyText } from "../files";
import { useAiOn } from "../ai-client";
import { requestReader, setDeepDiveKept, useDeepDive, useReaderRequest } from "../tools";
import { ContrastSlider, ErrorNote, Loading, Sheet, Tag, ThemeSelect, TranslationSelect, RefLink, useAsync, Empty } from "../ui";
import { NotebookPicker } from "./notebook-collection";
import { ReaderLexicon, ReaderWords, type WordSelection } from "./reader-words";
import { namesInChapter, namesInVerse, type NameRef } from "../../core/names";
import { NameOverview } from "./name-overview";
import { InsightsPanel } from "./insights";
import { SaveToGuide } from "../guide-pick";
import { RELATED_GROUPS, relatedPassages, type RelatedItem } from "../../core/related";
import { HistoryOfInterpretation, passageWritersHash } from "./writers";
import { EditionsPanel, Interlinear, VerseColumns } from "./texts";
import { Backlinks, ScholarshipLinks, useMedia } from "./scholar-ui";
import { creedsCiting } from "../../core/scholar";
import { openTeach, teachBlank, teachHashFor, teachVerse, useTeachState } from "../teach";
import { canShare, DockHandle, OriginalCell, passageForSharing, setHighlight, sharePassage, ShortcutsSheet, useChapterWords, VerseMenu, type VerseMenuAt } from "../desk";

const vKey = (b: number, c: number, v: number) => `${b}:${c}:${v}`;
const passageKey = (book: number, chapter: number, verse: number, end = verse) =>
  `${vKey(book, chapter, verse)}${end > verse ? `-${end}` : ""}`;

function toggleBookmark(key: string) {
  update((d) => ({
    ...d,
    bookmarks: d.bookmarks.includes(key) ? d.bookmarks.filter((saved) => saved !== key) : [key, ...d.bookmarks],
  }));
}

// ---------- Book, chapter and verse picker ----------
// Book, then chapter, then either the whole chapter or one verse in it. Typing a reference ("John 3:16", "Ps 23")
// in the filter goes straight there.
function Picker({ book, chapter, verse, onPick, onClose }: { book: number; chapter: number; verse?: number; onPick: (b: number, c: number, v?: number) => void; onClose: () => void }) {
  const [b, setB] = useState<number | null>(null);
  const [c, setC] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  const { data: count } = useAsync(() => (b ? chapterCount(b) : Promise.resolve(0)), [b]);
  const { data: verses } = useAsync(() => (b && c ? verseCount(b, c) : Promise.resolve(0)), [b, c]);
  const list = BOOKS.filter((x) => x.name.toLowerCase().includes(filter.toLowerCase()));
  // Only once a chapter number follows the book's name, so "1 John" still just filters the books.
  const typed = /[a-z]\.?\s*\d/i.test(filter) ? parseReference(filter)?.[0] : undefined;
  const title = b && c ? `${bookName(b)} ${c}` : b ? bookName(b) : "Choose a book";
  return (
    <Sheet title={title} onClose={onClose}>
      {b && c ? (
        <>
          <button type="button" className="link-btn" onClick={() => setC(null)}>Chapters of {bookName(b)}</button>
          <button type="button" className="btn primary whole-chapter" onClick={() => onPick(b, c)}>Read all of {bookName(b)} {c}</button>
          <h4>Or go to a verse</h4>
          <div className="num-grid verse-grid">
            {Array.from({ length: verses ?? 0 }, (_, i) => i + 1).map((v) => (
              <button type="button" key={v} className={b === book && c === chapter && v === verse ? "on" : ""} aria-label={`Verse ${v}`} onClick={() => onPick(b, c, v)}>{v}</button>
            ))}
          </div>
        </>
      ) : b ? (
        <>
          <button type="button" className="link-btn" onClick={() => setB(null)}>All books</button>
          <div className="num-grid">
            {Array.from({ length: count ?? 0 }, (_, i) => i + 1).map((n) => (
              <button type="button" key={n} className={b === book && n === chapter ? "on" : ""} aria-label={`Chapter ${n}`} onClick={() => setC(n)}>{n}</button>
            ))}
          </div>
        </>
      ) : (
        <>
          <input id="book-filter" className="input" placeholder="Filter books, or type John 3:16" aria-label="Filter books, or type a reference" value={filter} onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && typed) onPick(typed.book, typed.chapter, typed.verseStart || undefined); }} />
          {typed && (
            <button type="button" className="btn primary whole-chapter" onClick={() => onPick(typed.book, typed.chapter, typed.verseStart || undefined)}>
              Go to {bookName(typed.book)} {typed.chapter}{typed.verseStart ? `:${typed.verseStart}` : ""}
            </button>
          )}
          <h4>Old Testament</h4>
          <div className="book-grid">{list.filter((x) => x.number <= 39).map((x) => <button type="button" key={x.number} className={x.number === book ? "on" : ""} onClick={() => setB(x.number)}>{x.name}</button>)}</div>
          <h4>New Testament</h4>
          <div className="book-grid">{list.filter((x) => x.number >= 40).map((x) => <button type="button" key={x.number} className={x.number === book ? "on" : ""} onClick={() => setB(x.number)}>{x.name}</button>)}</div>
        </>
      )}
    </Sheet>
  );
}

function ReaderTranslationPicker({ value, onChange }: { value: TranslationId; onChange: (value: TranslationId) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const matches = OFFERED.filter((t) => `${t.id} ${t.name} ${GROUP_NAMES[t.group]} ${t.style}`.toLowerCase().includes(query.trim().toLowerCase()));
  const choose = (id: TranslationId) => {
    setOpen(false);
    trigger.current?.focus();
    if (id !== value) onChange(id);
  };

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const dismiss = (e: PointerEvent) => {
      if (!picker.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return (
    <div className="reader-translation" ref={picker}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }}>
      <button type="button" className="reader-control" ref={trigger} aria-label={`Bible translation, ${value}`}
        aria-expanded={open} aria-controls={open ? "reader-translation-options" : undefined}
        onClick={() => { setQuery(""); setOpen(!open); }}>
        {value} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div id="reader-translation-options" className="translation-popover" role="group" aria-label="Choose a Bible translation">
          <input className="input" ref={search} type="search" placeholder="Search translations" aria-label="Search translations"
            value={query} onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && matches.length === 1) choose(matches[0].id); }} />
          <div className="translation-results">
            {matches.map((t) => (
              <button type="button" key={t.id} aria-pressed={t.id === value} onClick={() => choose(t.id)}>
                <strong>{t.id}</strong><span>{t.name}</span><Tag>{GROUP_NAMES[t.group]}</Tag>
              </button>
            ))}
            {!matches.length && <p className="fine" role="status">No translations match your search.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Runs once the picker has closed. Closing it steps back past the history entry it added, and the browser then puts
 * the page back where it was, so anything that scrolls has to wait for that.
 */
function afterSheetCloses(fn: () => void) {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    window.removeEventListener("popstate", run);
    requestAnimationFrame(() => requestAnimationFrame(fn));
  };
  window.addEventListener("popstate", run);
  setTimeout(run, 400);
}

/**
 * Scrolls so a verse sits at the top of the screen, just under the reader's toolbar. Near the end of a short chapter
 * the page isn't tall enough for that, so room is added below the text first.
 */
function bringToTop(v: number) {
  const el = document.getElementById(`v${v}`);
  if (!el) return false;
  const reader = el.closest<HTMLElement>(".reader");
  const bar = reader?.querySelector<HTMLElement>(".toolbar");
  const under = bar ? (parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight : 0;
  const y = Math.max(0, el.getBoundingClientRect().top + window.scrollY - under - 6);
  for (let i = 0; reader && i < 3; i++) {
    const room = document.documentElement.scrollHeight - window.innerHeight;
    if (y <= room) break;
    reader.style.minHeight = `${reader.offsetHeight + Math.ceil(y - room)}px`;
  }
  window.scrollTo({ top: y });
  return true;
}

// ---------- Word list for one verse ----------
export function WordRow({ w }: { w: WordTuple }) {
  const hebrew = w[3].startsWith("H");
  return (
    <a className="word-row" href={`#word-${(normalizeStrongs(w[3]) ?? "").toLowerCase()}`}>
      <span className={hebrew ? "orig hebrew" : "orig greek"} lang={hebrew ? "he" : "grc"} dir={hebrew ? "rtl" : "ltr"}>{w[0]}</span>
      <span className="word-mid">
        <span className="gloss">{w[2].startsWith("<") ? <em>{w[2].replace(/[<>]/g, "")}</em> : w[2]}</span>
        <span className="fine">{w[1]} · {decodeMorph(w[4])}</span>
      </span>
      <span className="strong">{w[3].replace(/[A-Za-z]$/, "")}</span>
    </a>
  );
}

function WordsTab({ book, chapter, verse, verseEnd }: { book: number; chapter: number; verse: number; verseEnd: number }) {
  const [mode, setMode] = useState<"inter" | "list">("inter");
  const { data, loading, error } = useAsync(async () => {
    if (mode === "inter") return [];
    const out: { v: number; words: WordTuple[] }[] = [];
    for (let v = verse; v <= verseEnd; v++) out.push({ v, words: await getVerseWords(book, chapter, v) });
    return out;
  }, [book, chapter, verse, verseEnd, mode]);
  const verses = Array.from({ length: verseEnd - verse + 1 }, (_, i) => verse + i).slice(0, 40);
  return (
    <div>
      <div className="segmented" role="group" aria-label="Layout">
        <button type="button" className={mode === "inter" ? "on" : ""} onClick={() => setMode("inter")}>Word by word</button>
        <button type="button" className={mode === "list" ? "on" : ""} onClick={() => setMode("list")}>List</button>
      </div>
      {mode === "inter" && verses.map((v) => <div key={v}>{verseEnd > verse && <h4>Verse {v}</h4>}<Interlinear book={book} chapter={chapter} verse={v} /></div>)}
      {mode === "list" && (loading ? <Loading label="Loading Hebrew and Greek" /> : error ? <ErrorNote error={error} /> : (data ?? []).map(({ v, words }) => (
        <div key={v}>
          {verseEnd > verse && <h4>Verse {v}</h4>}
          {words.length ? words.map((w, i) => <WordRow key={i} w={w} />) : <Empty>No original-language words for this verse.</Empty>}
        </div>
      )))}
      <p className="fine"><a href="#morph">Search by grammar</a>. {book >= 40 && "The Greek follows the Nestle-Aland text, so wording can differ from the KJV's."}</p>
    </div>
  );
}

function TextTab({ book, chapter, verse }: { book: number; chapter: number; verse: number }) {
  const hash = readHash({ book, chapter, verse }).slice(5);
  return (
    <div>
      <VerseColumns book={book} chapter={chapter} verse={verse} compact />
      <p><a className="btn small" href={`#compare-${hash}`}>Open full comparison</a> <a className="btn small" href="#textual">Textual notes</a></p>
      <h4>Printed editions</h4>
      <EditionsPanel book={book} chapter={chapter} verse={verse} />
    </div>
  );
}

function CreedsCiting({ book, chapter, verse }: { book: number; chapter: number; verse: number }) {
  const { data } = useAsync(() => creedsCiting(book, chapter, verse), [book, chapter, verse]);
  if (!data?.length) return null;
  return <><h4>Cited in creeds and confessions</h4><div className="chips">{data.map((d) => <a key={d.id} className="chip" href={`#creed-${d.id}`}>{d.name}</a>)}</div></>;
}

// ---------- Related passages ----------
// Everything the app knows links to the passage, each with the relationship it was recorded under: quotations and
// parallel wording, OpenBible.info cross-references, and possible allusions. Each can be read here without leaving the
// verse, and added to a guide.
function RelatedPreview({ refText, translation }: { refText: string; translation: TranslationId }) {
  const { data, loading } = useAsync(() => getPassage(translation, refText), [refText, translation]);
  if (loading) return <Loading label={`Loading ${refText}`} />;
  if (!data) return <p className="note warn">{refText} isn't a reference this app can find.</p>;
  return (
    <div className="related-preview">
      <div className="scripture small">
        {data.parts.map((p, i) => <p key={i}>{data.parts.length > 1 && <strong>{p.label} </strong>}{p.verses.map((v) => <span key={v.verse}><sup>{v.verse}</sup>{v.text || "(not in this translation)"} </span>)}</p>)}
      </div>
      <p className="fine">{translationInfo(data.translation).name}</p>
    </div>
  );
}

function RelatedRow({ item, translation, from }: { item: RelatedItem; translation: TranslationId; from: string }) {
  const [open, setOpen] = useState(false);
  const id = `rel-${item.ref.replace(/[^a-z0-9]+/gi, "-")}`;
  const hash = hashForReference(item.ref);
  return (
    <li className={`related-row${open ? " open" : ""}`}>
      <div className="related-line">
        <button type="button" className="related-ref" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <span className="related-chev" aria-hidden="true">{open ? "▾" : "▸"}</span>{item.ref}
        </button>
        {item.shared && <span className="shared">“{item.shared}”</span>}
      </div>
      {open && (
        <div id={id} className="related-body">
          <RelatedPreview refText={item.ref} translation={translation} />
          <div className="action-row">
            <AddToGuide reference={item.ref} small label={`Add ${item.ref} to guide`} guideTitle={from} note={`${item.label === "Possible link" ? "Possible link to" : item.label === "Cross-reference" ? "Cross-reference from" : `${item.label} (with)`} ${from}`} />
            {hash && <a className="btn small" href={`#${hash}`}>Open in Reader</a>}
          </div>
        </div>
      )}
    </li>
  );
}

function RelatedTab({ book, chapter, verse, end, translation }: { book: number; chapter: number; verse: number; end: number; translation: TranslationId }) {
  const from = refOf(book, chapter, verse, end > verse ? end : undefined);
  const { data, loading, error } = useAsync(async () => ({
    items: await relatedPassages(book, chapter, verse, end),
    people: await peopleInPassage(from),
  }), [book, chapter, verse, end]);
  if (loading) return <Loading label="Finding related passages" />;
  if (error || !data) return <ErrorNote error={error} />;
  return (
    <div className="related">
      <p className="fine">Tap a passage to read it here. Your place in {from} stays put.</p>
      {RELATED_GROUPS.map((g) => {
        const items = data.items.filter((x) => x.label === g.label);
        if (!items.length) return null;
        return (
          <section key={g.label}>
            <h4>{g.title}</h4>
            {g.note && <p className="fine">{g.note}</p>}
            <ul className="related-list">{items.map((x) => <RelatedRow key={x.ref} item={x} translation={translation} from={from} />)}</ul>
          </section>
        );
      })}
      {!data.items.length && <Empty>No related passages are recorded for {from}.</Empty>}
      <CreedsCiting book={book} chapter={chapter} verse={verse} />
      {data.people.length > 0 && (
        <>
          <h4>People named here</h4>
          <ul className="link-list">{data.people.map((p) => <li key={p.id}><a href={`#person-${p.id}`}>{p.name}</a><span className="shared">{p.title}</span></li>)}</ul>
        </>
      )}
      <p className="fine">Quotations and parallels are found by matching the wording of OpenBible.info cross-references across translations. A loose paraphrase can be missed.</p>
    </div>
  );
}

function NotesTab({ noteKey, reference }: { noteKey: string; reference: string }) {
  return <><NoteEditor noteKey={noteKey} reference={reference} /><Backlinks passage={reference} /><ScholarshipLinks query={reference} /></>;
}
function NoteEditor({ noteKey, reference }: { noteKey: string; reference: string }) {
  const { notes } = useData();
  const [text, setText] = useState(notes[noteKey]?.text ?? "");
  useEffect(() => { setText(getData().notes[noteKey]?.text ?? ""); }, [noteKey]);
  const save = (value: string) => {
    setText(value);
    update((d) => {
      const next = { ...d.notes };
      if (value.trim()) next[noteKey] = { ...next[noteKey], key: noteKey, ref: reference, text: value, updatedAt: new Date().toISOString() };
      else delete next[noteKey];
      return { ...d, notes: next };
    });
  };
  return (
    <div>
      <label htmlFor="verse-note" className="label">Your note on {reference}</label>
      <textarea id="verse-note" className="input" rows={7} value={text} onChange={(e) => save(e.target.value)} placeholder="Write what you notice. Notes save as you type." />
      <p className="fine">This also appears in your <a href="#notebook">notebook</a>.</p>
    </div>
  );
}

// ---------- The sheet for a verse or passage ----------
const STUDY_TABS = [["context", "Context"], ["words", "Words"], ["related", "Related"]] as const;
type StudyTab = (typeof STUDY_TABS)[number][0];

function VerseCompare({ compact = false }: { compact?: boolean }) {
  const { prefs } = useData();
  const [comparing, setComparing] = useState(false);
  const compareButton = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button type="button" className={compact ? "btn small" : "btn"} ref={compareButton} aria-expanded={comparing}
        aria-controls={comparing ? "verse-comparison" : undefined} onClick={() => setComparing(!comparing)}>Compare</button>
      {comparing && (
        <div id="verse-comparison" className="verse-comparison">
          <label className="label" htmlFor="verse-compare-select">Compare with</label>
          <TranslationSelect id="verse-compare-select" label="Compare with" value={prefs.compare} allowNone onChange={(value) => {
            setPref("compare", value);
            setComparing(false);
            compareButton.current?.focus();
          }} />
        </div>
      )}
    </>
  );
}

/** Adds a verse, a passage or a chapter to a study guide: one you already have, or a new one (guide-pick.tsx). */
function AddToGuide({ reference, small, note, guideTitle, label }: { reference: string; small?: boolean; note?: string; guideTitle?: string; label?: string }) {
  return <SaveToGuide what={reference} guideTitle={guideTitle ?? reference} small={small} label={label}
    sections={() => [{ id: newId(), kind: "passage", heading: reference, origin: "assembled", ref: reference, ...(note ? { body: note } : {}) }]} />;
}

/** Opens the picture maker for a verse, a passage or a chapter, in the translation you're reading. */
function PictureButton({ book, chapter, verse, end, whole, small }: { book: number; chapter: number; verse: number; end: number; whole?: boolean; small?: boolean }) {
  const { prefs } = useData();
  const hash = readHash({ book, chapter, ...(whole ? {} : { verse, verseEnd: end }), translation: prefs.translation }).slice(5);
  return <a className={small ? "btn small" : "btn"} href={`#picture-${hash}`}>Picture</a>;
}

/** Copy, and on a phone the share sheet, for a verse, a passage or a chapter. */
function ShareButtons({ book, chapter, verse, end, whole, small }: { book: number; chapter: number; verse: number; end: number; whole?: boolean; small?: boolean }) {
  const { prefs } = useData();
  const cls = small ? "btn small" : "btn";
  return (
    <>
      {canShare() && <button type="button" className={cls} onClick={() => void sharePassage("share", prefs.translation, book, chapter, verse, end, whole)}>Share</button>}
      <button type="button" className={cls} onClick={() => void sharePassage("copy", prefs.translation, book, chapter, verse, end, whole)}>Copy</button>
    </>
  );
}

// The menu for what you've picked: one verse, a passage (tap another verse, or choose where it ends) or the whole
// chapter (Study this chapter). Each choice opens its own page or does its job right here.
/** Who and where is in the picked verses, from the people and places indexes, including those the words don't name. */
function VerseNamesRow({ book, chapter, verse, end, onName }: { book: number; chapter: number; verse: number; end: number; onName: (n: NameRef) => void }) {
  const { data } = useAsync(async () => {
    const seen = new Map<string, NameRef>();
    for (let v = verse; v <= Math.min(end, verse + 30); v++) {
      const n = await namesInVerse(book, chapter, v);
      for (const f of n.people) seen.set(`person-${f.id}`, { kind: "person", id: f.id, name: f.name });
      for (const p of n.places) seen.set(`place-${p.id}`, { kind: "place", id: p.id, name: p.name });
    }
    return [...seen.values()];
  }, [book, chapter, verse, end]);
  if (!data?.length) return null;
  const people = data.filter((n) => n.kind === "person"), places = data.filter((n) => n.kind === "place");
  return (
    <div className="verse-names">
      {people.length > 0 && <div><span className="fine">Who's here</span> {people.slice(0, 12).map((n) => <button type="button" key={n.id} className="chip name-chip" onClick={() => onName(n)}>{n.name}</button>)}</div>}
      {places.length > 0 && <div><span className="fine">Where</span> {places.slice(0, 12).map((n) => <button type="button" key={n.id} className="chip name-chip place" onClick={() => onName(n)}>{n.name}</button>)}</div>}
    </div>
  );
}

/** The verse menu's study helpers: Explain, Ask and Summarize open Ask with the question written; Search looks for the
 * selected words. With words selected inside the verses, they act on those words. */
export function SelectionTools({ book, chapter, verse, end, quote, translation, small }: { book: number; chapter: number; verse: number; end: number; quote?: string | null; translation: TranslationId; small?: boolean }) {
  const reference = refOf(book, chapter, verse, end > verse ? end : undefined);
  const passage = readHash({ book, chapter, verse, verseEnd: end > verse ? end : undefined }).slice(5);
  const about = quote ? `“${quote}” (${reference}, ${translation})` : `${reference} (${translation})`;
  const cls = small ? "btn small" : "btn";
  const ai = useAiOn();
  const copy = async () => {
    if (!quote) { await sharePassage("copy", translation, book, chapter, verse, end); return; }
    const p = await passageForSharing(translation, book, chapter, verse, end);
    await copyText(`“${quote}”\n\n(${p.reference}, ${p.translation}, ${p.url})`, "Copied with the reference");
  };
  const search = () => {
    try { sessionStorage.setItem("vl.search", JSON.stringify({ q: quote, mode: "phrase", scope: "all", translation: "" })); } catch { /* storage off */ }
    navigate("explore");
  };
  return (
    <>
      <button type="button" className={cls} onClick={() => void copy()}>Copy</button>
      {ai && <button type="button" className={`${cls} ai-btn`} onClick={() => askAbout(`Explain ${about}: what it means in its context, and any words, customs or ideas a reader today might miss.`, passage)}>Explain</button>}
      {ai && <button type="button" className={`${cls} ai-btn`} onClick={() => askAbout(`About ${about}: `, passage)}>Ask</button>}
      {ai && (end > verse || (quote?.length ?? 0) > 160) && <button type="button" className={`${cls} ai-btn`} onClick={() => askAbout(`Summarize ${about} in a few sentences, then list its main points.`, passage)}>Summarize</button>}
      {quote && <button type="button" className={cls} onClick={search}>Search</button>}
    </>
  );
}

/** “Since, then, you …rthly nature: sexu”: the start and end of a long selection, as the Logos app shows it. */
const shortQuote = (q: string) => (q.length <= 60 ? q : `${q.slice(0, 22).trimEnd()} …${q.slice(-22).trimStart()}`);

function VerseActions({ book, chapter, verse, end, total, quote, translation, onEndChange, onStudy, onWords, onRelated, onNote, onClose, onName }: {
  book: number; chapter: number; verse: number; end?: number; total: number; quote?: string | null; translation: TranslationId;
  onEndChange: (end: number) => void; onStudy: () => void; onWords: () => void; onRelated: () => void; onNote: () => void; onClose: () => void; onName: (n: NameRef) => void;
}) {
  const { bookmarks, highlights } = useData();
  const last = end ?? verse;
  const whole = verse === 1 && total > 1 && last === total;
  const key = passageKey(book, chapter, verse, last);
  const saved = bookmarks.includes(key);
  const reference = refOf(book, chapter, verse, last > verse ? last : undefined);
  const heading = whole ? `${bookName(book)} ${chapter}` : reference;
  const keys = Array.from({ length: last - verse + 1 }, (_, i) => vKey(book, chapter, verse + i));
  const color = HIGHLIGHT_COLORS.find((c) => keys.every((k) => highlights[k] === c));
  return (
    <section className="verse-actions" aria-label={`${heading} actions`}>
      <div className="verse-actions-heading">
        <h2>{heading}</h2>
        <button type="button" className="icon-btn" aria-label="Close verse actions" onClick={onClose}>×</button>
      </div>
      {quote && <p className="verse-actions-quote" title={quote}>“{shortQuote(quote)}”</p>}
      {!quote && <div className="verse-actions-range">
        <span className="fine">{whole ? "The whole chapter. Tap a verse to pick just that one." : last > verse ? `${last - verse + 1} verses. Tap another verse to add it.` : "Tap another verse to make a passage."}</span>
        {total > verse && (
          <label className="fine">Through <select value={last} onChange={(e) => onEndChange(Number(e.target.value))} aria-label="Through verse">
            {Array.from({ length: total - verse + 1 }, (_, i) => verse + i).map((v) => <option key={v} value={v}>{v}</option>)}
          </select></label>
        )}
      </div>}
      <div className="verse-study-row">
        <button type="button" className="btn primary verse-study-action" onClick={onStudy}>{whole ? "Study chapter" : last > verse ? "Study passage" : "Study verse"}</button>
        <button type="button" className="btn verse-words-action" onClick={onWords} aria-label={`Hebrew and Greek words in ${reference}`}>Words</button>
        <button type="button" className="btn verse-related-action" onClick={onRelated} aria-label={`Passages related to ${reference}`}>Related</button>
      </div>
      {!whole && <VerseNamesRow book={book} chapter={chapter} verse={verse} end={last} onName={onName} />}
      <div className="verse-colors" role="group" aria-label="Highlight">
        <span className="fine">Highlight</span>
        {HIGHLIGHT_COLORS.map((c) => <button type="button" key={c} className={`swatch hl-${c} ${color === c ? "on" : ""}`} aria-label={`Highlight ${c}`} aria-pressed={color === c}
          onClick={() => setHighlight(book, chapter, verse, last, color === c ? null : c)} />)}
        {keys.some((k) => highlights[k]) && <button type="button" className="link-btn" onClick={() => setHighlight(book, chapter, verse, last, null)}>Clear</button>}
      </div>
      <div className="verse-quick-actions">
        <SelectionTools book={book} chapter={chapter} verse={verse} end={last} quote={quote} translation={translation} />
        <button type="button" className="btn" onClick={onNote}>Add note</button>
        {canShare() && <button type="button" className="btn" onClick={() => void sharePassage("share", translation, book, chapter, verse, last, whole)}>Share</button>}
        <PictureButton book={book} chapter={chapter} verse={verse} end={last} whole={whole} />
        <AddToGuide reference={reference} />
        <button type="button" className="btn" aria-pressed={saved} onClick={() => toggleBookmark(key)}>{saved ? "Saved ✓" : last > verse ? "Save passage" : "Save verse"}</button>
        <MemorizeButton book={book} chapter={chapter} verse={verse} end={last} plain />
        <VerseCompare />
      </div>
    </section>
  );
}

function VerseSheet({ book, chapter, verse, end, onEndChange, onClose, docked, initialNotes, initialTab, onName }: {
  book: number; chapter: number; verse: number; end: number;
  onEndChange: (end: number) => void; onClose: () => void; docked: boolean; initialNotes: boolean; initialTab?: StudyTab; onName?: (n: NameRef) => void;
}) {
  const { prefs, highlights, bookmarks } = useData();
  const [tab, setTab] = useState<StudyTab>(initialTab ?? "context");
  const [showNote, setShowNote] = useState(initialNotes);
  const { data: total } = useAsync(() => verseCount(book, chapter), [book, chapter]);
  const reference = refOf(book, chapter, verse, end);
  const { data: got } = useAsync(async () => {
    const parts: string[] = [];
    let from: TranslationId = prefs.translation;
    for (let v = verse; v <= end; v++) {
      const r = await getVerseIn(prefs.translation, book, chapter, v);
      from = r.translation;
      parts.push(r.text || "(not in this translation)");
    }
    return { text: parts.join(" "), from };
  }, [book, chapter, verse, end, prefs.translation]);
  const text = got?.text;
  const rangeKey = passageKey(book, chapter, verse, end);
  const marked = bookmarks.includes(rangeKey);
  const rangeKeys = Array.from({ length: end - verse + 1 }, (_, i) => vKey(book, chapter, verse + i));
  const selectedColor = HIGHLIGHT_COLORS.find((color) => rangeKeys.length > 0 && rangeKeys.every((k) => highlights[k] === color));
  const setColor = (c: HighlightColor | null) => {
    update((d) => {
      const h = { ...d.highlights };
      for (const k of rangeKeys) {
        if (c) h[k] = c;
        else delete h[k];
      }
      return { ...d, highlights: h };
    });
    pushHighlights(book, chapter, Array.from({ length: end - verse + 1 }, (_, i) => verse + i), c);
  };
  const passage = readHash({ book, chapter, verse, verseEnd: end }).slice(5);
  const body = showNote ? (
    <>
      <button type="button" className="link-btn study-back" onClick={() => setShowNote(false)}>Back to passage study</button>
      <NotesTab key={rangeKey} noteKey={rangeKey} reference={reference} />
    </>
  ) : (
    <>
      {docked && <h2 className="visually-hidden">{reference}</h2>}
      <p className="verse-quote">{text ?? "…"}</p>
      {got && <p className="fine verse-quote-source">{reference} · {got.from}</p>}
      <div className="study-toolbar">
        <div className="range-row">
          <label htmlFor="range-end">Through verse</label>
          <select id="range-end" value={end} onChange={(e) => onEndChange(Number(e.target.value))}>
            {Array.from({ length: Math.max(0, (total ?? end) - verse + 1) }, (_, i) => verse + i).map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </div>
        <button type="button" className="btn small" aria-pressed={marked} onClick={() => toggleBookmark(rangeKey)}>{marked ? "Saved ✓" : end > verse ? "Save passage" : "Save verse"}</button>
        <button type="button" className="btn small" onClick={() => setShowNote(true)}>Add note</button>
        <AddToGuide reference={reference} small />
        <MemorizeButton book={book} chapter={chapter} verse={verse} end={end} />
        <SelectionTools book={book} chapter={chapter} verse={verse} end={end} translation={prefs.translation} small />
        {docked && <VerseCompare compact />}
      </div>
      {docked && onName && <VerseNamesRow book={book} chapter={chapter} verse={verse} end={end} onName={onName} />}
      <div className="tabs study-tabs" role="tablist" aria-label="Verse study" onKeyDown={(event) => {
        const direction = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (!direction) return;
        event.preventDefault();
        const index = STUDY_TABS.findIndex(([id]) => id === tab);
        const next = STUDY_TABS[(index + direction + STUDY_TABS.length) % STUDY_TABS.length][0];
        setTab(next);
        event.currentTarget.querySelector<HTMLButtonElement>(`#study-tab-${next}`)?.focus();
      }}>
        {STUDY_TABS.map(([id, label]) => (
          <button type="button" key={id} id={`study-tab-${id}`} role="tab" aria-controls="study-tab-content"
            aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div id="study-tab-content" role="tabpanel" aria-labelledby={`study-tab-${tab}`}>
        {tab === "context" && (
          <>
            <InsightsPanel reference={reference} translation={prefs.translation} linksElsewhere />
            <details className="study-detail"><summary>History of interpretation</summary><HistoryOfInterpretation reference={reference} compact /></details>
            <a className="btn small" href={`#places-${passage}`}>Places</a>
          </>
        )}
        {tab === "words" && (
          <>
            <WordsTab book={book} chapter={chapter} verse={verse} verseEnd={end} />
            <details className="study-detail"><summary>Text comparison and editions</summary><TextTab book={book} chapter={chapter} verse={verse} /></details>
          </>
        )}
        {tab === "related" && <RelatedTab book={book} chapter={chapter} verse={verse} end={end} translation={prefs.translation} />}
      </div>
      <details className="study-detail">
        <summary>More verse actions</summary>
        <div className="range-row swatches" role="group" aria-label="Highlight">
          {HIGHLIGHT_COLORS.map((color) => <button type="button" key={color} className={`swatch hl-${color} ${selectedColor === color ? "on" : ""}`}
            aria-label={`Highlight ${color}`} aria-pressed={selectedColor === color} onClick={() => setColor(selectedColor === color ? null : color)} />)}
        </div>
        <div className="action-row">
          <ShareButtons book={book} chapter={chapter} verse={verse} end={end} whole={verse === 1 && end === total && end > 1} small />
          <PictureButton book={book} chapter={chapter} verse={verse} end={end} whole={verse === 1 && end === total && end > 1} small />
          <NotebookPicker entry={`passage:${rangeKey}`} title={reference} onSave={(d) =>
            d.bookmarks.includes(rangeKey) || d.notes[rangeKey] || d.highlights[rangeKey]
              ? d : { ...d, bookmarks: [rangeKey, ...d.bookmarks] }} />
        </div>
      </details>
    </>
  );
  if (docked) {
    return (
      <aside className="study-dock" aria-label={`Study ${reference}`}>
        <DockHandle />
        <div className="dock-head"><strong>{reference}</strong><button type="button" className="icon-btn" aria-label="Close study panel" onClick={onClose}>×</button></div>
        <div className="dock-body">{body}</div>
      </aside>
    );
  }
  return <Sheet wide expandable title={reference} onClose={onClose} manageFocus>{body}</Sheet>;
}

// ---------- Reader ----------
export function ReadPage({ route }: { route: ReadRoute | null }) {
  const { prefs, highlights, notes, lastRead } = useData();
  const book = route?.book ?? lastRead.book;
  const chapter = route?.chapter ?? lastRead.chapter;
  const [picker, setPicker] = useState(false);
  const readerWrap = useRef<HTMLDivElement>(null);
  const [readingOptions, setReadingOptions] = useState(false);
  const optionsPanel = useRef<HTMLElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const optionsScroll = useRef<{ before: number; revealed: number } | null>(null);
  const restoreScroll = useRef<number | null>(null);
  const closeOptions = (focus = false) => {
    const position = optionsScroll.current;
    if (readingOptions && position && Math.abs(window.scrollY - position.revealed) < 2) {
      restoreScroll.current = position.before;
    }
    setReadingOptions(false);
    if (focus) toolbar.current?.querySelector<HTMLButtonElement>(".reading-options-toggle")?.focus({ preventScroll: true });
  };
  const toggleOptions = () => readingOptions ? closeOptions() : setReadingOptions(true);
  useLayoutEffect(() => {
    optionsScroll.current = null;
    if (!readingOptions) {
      const position = restoreScroll.current;
      restoreScroll.current = null;
      if (position === null) return;
      const frame = requestAnimationFrame(() => window.scrollTo(0, position));
      return () => cancelAnimationFrame(frame);
    }
    if (!optionsPanel.current || !toolbar.current) return;
    const offset = optionsPanel.current.getBoundingClientRect().top - toolbar.current.getBoundingClientRect().bottom;
    if (offset < 0) {
      const before = window.scrollY;
      window.scrollBy(0, offset - 8);
      optionsScroll.current = { before, revealed: window.scrollY };
    }
  }, [readingOptions]);
  useEffect(() => {
    if (!readingOptions) return;
    const onOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !optionsPanel.current?.contains(event.target) && !toolbar.current?.contains(event.target)) closeOptions();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeOptions(true);
    };
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [readingOptions]);
  const [sheet, setSheet] = useState<{ verse: number; end?: number; panel?: "study" | "note"; tab?: StudyTab } | null>(null);
  // Words selected inside the text (press and hold, then drag): the menu acts on them. Cleared by a tap on a verse.
  const [quote, setQuote] = useState<string | null>(null);
  const suppressWordTap = useRef(false);
  const holdTimer = useRef<{ t: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const verseTrigger = useRef<HTMLElement>(null);
  const [wordSelection, setWordSelection] = useState<WordSelection | null>(null);
  // A person or place opened from the text: beside it on a computer, in a sheet on a phone.
  const [nameView, setNameView] = useState<NameRef | null>(null);
  const openName = (name: NameRef) => { setSheet(null); setNameView(name); };
  useEffect(() => { if (sheet) setNameView(null); }, [sheet]);
  const closeWord = (restoreFocus = true) => {
    setWordSelection(null);
    if (restoreFocus) wordSelection?.trigger.focus({ preventScroll: true });
  };
  const translation = route?.translation ?? prefs.translation;
  // Listening: the player reads on while you move around the app. On this chapter, the verse being read is marked.
  const player = usePlayer();
  const listeningHere = player.kind === "chapter" && player.book === book && player.chapter === chapter && player.translation === translation;
  const speaking = listeningHere && player.status === "playing" ? player.verse : null;
  const info = translationInfo(translation);
  const wide = useMedia("(min-width: 1100px)");
  // On a wide screen the study panel sits beside the text and follows the verse you pick, and the keyboard moves
  // through the text (desk.tsx lists the keys; ? shows them).
  const [menu, setMenu] = useState<VerseMenuAt | null>(null);
  const [keysHelp, setKeysHelp] = useState(false);
  // The second screen (teach.tsx) shows the verse you pick here.
  const teach = useTeachState();
  const [blanked, setBlanked] = useState(false);
  useEffect(() => {
    if (!wide) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector(".sheet-wrap, .verse-menu")) return;
      if (e.key === "j" || e.key === "k") {
        setSheet((s) => {
          const v = (s?.verse ?? 0) + (e.key === "j" ? 1 : -1);
          if (v < 1 || (verses && v > verses.length)) return s;
          document.getElementById(`v${v}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
          return { verse: v };
        });
      } else if (e.key === "[" || e.key === "]") { e.preventDefault(); if (e.key === "[") prev(); else next(); }
      else if (e.key === "n" || e.key === "N") { const v = sheet?.verse ?? route?.verse; if (v) { e.preventDefault(); setSheet({ verse: v, end: sheet?.end, panel: "note" }); } }
      else if (e.key === "o" || e.key === "O") { e.preventDefault(); setPref("showOriginal", !getData().prefs.showOriginal); }
      else if (e.key === "?") { e.preventDefault(); setKeysHelp(true); }
      else if (e.key === "Escape" && sheet) { setSheet(null); requestAnimationFrame(() => verseTrigger.current?.focus({ preventScroll: true })); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (route?.translation && route.translation !== prefs.translation) setPref("translation", route.translation);
  }, [route?.translation]);
  useEffect(() => { update((d) => (d.lastRead.book === book && d.lastRead.chapter === chapter ? d : { ...d, lastRead: { book, chapter } })); }, [book, chapter])
  useEffect(() => { syncChapter(book, chapter); }, [book, chapter]);;
  useEffect(() => {
    const verse = route?.verse;
    setSheet(verse && wide ? { verse, end: route.verseEnd } : null);
  }, [route?.verse, route?.verseEnd, book, chapter]);
  // A tool block that changes the Reader: the Related tab of the study panel, or parallel translations.
  const readerRequest = useReaderRequest();
  useEffect(() => {
    if (!readerRequest) return;
    requestReader(null);
    if (readerRequest === "related") setSheet({ verse: route?.verse ?? 1, end: route?.verseEnd, panel: "study", tab: "related" });
    else if (!parallelOn) toggleParallel();
  }, [readerRequest]);
  // Follow the voice down the page, unless the full player is open.
  useEffect(() => { if (speaking && !player.open) document.getElementById(`v${speaking}`)?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [speaking]);
  useEffect(() => setWordSelection(null), [book, chapter, route?.verse, route?.verseEnd, translation, prefs.compare, prefs.wordStudy]);

  const { data: passage, loading, error } = useAsync(async () => ({
    book, chapter, translation, lines: await getChapter(translation, book, chapter),
  }), [translation, book, chapter]);
  const verses = passage?.book === book && passage.chapter === chapter && passage.translation === translation ? passage.lines : undefined;
  // People and places in each verse, so names can be tapped in word-study mode.
  const { data: chapterNames } = useAsync(() => (prefs.wordStudy && verses ? namesInChapter(book, chapter, verses.length) : Promise.resolve(undefined)), [prefs.wordStudy, book, chapter, verses?.length ?? 0]);
  const compareTranslation = prefs.compare;
  // Try again after a failed second translation: a new attempt number reruns the load.
  const [compareAttempt, setCompareAttempt] = useState(0);
  const { data: parallel, error: compareError } = useAsync(async () => (compareTranslation
    ? { book, chapter, translation: compareTranslation, lines: await getChapter(compareTranslation, book, chapter) }
    : null), [compareTranslation, book, chapter, compareAttempt]);
  const compare = parallel?.book === book && parallel.chapter === chapter && parallel.translation === compareTranslation ? parallel.lines : undefined;
  // While the second translation loads, the first stays readable and each verse shows where the other will appear.
  const compareLoading = Boolean(compareTranslation) && !compare && !compareError;
  // On a computer: a third translation, and the Hebrew or Greek, each in its own column.
  const compare2Translation = wide && prefs.compare2 && prefs.compare2 !== compareTranslation ? prefs.compare2 : "";
  const { data: parallel2 } = useAsync(async () => (compare2Translation
    ? { book, chapter, translation: compare2Translation, lines: await getChapter(compare2Translation, book, chapter) }
    : null), [compare2Translation, book, chapter]);
  const compare2 = parallel2?.book === book && parallel2.chapter === chapter && parallel2.translation === compare2Translation ? parallel2.lines : undefined;
  // Parallel mode: a second (and on a computer a third) translation and the Hebrew or Greek, verse by verse. Columns on
  // a computer, stacked under each verse on a phone.
  const showOriginal = prefs.showOriginal;
  const parallelOn = Boolean(compareTranslation) || showOriginal;
  const [parallelBar, setParallelBar] = useState(parallelOn);
  const toggleParallel = () => {
    const local = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
    if (parallelOn) {
      local.set("vl.parallel.last", JSON.stringify({ compare: prefs.compare, compare2: prefs.compare2, showOriginal: prefs.showOriginal }));
      update((d) => ({ ...d, prefs: { ...d.prefs, compare: "", compare2: "", showOriginal: false } }));
      setParallelBar(false);
      return;
    }
    let last: { compare?: TranslationId | ""; compare2?: TranslationId | ""; showOriginal?: boolean } = {};
    try { last = JSON.parse(local.get("vl.parallel.last") ?? "{}") ?? {}; } catch { /* start fresh */ }
    const fallback: TranslationId = translation === "KJV" ? DEFAULT_TRANSLATION : "KJV";
    const compare = last.compare && last.compare !== translation ? last.compare : last.showOriginal ? "" : fallback;
    update((d) => ({ ...d, prefs: { ...d.prefs, compare, compare2: last.compare2 ?? "", showOriginal: Boolean(last.showOriginal) } }));
    setParallelBar(true);
  };
  const original = useChapterWords(book, chapter, passage?.lines.length ?? 0, showOriginal);
  const deskCols = wide ? 1 + (compareTranslation ? 1 : 0) + (compare2Translation ? 1 : 0) + (showOriginal ? 1 : 0) : 1;
  const showHeadings = translation === "BSB" && !prefs.hideSectionHeadings;
  const { data: chapterHeadings } = useAsync(async () => (
    showHeadings ? { book, chapter, byVerse: await getSectionHeadings(book, chapter) } : null
  ), [showHeadings, book, chapter]);
  const headings = showHeadings && chapterHeadings?.book === book && chapterHeadings.chapter === chapter ? chapterHeadings.byVerse : undefined;
  const continuous = prefs.hideVerseNumbers && !compareTranslation && deskCols === 1;
  const chapterKey = `${translation}:${book}:${chapter}`;
  const { data: chapters } = useAsync(() => chapterCount(book), [book]);

  // A link or the picker can name a verse: the whole chapter loads, and that verse is marked and brought to the top.
  // For a moment after that, anything that changes the text's layout (the comparison text arriving, the study panel
  // opening beside it on a wide screen, the font loading) brings it back up, unless you've started scrolling.
  const [arrived, setArrived] = useState<number | null>(null);
  const target = useRef({ key: "", done: true, moved: false });
  useEffect(() => {
    const v = route?.verse;
    const key = v ? `${book}:${chapter}:${v}` : "";
    if (key !== target.current.key) {
      target.current = { key, done: !v, moved: false };
      document.querySelector<HTMLElement>(".page.reader")?.style.removeProperty("min-height");
    }
    if (!v || target.current.done || !verses) return;
    target.current.done = true;
    const mine = target.current;
    let ro: ResizeObserver | null = null;
    requestAnimationFrame(() => {
      if (target.current !== mine || !bringToTop(v)) return;
      setArrived(v);
      const text = document.querySelector(".reader .scripture");
      if (!text || typeof ResizeObserver === "undefined") return;
      ro = new ResizeObserver(() => { if (target.current === mine && !mine.moved) bringToTop(v); });
      ro.observe(text);
      setTimeout(() => ro?.disconnect(), 2500);
    });
  }, [route?.verse, chapterKey, verses]);
  useEffect(() => {
    const stop = () => { target.current.moved = true; };
    const opts = { passive: true } as const;
    for (const ev of ["wheel", "touchmove", "keydown"]) window.addEventListener(ev, stop, opts);
    return () => { for (const ev of ["wheel", "touchmove", "keydown"]) window.removeEventListener(ev, stop); };
  }, []);
  useEffect(() => {
    if (arrived === null) return;
    const t = setTimeout(() => setArrived(null), 1800);
    return () => clearTimeout(t);
  }, [arrived]);

  useEffect(() => {
    if (prefs.wordStudy) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const read = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      const verseOf = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>(".reader .scripture .verse");
      const a = verseOf(range.startContainer), b = verseOf(range.endContainer);
      if (!a || !b) return;
      // The words only: no verse numbers, note marks, parallel text or Hebrew and Greek.
      const frag = range.cloneContents();
      frag.querySelectorAll("sup, .tag, .compare, .orig-cell, .verse-number").forEach((el) => el.remove());
      const text = (frag.textContent ?? "").replace(/\s+/g, " ").trim();
      if (text.length < 2) return;
      const va = Number(a.id.slice(1)), vb = Number(b.id.slice(1));
      const from = Math.min(va, vb), to = Math.max(va, vb);
      setQuote(text);
      if (wide) {
        const box = range.getBoundingClientRect();
        setMenu({ x: box.left, y: box.bottom + 6, verse: from, end: to, quote: text });
      } else setSheet({ verse: from, end: to > from ? to : undefined });
    };
    const onChange = () => { if (t) clearTimeout(t); t = setTimeout(read, 350); };
    document.addEventListener("selectionchange", onChange);
    return () => { document.removeEventListener("selectionchange", onChange); if (t) clearTimeout(t); };
  }, [prefs.wordStudy, wide, book, chapter]);
  useEffect(() => { if (!sheet) setQuote(null); }, [sheet]);

  const go = (b: number, c: number, v?: number) => {
    const hash = readHash({ book: b, chapter: c, verse: v });
    // Choosing the verse you're already on (after scrolling away from it) brings it back up.
    if (v && b === book && c === chapter && v === route?.verse && !route.verseEnd) { afterSheetCloses(() => { if (bringToTop(v)) setArrived(v); }); return; }
    navigate(hash);
    // A whole chapter, or the next or previous one, starts at the top.
    if (!v) window.scrollTo(0, 0);
  };
  const readInBsb = () => {
    setPref("translation", DEFAULT_TRANSLATION);
    if (route?.translation) navigate(readHash({ book, chapter, verse: route.verse, verseEnd: route.verseEnd }));
  };
  const prev = () => {
    if (chapter > 1) go(book, chapter - 1);
    else if (book > 1) chapterCount(book - 1).then((n) => go(book - 1, n));
  };
  const next = () => {
    if (chapter < (chapters ?? 1)) go(book, chapter + 1);
    else if (book < 66) go(book + 1, 1);
  };
  /** Listen to this chapter: from where you left off, or open the player if it's already playing. */
  const toggleSpeak = () => {
    if (listeningHere) { openPlayer(); return; }
    if (!verses || isOnline(translation)) return;
    void playChapter(translation, book, chapter);
    openPlayer();
  };
  const resumeAt = resumeVerse(book, chapter);
  // Whether the built-in voice will read here, and whether it still has to download.
  const builtIn = usesBuiltIn();
  const { data: saved } = useAsync(() => (builtIn ? builtInSaved() : Promise.resolve(true)), [builtIn, player.status]);
  const selection = sheet ?? (route?.verse ? { verse: route.verse, end: route.verseEnd } : null);
  // A note on one verse, or on a passage or the chapter (shown by its first verse).
  const notePrefix = `${book}:${chapter}:`;
  const noteStarts = new Set(Object.keys(notes).filter((k) => k.startsWith(notePrefix)).map((k) => Number(k.slice(notePrefix.length).split("-")[0])));
  useEffect(() => {
    if (selection) teachVerse({ book, chapter, verse: selection.verse, end: selection.end ?? selection.verse, translation });
  }, [book, chapter, selection?.verse, selection?.end, translation]);
  const inRange = (v: number) => Boolean(selection && v >= selection.verse && v <= (selection.end ?? selection.verse));
  useEffect(() => {
    const v = selection?.verse, e = selection?.end;
    rememberReadingSpot(readHash({ book, chapter, verse: v, verseEnd: e, translation: route?.translation }), v ? refOf(book, chapter, v, e && e > v ? e : undefined) : `${bookName(book)} ${chapter}`);
  }, [book, chapter, selection?.verse, selection?.end]);
  const showTray = Boolean(sheet && !wide && !sheet.panel && !picker);
  useLayoutEffect(() => {
    const wrap = readerWrap.current;
    const tray = wrap?.querySelector<HTMLElement>(".verse-actions");
    if (!wrap || !tray) return;
    const measure = () => wrap.style.setProperty("--verse-tray-height", `${tray.offsetHeight}px`);
    measure();
    // Keep the picked verse and the one after it above the tray, so the next verse can be tapped to make a passage.
    const lastPicked = document.getElementById(`v${sheet?.end ?? sheet?.verse}`);
    const selectedVerse = (lastPicked?.nextElementSibling?.classList.contains("verse") ? lastPicked.nextElementSibling : lastPicked) as HTMLElement | null;
    const room = tray.getBoundingClientRect().top - (document.querySelector(".reader .toolbar")?.getBoundingClientRect().bottom ?? 0);
    const fits = selectedVerse && lastPicked ? selectedVerse.getBoundingClientRect().bottom - (document.getElementById(`v${sheet?.verse}`) ?? lastPicked).getBoundingClientRect().top < room : true;
    const target = fits ? selectedVerse : lastPicked;
    const overlap = target ? target.getBoundingClientRect().bottom - tray.getBoundingClientRect().top + 12 : 0;
    if (overlap > 0) window.scrollBy(0, overlap);
    const observer = new ResizeObserver(measure);
    observer.observe(tray);
    return () => observer.disconnect();
  }, [showTray, sheet?.verse, sheet?.end]);
  const closeTray = () => {
    setSheet(null);
    verseTrigger.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!showTray || wordSelection || readingOptions) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") closeTray(); };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [showTray, sheet?.verse, wordSelection, readingOptions]);
  const verseSheet = sheet && (wide || sheet.panel) && (
    <VerseSheet key={`${sheet.panel}-${sheet.tab ?? ""}`} book={book} chapter={chapter} verse={sheet.verse} end={sheet.end ?? sheet.verse} docked={wide} initialTab={sheet.tab} onName={openName}
      initialNotes={sheet.panel === "note"} onEndChange={(end) => setSheet({ ...sheet, end })}
      onClose={() => {
        setSheet(wide ? null : { ...sheet, panel: undefined, tab: undefined });
        requestAnimationFrame(() => {
          // Back to the verse that opened the study, in both layouts; on a phone its tray stays open beneath it.
          const back = verseTrigger.current?.isConnected ? verseTrigger.current : readerWrap.current?.querySelector<HTMLElement>(`#v${sheet.verse}`);
          back?.focus({ preventScroll: true });
        });
      }} />
  );

  return (
    <div ref={readerWrap} className={`reader-wrap ${wide && (sheet || nameView) ? "with-dock" : showTray ? "with-verse-actions" : ""}`}>
    <div className="page reader">
      <div className="toolbar" ref={toolbar}>
        <button type="button" className="reader-control pick-btn" onClick={() => setPicker(true)}>{bookName(book)} {chapter} <span aria-hidden="true">▾</span></button>
        <div className="toolbar-right">
          <ReaderTranslationPicker value={translation} onChange={(t) => {
            setPref("translation", t);
            if (route?.translation) navigate(readHash({ book, chapter, verse: route.verse, verseEnd: route.verseEnd }));
          }} />
          {canReadAloud() && !isOnline(translation) && (
            <button type="button" className={`reader-control listen-btn ${listeningHere ? "on" : ""}`} onClick={toggleSpeak}
              aria-label={listeningHere ? "Open the player" : "Listen to this chapter"} title={listeningHere ? "Open the player" : "Listen to this chapter"}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 14v-2a9 9 0 0 1 18 0v2" /><path d="M21 15a2 2 0 0 1-2 2h-1v-6h1a2 2 0 0 1 2 2zM3 15a2 2 0 0 0 2 2h1v-6H5a2 2 0 0 0-2 2z" /></svg>
            </button>
          )}
          <button type="button" className={`reader-control parallel-toggle${parallelOn ? " on" : ""}`} aria-pressed={parallelOn} onClick={toggleParallel}
            aria-label={parallelOn ? "Parallel, on. Turn off parallel translations" : "Parallel: show another translation beside this one"} title="Parallel translations">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="M4 5h6v14H4zM14 5h6v14h-6z" /></svg>
            <span className="parallel-label">Parallel</span>
          </button>
          <button type="button" className="reader-control reading-options-toggle" aria-label="Reading options"
            aria-expanded={readingOptions} aria-controls="reading-options" onClick={toggleOptions}>Aa</button>
        </div>
        {deskCols > 1 && (
          <div className="col-heads" aria-hidden="true" style={{ "--cols": deskCols } as React.CSSProperties}>
            <span>{translation}</span>{compareTranslation && <span>{compareTranslation}</span>}{compare2Translation && <span>{compare2Translation}</span>}{showOriginal && <span>{book <= 39 ? "Hebrew" : "Greek"}</span>}
          </div>
        )}
      </div>

      {(parallelOn || parallelBar) && (
        <div className="desk-bar parallel-bar" role="group" aria-label="Parallel">
          <span className="desk-bar-label">Parallel</span>
          <TranslationSelect id="desk-compare" label="Second translation" short={!wide} value={prefs.compare} allowNone onChange={(t) => setPref("compare", t)} />
          {wide && compareTranslation && <TranslationSelect id="desk-compare2" label="Third translation" value={prefs.compare2} allowNone onChange={(t) => setPref("compare2", t)} />}
          <label className="reader-check"><input type="checkbox" checked={prefs.showOriginal} onChange={(e) => setPref("showOriginal", e.target.checked)} /> {book <= 39 ? "Hebrew" : "Greek"}</label>
          <label className="reader-check"><input type="checkbox" checked={prefs.highlightDifferences} disabled={!compareTranslation} onChange={(e) => setPref("highlightDifferences", e.target.checked)} /> Differences</label>
          {wide && <button type="button" className="btn small desk-teach" onClick={() => { const sel = sheet ?? (route?.verse ? { verse: route.verse, end: route.verseEnd } : null);
            if (openTeach(teachHashFor(book, chapter, sel?.verse, sel?.end))) toast("Drag the new window onto the projector or TV. Press F there for full screen. Pick a verse here to show it."); }}
            title="Open a window for a projector or TV that shows the verse you pick">Second screen</button>}
          {wide && teach.open && <button type="button" className="btn small" aria-pressed={blanked} onClick={() => { teachBlank(!blanked); setBlanked(!blanked); }}>{blanked ? "Show the screen" : "Blank the screen"}</button>}
          {wide && <button type="button" className="link-btn desk-keys" onClick={() => setKeysHelp(true)}>Shortcuts <kbd>?</kbd></button>}
          {!parallelOn && <button type="button" className="link-btn" onClick={() => setParallelBar(false)}>Close</button>}
        </div>
      )}
      {wide && !parallelOn && !parallelBar && (
        <div className="desk-bar" role="group" aria-label="Reader tools">
          <button type="button" className="btn small desk-teach" onClick={() => { const sel = sheet ?? (route?.verse ? { verse: route.verse, end: route.verseEnd } : null);
            if (openTeach(teachHashFor(book, chapter, sel?.verse, sel?.end))) toast("Drag the new window onto the projector or TV. Press F there for full screen. Pick a verse here to show it."); }}
            title="Open a window for a projector or TV that shows the verse you pick">Second screen</button>
          {teach.open && <button type="button" className="btn small" aria-pressed={blanked} onClick={() => { teachBlank(!blanked); setBlanked(!blanked); }}>{blanked ? "Show the screen" : "Blank the screen"}</button>}
          <button type="button" className="link-btn desk-keys" onClick={() => setKeysHelp(true)}>Shortcuts <kbd>?</kbd></button>
        </div>
      )}

      <section id="reading-options" className="reading-options" aria-label="Reading options" ref={optionsPanel} hidden={!readingOptions}>
        <button type="button" className="icon-btn" aria-label="Close options" onClick={() => closeOptions(true)}>×</button>
        <div>
          <label className="label" htmlFor="reader-theme">Appearance</label>
          <ThemeSelect id="reader-theme" />
        </div>
        <div>
          <label className="label" htmlFor="text-size">Text size</label>
          <input id="text-size" type="range" min="15" max="28" value={prefs.textSize} onChange={(e) => setPref("textSize", Number(e.target.value))} />
        </div>
        <ContrastSlider id="reader-contrast" />
        <fieldset className="reader-mode">
          <legend className="label">Reader Mode</legend>
          <label className="reader-check"><input type="checkbox" checked={prefs.hideVerseNumbers}
            onChange={(e) => setPref("hideVerseNumbers", e.target.checked)} /> Hide verse numbers</label>
          <label className="reader-check"><input type="checkbox" checked={prefs.hideSectionHeadings}
            onChange={(e) => setPref("hideSectionHeadings", e.target.checked)} /> Hide section headings</label>
          <label className="reader-check"><input type="checkbox" checked={prefs.hideStudyPrompt}
            onChange={(e) => setPref("hideStudyPrompt", e.target.checked)} /> Hide study prompt</label>
        </fieldset>
        <div>
          <label className="reader-check">
            <input type="checkbox" checked={prefs.wordStudy} onChange={(e) => setPref("wordStudy", e.target.checked)} />
            Tap words for the lexicon
          </label>
        </div>
        <DeepDiveOption />
        <div>
          {isOnline(translation)
            ? <p className="fine read-aloud-off">Read aloud is available for built-in translations such as the BSB.</p>
            : canReadAloud()
            ? <button type="button" className="btn small" onClick={() => { setReadingOptions(false); toggleSpeak(); }}>{listeningHere ? "Open the player" : resumeAt ? `Listen from verse ${resumeAt}` : "Listen to this chapter"}</button>
            : <p className="fine read-aloud-off">{NO_SPEECH}</p>}
          {!isOnline(translation) && canReadAloud() && builtIn && BUILT_IN && !listeningHere && (
            <p className="fine read-aloud-off">{saved === false
              ? `${BUILT_IN.name}, the voice built into Veritas Logos, reads here. The first time, it downloads ${mb(BUILT_IN.downloadBytes)}, which this browser keeps.`
              : `${BUILT_IN.name}, the voice built into Veritas Logos, reads here.`}</p>
          )}
        </div>
      </section>

      {!prefs.hideStudyPrompt && (
        <div className="study-cta">
          <button type="button" className="btn small" onClick={(event) => {
            if (!verses) return;
            verseTrigger.current = event.currentTarget;
            setSheet({ verse: 1, end: verses.length > 1 ? verses.length : undefined });
            if (!wide) requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".verse-study-action")?.focus({ preventScroll: true }));
          }}>Study this chapter</button>
          <span className="fine">{prefs.wordStudy ? "Tap any word to look it up. Press and hold a verse for its menu." : "or tap any verse for its menu. Select words to explain, search or copy them."}</span>
        </div>
      )}

      {loading && <Loading label="Loading Scripture" />}
      {error instanceof OnlineTextError
        ? <div className="note warn" role="alert"><p>{error.message}</p><button type="button" className="btn small" onClick={readInBsb}>Read in the BSB instead</button></div>
        : <ErrorNote error={error} />}
      {compareTranslation && compareError && (
        <div className="note warn parallel-status" role="alert">
          <p>The {compareTranslation} couldn't load. {translationInfo(prefs.translation).name} is still here to read.</p>
          <button type="button" className="btn small" onClick={() => setCompareAttempt((n) => n + 1)}>Try again</button>
        </div>
      )}
      {compareLoading && <p className="fine parallel-status" role="status"><span className="dot" /> Loading the {compareTranslation} beside the {prefs.translation}…</p>}
      {verses && verses.every((v) => !v.text) && (
        <div className="note" role="status">
          <p>{info.covers ? `The ${info.name} has only ${info.covers}, so it doesn't include ${bookName(book)}.` : `The ${info.name} doesn't include ${bookName(book)} ${chapter}.`}</p>
          <button type="button" className="btn small" onClick={readInBsb}>Read in the BSB</button>
        </div>
      )}
      {verses && verses.some((v) => v.text) && (
        <div className={`scripture${continuous ? " continuous" : ""}${deskCols > 1 ? " desk-cols" : ""}`} style={{ fontSize: `${prefs.textSize}px`, ...(deskCols > 1 ? { "--cols": deskCols } as React.CSSProperties : {}) }}>
          <h2 className="chapter-title"><span>{bookName(book)}</span> {chapter}</h2>

          {verses.map((v) => {
            const hl = highlights[vKey(book, chapter, v.verse)];
            const hasNote = noteStarts.has(v.verse);
            const comparedText = compare?.[v.verse - 1]?.text;
            const diff = prefs.highlightDifferences && comparedText !== undefined;
            const primaryWords = prefs.wordStudy || diff ? readingWords(v.text) : [];
            const parallelWords = comparedText && (prefs.wordStudy || diff) ? readingWords(comparedText) : [];
            const [primaryDiff, parallelDiff] = diff ? wordDifferences(primaryWords, parallelWords) : [];
            const onWord = (source: TranslationId, words: typeof primaryWords) => prefs.wordStudy
              ? (index: number, trigger: HTMLButtonElement) => suppressWordTap.current ? (suppressWordTap.current = false, undefined) : setWordSelection((current) =>
                current?.trigger === trigger ? null : { verse: v.verse, translation: source, words, index, trigger })
              : undefined;
            // On a phone, with the menu open, tapping another verse makes a passage from the first to it; tapping inside
            // the passage starts again from that verse.
            const studyVerse = (trigger: HTMLElement, extend = false) => {
              // Letting go after selecting words isn't a tap on the verse.
              const sel = window.getSelection();
              if (sel && !sel.isCollapsed && trigger.contains(sel.anchorNode)) return;
              setQuote(null);
              verseTrigger.current = trigger;
              setSheet((s) => {
                if (wide && extend && s) {
                  const from = s.verse, to = s.end ?? s.verse;
                  return { ...s, verse: Math.min(from, v.verse), end: Math.max(to, v.verse) > Math.min(from, v.verse) ? Math.max(to, v.verse) : undefined };
                }
                if (wide || !s || s.panel) return { verse: v.verse };
                const from = s.verse, to = s.end ?? s.verse;
                if (v.verse >= from && v.verse <= to) return from === to ? s : { verse: v.verse };
                return { verse: Math.min(from, v.verse), end: Math.max(to, v.verse) };
              });
            };
            const focusVerseActions = (trigger: HTMLElement) => {
              studyVerse(trigger);
              if (!wide) requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".verse-study-action")?.focus({ preventScroll: true }));
            };
            const selected = inRange(v.verse);
            const number = !prefs.hideVerseNumbers && (prefs.wordStudy
              ? <button type="button" className="verse-number" aria-label={`Study verse ${v.verse}`} aria-pressed={selected} onClick={(event) => focusVerseActions(event.currentTarget)}><sup>{v.verse}</sup></button>
              : <sup>{v.verse}</sup>);
            return (
              <Fragment key={v.verse}>
                {headings?.[v.verse]?.map((heading, i) => <h3 className="section-heading" key={i}>{heading}</h3>)}
                <div id={`v${v.verse}`} className={`verse ${hl ? `hl-${hl}` : ""} ${speaking === v.verse ? "speaking" : ""} ${selected ? "picked" : ""} ${route?.verse === v.verse && selected ? "target" : ""} ${arrived === v.verse ? "arrive" : ""} ${prefs.wordStudy ? "word-study" : ""}`}
                  role={prefs.wordStudy ? undefined : "button"} tabIndex={prefs.wordStudy ? undefined : 0} aria-pressed={prefs.wordStudy ? undefined : selected}
                  onPointerDown={prefs.wordStudy && !wide ? (event) => {
                    // With word lookup on, a tap looks up a word, so pressing and holding opens the verse's menu.
                    const el = event.currentTarget;
                    if (holdTimer.current) clearTimeout(holdTimer.current.t);
                    holdTimer.current = { x: event.clientX, y: event.clientY, t: setTimeout(() => {
                      holdTimer.current = null;
                      suppressWordTap.current = true;
                      setTimeout(() => { suppressWordTap.current = false; }, 900);
                      setWordSelection(null);
                      focusVerseActions(el);
                    }, 550) };
                  } : undefined}
                  onPointerMove={prefs.wordStudy && !wide ? (event) => {
                    const h = holdTimer.current;
                    if (h && Math.hypot(event.clientX - h.x, event.clientY - h.y) > 10) { clearTimeout(h.t); holdTimer.current = null; }
                  } : undefined}
                  onPointerUp={prefs.wordStudy && !wide ? () => { if (holdTimer.current) { clearTimeout(holdTimer.current.t); holdTimer.current = null; } } : undefined}
                  onPointerCancel={prefs.wordStudy && !wide ? () => { if (holdTimer.current) { clearTimeout(holdTimer.current.t); holdTimer.current = null; } } : undefined}
                  onContextMenu={!wide && prefs.wordStudy ? (event) => event.preventDefault() : wide ? (event) => {
                    event.preventDefault();
                    verseTrigger.current = event.currentTarget;
                    const range = selected && selection ? { verse: selection.verse, end: selection.end ?? selection.verse } : { verse: v.verse, end: v.verse };
                    setMenu({ x: event.clientX, y: event.clientY, ...range });
                  } : undefined}
                  // Shift-click extends the passage; stop the browser selecting text between the two clicks as well.
                  onMouseDown={prefs.wordStudy ? undefined : (event) => { if (event.shiftKey) event.preventDefault(); }}
                  onClick={prefs.wordStudy ? undefined : (event) => studyVerse(event.currentTarget, event.shiftKey)} onKeyDown={prefs.wordStudy ? undefined : (e) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    focusVerseActions(e.currentTarget);
                  }}>
                  <span className="verse-main">
                  {number}
                  {v.text
                    ? <span className="verse-text"><ReaderWords text={v.text} words={primaryWords} differences={primaryDiff} onWord={onWord(translation, primaryWords)} names={chapterNames?.get(v.verse)} /></span>
                    : <em className="missing">This verse isn't in the {translation} text. Some manuscripts include it, so it's kept as a footnote in many Bibles.</em>}
                  {hasNote && <Tag tone="note">Note</Tag>}
                  </span>
                  {comparedText !== undefined && compareTranslation && (
                    <div className="compare"><strong>{compareTranslation}</strong>{" "}
                      {comparedText
                        ? <ReaderWords text={comparedText} words={parallelWords} differences={parallelDiff} onWord={onWord(compareTranslation, parallelWords)} names={chapterNames?.get(v.verse)} />
                        : <em className="missing">Verse absent in this translation.</em>}
                    </div>
                  )}
                  {compareLoading && <div className="compare compare-waiting" aria-hidden="true"><strong>{compareTranslation}</strong> <span className="compare-skeleton" /></div>}
                  {!compareLoading && deskCols > 1 && compareTranslation && comparedText === undefined && <div className="compare" />}
                  {compare2Translation && (
                    <div className="compare">{compare2?.[v.verse - 1]?.text ?? (compare2 ? <em className="missing">Verse absent in this translation.</em> : "")}</div>
                  )}
                  {showOriginal && (wide ? <OriginalCell words={original?.[v.verse - 1]} hebrew={book <= 39} /> : <div className="compare orig-stack"><strong>{book <= 39 ? "Hebrew" : "Greek"}</strong><OriginalCell words={original?.[v.verse - 1]} hebrew={book <= 39} /></div>)}
                </div>
                {continuous && " "}
              </Fragment>
            );
          })}
          <p className="fine notice">
            {isOnline(translation) ? onlineNotice(translation, book, chapter) : info.notice}
            {info.link && <> <a href={info.link.url} target="_blank" rel="noopener noreferrer">{info.link.label}</a></>}
          </p>
        </div>
      )}

      <p className="chapter-links"><a href={`#${passageWritersHash(book, chapter)}`}>What the Fathers and teachers said on this chapter</a> · <a href={`#book-${bookName(book).toLowerCase().replace(/\s+/g, "")}`}>About {bookName(book)}</a></p>
      <ChapterReadButton book={book} chapter={chapter} />
      <div className="chapter-nav">
        <button type="button" className="btn" onClick={prev} disabled={book === 1 && chapter === 1}>Previous chapter</button>
        <button type="button" className="btn" onClick={next} disabled={book === 66 && chapter === (chapters ?? 22)}>Next chapter</button>
      </div>

      {picker && <Picker book={book} chapter={chapter} verse={route?.verse} onClose={() => setPicker(false)} onPick={(b, c, v) => { setPicker(false); go(b, c, v); }} />}
      {wordSelection && prefs.wordStudy && (
        <ReaderLexicon key={`${book}:${chapter}:${wordSelection.verse}:${wordSelection.translation}:${wordSelection.index}`} book={book} chapter={chapter}
          selection={wordSelection} onClose={closeWord} onStudy={() => { setSheet({ verse: wordSelection.verse, panel: "study" }); closeWord(false); }}
          names={chapterNames?.get(wordSelection.verse)} onOpenName={wide ? openName : undefined} />
      )}
      {showTray && sheet && <VerseActions key={sheet.verse} book={book} chapter={chapter} verse={sheet.verse} end={sheet.end} total={verses?.length ?? sheet.end ?? sheet.verse} quote={quote} translation={translation}
        onEndChange={(end) => setSheet({ ...sheet, end: end > sheet.verse ? end : undefined })}
        onStudy={() => setSheet({ ...sheet, panel: "study" })} onWords={() => setSheet({ ...sheet, panel: "study", tab: "words" })} onRelated={() => setSheet({ ...sheet, panel: "study", tab: "related" })}
        onNote={() => setSheet({ ...sheet, panel: "note" })} onClose={closeTray} onName={openName} />}
      {!wide && verseSheet}
      {menu && <VerseMenu at={menu} book={book} chapter={chapter} translation={translation} onClose={() => { setMenu(null); setQuote(null); }}
        onStudy={() => setSheet({ verse: menu.verse, end: menu.end > menu.verse ? menu.end : undefined })}
        onNote={() => setSheet({ verse: menu.verse, end: menu.end > menu.verse ? menu.end : undefined, panel: "note" })} />}
      {keysHelp && <ShortcutsSheet onClose={() => setKeysHelp(false)} />}
    </div>
    {wide && !nameView && verseSheet}
    {nameView && (wide ? (
      <aside className="study-dock" aria-label={nameView.name}>
        <DockHandle />
        <div className="dock-head"><strong>{nameView.name}</strong><button type="button" className="icon-btn" aria-label={`Close ${nameView.name}`} onClick={() => setNameView(null)}>×</button></div>
        <div className="dock-body"><NameOverview key={`${nameView.kind}-${nameView.id}`} name={nameView} /></div>
      </aside>
    ) : <Sheet title={nameView.name} onClose={() => setNameView(null)} manageFocus><NameOverview name={nameView} onOpen={() => setNameView(null)} /></Sheet>)}
    </div>
  );
}

function MemorizeButton({ book, chapter, verse, end, plain }: { book: number; chapter: number; verse: number; end: number; plain?: boolean }) {
  const on = !!useMemorizing(book, chapter, verse, end);
  return <button type="button" className={plain ? "btn" : "btn small"} aria-pressed={on} onClick={() => toggleMemory(book, chapter, verse, end)}>{on ? "Memorizing" : "Memorize"}</button>;
}
function ChapterReadButton({ book, chapter }: { book: number; chapter: number }) {
  const on = useChapterRead(book, chapter);
  return (
    <p className="chapter-read-btn">
      <button type="button" className={`btn${on ? "" : " primary"}`} aria-pressed={on} onClick={() => toggleChapterRead(book, chapter)}>{on ? "✓ Chapter read" : "Mark chapter read"}</button>
      {" "}<a className="fine" href="#reading">Reading progress</a>
    </p>
  );
}

/** Aa: Deep dive view, kept on this device. While on, searches and tools open as tabs beside the Reader. */
function DeepDiveOption() {
  const deep = useDeepDive();
  return (
    <div className="deep-option">
      <label className="reader-check">
        <input type="checkbox" checked={deep.kept} onChange={(e) => setDeepDiveKept(e.target.checked)} aria-describedby="deep-dive-help" />
        <strong>Deep dive view</strong>
      </label>
      <p id="deep-dive-help" className="fine">Open searches and tools as tabs beside the Reader, so you can swap back and forth.{deep.session && !deep.kept ? " On for this session now; tick to keep it on." : ""}</p>
    </div>
  );
}
