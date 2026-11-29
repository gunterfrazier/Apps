// ---------- The guide builder on a computer: outline, the section you're writing, and research beside it ----------
// From 1,100 px wide, a guide's Edit view becomes three columns:
//   Outline: every section by heading and where it came from. Click to go to it; drag to reorder (or Alt+↑/↓ on it).
//   The sections themselves, as before. The one you're working in is "current": research goes in after it.
//   Research: read a passage and add verses, the cross-references of a passage, or Hebrew and Greek words, each
//     added as a cited section (origin "assembled": checked data, never AI).
// Phones keep the single column.
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { getPassage, type TranslationId } from "../../core/bible";
import { getCrossRefs, searchLexicon, type LexIndexRow } from "../../core/lexicon";
import { newId, ORIGIN_LABEL, shownOrigin, type Guide, type GuideSection, type SectionKind } from "../../core/guide";
import { bookName } from "../../core/references";
import { Empty, Loading, useAsync } from "../ui";

const KIND_LABEL: Record<SectionKind, string> = {
  text: "Notes", passage: "Passage", questions: "Questions", words: "Words", crossrefs: "Related passages", people: "People", views: "Views", structure: "Outline",
};

/* ---------- Outline ---------- */
export function GuideOutline({ guide, current, onPick, onMove, onAdd }: {
  guide: Guide; current: string; onPick: (id: string) => void; onMove: (id: string, to: number) => void; onAdd: (kind: "passage" | "text" | "questions") => void;
}) {
  const [drag, setDrag] = useState<{ id: string; over: number } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const overIndex = (e: DragEvent<HTMLLIElement>, i: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientY > r.top + r.height / 2 ? i + 1 : i;
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, id: string, i: number) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const to = e.key === "ArrowUp" ? i - 1 : i + 2;
    if (to < 0 || to > guide.sections.length) return;
    onMove(id, to);
    requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>(`[data-sec="${id}"]`)?.focus());
  };
  return (
    <nav className="gd-outline" aria-label="Guide outline">
      <p className="gd-title">Outline <span className="fine">{guide.sections.length}</span></p>
      {guide.sections.length === 0 ? <p className="fine">Sections you add show up here.</p> : (
        <ol ref={list} className="gd-list" onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag((d) => (d ? { ...d, over: -1 } : d)); }}>
          {guide.sections.map((s, i) => (
            <li key={s.id} draggable className={`${drag?.id === s.id ? "dragging" : ""} ${drag && drag.over === i ? "drop-before" : ""} ${drag && drag.over === i + 1 && i === guide.sections.length - 1 ? "drop-after" : ""}`}
              onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", s.id); setDrag({ id: s.id, over: -1 }); }}
              onDragOver={(e) => { if (!drag) return; e.preventDefault(); const over = overIndex(e, i); if (over !== drag.over) setDrag({ ...drag, over }); }}
              onDrop={(e) => { e.preventDefault(); if (drag && drag.over >= 0) onMove(drag.id, drag.over); setDrag(null); }}
              onDragEnd={() => setDrag(null)}>
              <button type="button" data-sec={s.id} className={current === s.id ? "on" : ""} aria-current={current === s.id ? "true" : undefined}
                onClick={() => onPick(s.id)} onKeyDown={(e) => onKey(e, s.id, i)} title="Drag to move, or Alt+↑ and Alt+↓">
                <span className={`gd-dot origin-${shownOrigin(s)}`} title={ORIGIN_LABEL[shownOrigin(s)]} aria-hidden="true" />
                <span className="gd-head">{s.heading || "Untitled"}</span>
                <span className="gd-kind">{KIND_LABEL[s.kind]}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="gd-add">
        <button type="button" className="btn small" onClick={() => onAdd("passage")}>+ Passage</button>
        <button type="button" className="btn small" onClick={() => onAdd("text")}>+ Notes</button>
        <button type="button" className="btn small" onClick={() => onAdd("questions")}>+ Questions</button>
      </div>
      <p className="fine gd-legend"><span className="gd-dot origin-quoted" /> Quoted <span className="gd-dot origin-found" /> Found <span className="gd-dot origin-prompt" /> Questions <span className="gd-dot origin-ai" /> AI draft <span className="gd-dot origin-you" /> Yours</p>
    </nav>
  );
}

/* ---------- Research ---------- */
type Tab = "read" | "xref" | "words";
export function ResearchPane({ guide, startRef, currentLabel, onAdd }: {
  guide: Guide; startRef: string; currentLabel: string; onAdd: (s: GuideSection) => void;
}) {
  const [tab, setTab] = useState<Tab>("read");
  const [ref, setRef] = useState(startRef);
  const [typed, setTyped] = useState(startRef);
  useEffect(() => { if (startRef && startRef !== ref) { setRef(startRef); setTyped(startRef); } }, [startRef]);
  return (
    <aside className="gd-research" aria-label="Research">
      <div className="gd-research-head">
        <p className="gd-title">Research</p>
        <p className="fine">Goes in after <b>{currentLabel || "the last section"}</b>.</p>
        <form className="gd-ref" onSubmit={(e) => { e.preventDefault(); setRef(typed.trim()); }}>
          <input className="input" aria-label="Passage" placeholder="A passage, such as John 15:1-8" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <button className="btn small">Open</button>
        </form>
        <div className="tabs" role="tablist" aria-label="Research">
          {([["read", "Read"], ["xref", "Related"], ["words", "Words"]] as const).map(([id, label]) => (
            <button type="button" key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="gd-research-body">
        {tab === "read" && <ReadTab refText={ref} translation={guide.translation} onAdd={onAdd} />}
        {tab === "xref" && <RelatedTab refText={ref} onAdd={onAdd} />}
        {tab === "words" && <WordsTab onAdd={onAdd} />}
      </div>
    </aside>
  );
}

/** The passage, a verse at a time: click a verse, shift-click another to take the range, then add it. */
function ReadTab({ refText, translation, onAdd }: { refText: string; translation: TranslationId; onAdd: (s: GuideSection) => void }) {
  const { data, loading } = useAsync(() => (refText ? getPassage(translation, refText) : Promise.resolve(null)), [refText, translation]);
  const [sel, setSel] = useState<[number, number] | null>(null);
  useEffect(() => setSel(null), [refText, translation]);
  if (!refText) return <Empty>Open a passage above to read it here.</Empty>;
  if (loading) return <Loading label="Loading Scripture" />;
  if (!data) return <p className="note warn">“{refText}” isn't a reference this app can find.</p>;
  const verses = data.parts.flatMap((p) => p.verses);
  const [a, b] = sel ? [Math.min(...sel), Math.max(...sel)] : [-1, -1];
  const label = sel ? verseRange(verses[a], verses[b]) : data.reference;
  return (
    <div>
      <div className="gd-sticky"><button type="button" className="btn small primary" onClick={() => { onAdd({ id: newId(), kind: "passage", heading: label, origin: "assembled", ref: label }); setSel(null); }}>Add {label}</button>
        {sel && <button type="button" className="link-btn" onClick={() => setSel(null)}>Whole passage</button>}</div>
      <p className="fine">Click a verse to pick it; shift-click another for a range.</p>
      <div className="gd-verses scripture small">
        {verses.map((v, i) => (
          <button type="button" key={`${v.book}.${v.chapter}.${v.verse}`} className={`gd-verse ${i >= a && i <= b ? "on" : ""}`} aria-pressed={i >= a && i <= b}
            onClick={(e) => setSel((s) => (e.shiftKey && s ? [s[0], i] : [i, i]))}>
            <sup>{v.chapter}:{v.verse}</sup> {v.text || "(not in this translation)"}
          </button>
        ))}
      </div>
      <p className="fine">{translation}</p>
    </div>
  );
}
const verseRange = (x: { book: number; chapter: number; verse: number }, y: { book: number; chapter: number; verse: number }) =>
  x.chapter === y.chapter
    ? `${bookName(x.book)} ${x.chapter}:${x.verse}${y.verse > x.verse ? `-${y.verse}` : ""}`
    : `${bookName(x.book)} ${x.chapter}:${x.verse}-${y.chapter}:${y.verse}`;

/** Cross-references for the passage's verses, strongest first; tick the ones to add. */
function RelatedTab({ refText, onAdd }: { refText: string; onAdd: (s: GuideSection) => void }) {
  const { data, loading } = useAsync(async () => {
    if (!refText) return null;
    const p = await getPassage("BSB", refText);
    if (!p) return null;
    const verses = p.parts.flatMap((x) => x.verses).slice(0, 12);
    const all = (await Promise.all(verses.map((v) => getCrossRefs(v.book, v.chapter, v.verse, bookName)))).flat();
    const seen = new Set<string>();
    return { reference: p.reference, refs: all.sort((x, y) => y.votes - x.votes).filter((r) => !seen.has(r.ref) && seen.add(r.ref)).slice(0, 30) };
  }, [refText]);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => setPicked([]), [refText]);
  if (!refText) return <Empty>Open a passage above to see related passages.</Empty>;
  if (loading) return <Loading label="Finding related passages" />;
  if (!data?.refs.length) return <Empty>No cross-references found for this passage.</Empty>;
  const add = () => onAdd({ id: newId(), kind: "crossrefs", heading: `Related to ${data.reference}`, origin: "assembled",
    body: "From the Open Bible cross-reference data, strongest connections first.", items: picked.map((r) => ({ ref: r, text: "" })) });
  return (
    <div>
      <div className="gd-sticky"><button type="button" className="btn small primary" disabled={!picked.length} onClick={() => { add(); setPicked([]); }}>Add {picked.length || ""} as a section</button>
        <button type="button" className="link-btn" onClick={() => setPicked(picked.length ? [] : data.refs.slice(0, 8).map((r) => r.ref))}>{picked.length ? "Clear" : "Pick the top 8"}</button></div>
      <ul className="gd-picks">
        {data.refs.map((r) => (
          <li key={r.ref}><label className="reader-check"><input type="checkbox" checked={picked.includes(r.ref)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.ref] : picked.filter((x) => x !== r.ref))} />
            <span>{r.ref}</span><span className="fine">{r.votes} votes</span></label></li>
        ))}
      </ul>
      <p className="fine">Votes are how many readers linked the verses in the Open Bible data.</p>
    </div>
  );
}

/** Hebrew and Greek words from the lexicon; each adds a word study. */
function WordsTab({ onAdd }: { onAdd: (s: GuideSection) => void }) {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const { data, loading } = useAsync(() => searchLexicon(query, 25), [query]);
  const add = (w: LexIndexRow) => onAdd({ id: newId(), kind: "words", heading: `Word study: ${w[2]}`, origin: "assembled", body: "From Strong's dictionary.",
    items: [{ label: `${w[1]} (${w[2]})`, wordId: w[0], text: `${w[0]}: "${w[3]}". Occurs ${w[4].toLocaleString()} times in Scripture.` }] });
  return (
    <div>
      <form className="gd-ref" onSubmit={(e) => { e.preventDefault(); setQuery(q); }}>
        <input className="input" aria-label="Find a word" placeholder="love, agape, G26, chesed" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn small">Find</button>
      </form>
      {!query ? <p className="fine">Search by English, transliteration, the original spelling or a Strong's number.</p>
        : loading ? <Loading label="Searching the lexicon" />
        : !data?.length ? <Empty>No words match.</Empty>
        : <ul className="gd-words">{data.map((w) => (
            <li key={w[0]}><div><b lang={w[0].startsWith("H") ? "he" : "grc"}>{w[1]}</b> <span className="fine">{w[2]} · {w[0]}</span><br /><span>{w[3]}</span> <span className="fine">({w[4].toLocaleString()}×)</span></div>
              <button type="button" className="btn small" onClick={() => add(w)} aria-label={`Add ${w[2]}`}>Add</button></li>
          ))}</ul>}
    </div>
  );
}
