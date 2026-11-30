import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { decodeVerseCode, getVerse, refOf, type TranslationId } from "../../core/bible";
import { getConcordance, getLexEntry, mainSense, normalizeStrongs } from "../../core/lexicon";
import { alignedWordTag, readingWords, SMALL_WORDS, yltWordTag, type ReadingWord } from "../../core/reader-text";
import { taggedVerse } from "../../core/scholar";
import { readHash } from "../routes";
import { ErrorNote, LexText, Loading, useAsync } from "../ui";
import { matchName, nameHint, type NameRef, type VerseNames } from "../../core/names";
import { NameOverview } from "./name-overview";

export function ReaderWords({ text, words, differences, onWord, names }: {
  text: string;
  words: ReadingWord[];
  differences?: Set<number>;
  /** The people and places this verse names, so their words get a mark of their own. */
  names?: VerseNames;
  onWord?: (index: number, trigger: HTMLButtonElement) => void;
}) {
  if (!onWord && !differences?.size) return text;
  return (
    <>
      {words.map((word, index) => {
        const content = differences?.has(index) ? <mark className="word-difference">{word.text}</mark> : word.text;
        return (
          <Fragment key={word.start}>
            {text.slice(words[index - 1]?.end ?? 0, word.start)}
            {onWord
              ? <button type="button" className={`reader-word${names && matchName(word.text, names).length ? " is-name" : ""}`} aria-haspopup="dialog" onClick={(e) => onWord(index, e.currentTarget)}>{content}</button>
              : content}
          </Fragment>
        );
      })}
      {text.slice(words.at(-1)?.end ?? 0)}
    </>
  );
}

export interface WordSelection {
  verse: number;
  translation: TranslationId;
  words: ReadingWord[];
  index: number;
  trigger: HTMLButtonElement;
}

function Lemma({ id, book, chapter, verse }: { id: string; book: number; chapter: number; verse: number }) {
  const [showOccurrences, setShowOccurrences] = useState(false);
  const { data: entry, loading } = useAsync(() => getLexEntry(id), [id]);
  const { data: codes, loading: finding } = useAsync(() => showOccurrences ? getConcordance(id) : Promise.resolve(null), [id, showOccurrences]);
  const otherVerses = codes?.filter((code) => code !== book * 1000000 + chapter * 1000 + verse);
  const hebrew = id.startsWith("H");
  const sense = mainSense(entry);

  if (loading) return <Loading label="Loading lexicon" />;
  return (
    <>
      <p className="fine lemma-source">{hebrew ? "Hebrew" : "Greek"} · {id}</p>
      <p className="reader-lemma">
        <strong lang={hebrew ? "he" : "grc"} dir={hebrew ? "rtl" : "ltr"}>{entry?.l ?? sense?.l ?? id}</strong>
        {(entry?.x || sense?.x) && <span> {entry?.x ?? sense?.x}</span>}
      </p>
      {sense?.g && <p><strong>{sense.g}</strong></p>}
      {sense?.t ? <div className="lex-text"><LexText text={sense.t} /></div> : <p>{entry?.s?.trim() || "No definition is available for this tag."}</p>}
      <div className="action-row">
        <button type="button" className="btn small" aria-expanded={showOccurrences} aria-controls="reader-occurrences"
          onClick={() => setShowOccurrences(!showOccurrences)}>Other occurrences</button>
        <a className="btn small" href={`#word-${id.toLowerCase()}`}>Full lexicon and concordance</a>
      </div>
      <div id="reader-occurrences" hidden={!showOccurrences}>
        {finding ? <Loading label="Finding occurrences" /> : otherVerses?.length ? (
          <>
            <p className="fine">{otherVerses.length.toLocaleString()} other {otherVerses.length === 1 ? "verse" : "verses"}</p>
            <ul className="reader-occurrences">
              {otherVerses.slice(0, 8).map((code) => {
                const place = decodeVerseCode(code);
                return <li key={code}><a href={`#${readHash(place)}`}>{refOf(place.book, place.chapter, place.verse)}</a></li>;
              })}
            </ul>
          </>
        ) : <p className="fine">No other verses found for this lemma.</p>}
      </div>
      <p className="fine lemma-source">Definitions from STEP Bible and Open Scriptures.</p>
    </>
  );
}

export function ReaderLexicon({ book, chapter, selection, onClose, onStudy, names, onOpenName }: {
  book: number;
  chapter: number;
  selection: WordSelection;
  onClose: (restoreFocus?: boolean) => void;
  onStudy: () => void;
  names?: VerseNames;
  /** On a computer: open the person or place beside the text instead of in this card. */
  onOpenName?: (name: NameRef) => void;
}) {
  const { verse, words, index, translation, trigger } = selection;
  const panel = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [picked, setPicked] = useState("");
  const { data, loading, error } = useAsync(async () => {
    if (translation === "YLT") {
      const id = await yltWordTag(book, chapter, verse, words, index).catch(() => "");
      if (id) return { id, tags: [], source: "Clear Bible", borrowed: false };
    }
    const [tags, bsb] = await Promise.all([
      taggedVerse(book, chapter, verse),
      translation === "BSB" ? Promise.resolve("") : getVerse("BSB", book, chapter, verse).catch(() => ""),
    ]);
    const bsbWords = readingWords(bsb);
    const sameWording = translation === "BSB" || (bsbWords.length === words.length && bsbWords.every((word, i) => word.key === words[i].key));
    // Only the BSB is tagged word by word. Other translations borrow its tags where the wording lines up
    // (core/reader-text.ts), and say so.
    const { strong } = alignedWordTag(words, index, tags);
    return { id: normalizeStrongs(strong), tags, source: "", borrowed: !sameWording && Boolean(strong) };
  }, [book, chapter, selection]);

  useLayoutEffect(() => {
    const card = panel.current;
    if (!card) return;
    const place = () => {
      const anchor = trigger.getBoundingClientRect();
      const margin = 12;
      const width = card.offsetWidth;
      const left = Math.max(margin, Math.min(anchor.left, window.innerWidth - width - margin));
      const below = window.innerHeight - anchor.bottom - margin;
      const above = anchor.top - margin;
      const openAbove = below < 250 && above > below;
      card.style.left = `${left}px`;
      card.style.top = openAbove ? "auto" : `${anchor.bottom + 4}px`;
      card.style.bottom = openAbove ? `${window.innerHeight - anchor.top + 4}px` : "auto";
      card.style.maxHeight = `${Math.max(100, (openAbove ? above : below) - 4)}px`;
    };
    place();
    card.focus({ preventScroll: true });
    const onScroll = () => {
      const anchor = trigger.getBoundingClientRect();
      if (anchor.bottom <= 0 || anchor.top >= window.innerHeight) close.current(false);
      else place();
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll);
    };
  }, [trigger]);

  useEffect(() => {
    const dismiss = (e: PointerEvent) => {
      if (e.target instanceof Node && !panel.current?.contains(e.target) && !trigger.contains(e.target)) close.current(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [trigger]);

  const id = picked || data?.id;
  const matches = matchName(words[index].text, names);
  // A word that is also a name offers a small choice first: the Hebrew or Greek word, or the person or place.
  const [choice, setChoice] = useState<"" | "word" | NameRef>(matches.length ? "" : "word");
  const pickName = (m: NameRef) => { if (onOpenName) { onOpenName(m); close.current(false); } else setChoice(m); };
  return (
    <section className="reader-lexicon" ref={panel} role="dialog" aria-labelledby="reader-lexicon-title" tabIndex={-1}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== trigger) close.current(false);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        close.current();
      }}>
      <div className="reader-lexicon-head">
        <div><h3 id="reader-lexicon-title">{words[index].text}</h3><p className="fine">{refOf(book, chapter, verse)} · {translation}</p></div>
        <button className="icon-btn" type="button" aria-label="Close word lookup" onClick={() => close.current()}>×</button>
      </div>
      {matches.length > 0 && choice === "" && (
        <div className="name-choice" role="group" aria-label="Open">
          <p className="fine">{words[index].text} is a name here. Open:</p>
          {matches.map((m) => (
            <button type="button" key={`${m.kind}-${m.id}`} className="name-option" onClick={() => pickName(m)}>
              <strong>{m.name}</strong><span className="fine">{nameHint(m, names)}</span>
            </button>
          ))}
          <button type="button" className="name-option" onClick={() => setChoice("word")}><strong>Word study</strong><span className="fine">The {book <= 39 ? "Hebrew" : "Greek"} word and its meaning</span></button>
        </div>
      )}
      {typeof choice === "object" && (
        <>
          {matches.length > 0 && <button type="button" className="link-btn fine" onClick={() => setChoice("")}>‹ Other choices</button>}
          <h4 className="name-title">{choice.name}</h4>
          <NameOverview name={choice} onOpen={() => close.current(false)} />
        </>
      )}
      {choice === "word" && <>
      {matches.length > 0 && <button type="button" className="link-btn fine" onClick={() => setChoice("")}>‹ Other choices</button>}
      {loading && <Loading label="Looking up word" />}
      <ErrorNote error={error} />
      {id && <Lemma key={id} id={id} book={book} chapter={chapter} verse={verse} />}
      {id && !picked && data?.borrowed && <p className="fine">The {translation} isn't tagged word by word, so “{words[index].text}” was matched to the same word in the BSB's tagged wording. Check it against the {book <= 39 ? "Hebrew" : "Greek"} above.</p>}
      {data?.source && <p className="fine">YLT word alignment from <a href="https://github.com/Clear-Bible/Alignments">Clear Bible</a> (CC BY 4.0).</p>}
      {data && !loading && !id && SMALL_WORDS.has(words[index].key.replace(/['’]s$/, "")) && <p>“{words[index].text}” is a small English word with no {book <= 39 ? "Hebrew" : "Greek"} word of its own here: it belongs to the phrase around it. Pick a word in the BSB wording below to see its {book <= 39 ? "Hebrew" : "Greek"}.</p>}
      {data && !loading && !id && !SMALL_WORDS.has(words[index].key.replace(/['’]s$/, "")) && <p>{translation === "BSB" ? `“${words[index].text}” isn't tied to one ${book <= 39 ? "Hebrew" : "Greek"} word here.` : `“${words[index].text}” doesn't line up with a word in the BSB's tagged wording, which is how the ${translation} is matched.`} Pick the word in the BSB wording below.</p>}
      {data && !loading && !data.id && data.tags.some((tag) => normalizeStrongs(tag.strong)) && (
        <div className="reader-tagged">
          <h4>Tagged BSB wording</h4>
          {data.tags.map((tag, i) => {
            const strong = normalizeStrongs(tag.strong);
            return strong
              ? <button type="button" key={i} className="tag-word" aria-pressed={picked === strong} onClick={() => setPicked(strong)}>{tag.text}</button>
              : <Fragment key={i}>{` ${tag.text} `}</Fragment>;
          })}
        </div>
      )}
      </>}
      <button type="button" className="link-btn" onClick={onStudy}>Study this verse</button>
    </section>
  );
}
