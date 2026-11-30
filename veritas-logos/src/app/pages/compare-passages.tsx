// ---------- Compare Passages ----------
// Several passages you choose, side by side: whole chapters, ranges or single verses, kept in the order you give them.
// Each can be reordered or removed, and any passage linked to one can be read and added. Under them, how they connect,
// kept apart by kind: wording the data matched word for word, recorded cross-references, possible allusions, and your
// own observations. The chosen passages, connections and observations go into a guide together.
// Links: #passages-genesis-3--luke-10-19--acts-28-3-6 (each part is a reader link without "read-").
import { useEffect, useMemo, useState } from "react";
import { chapterCount, getPassage, refOf, translationInfo, verseCount, type TranslationId } from "../../core/bible";
import { newId, type GuideSection } from "../../core/guide";
import { formatSegment, parseReference, bookName } from "../../core/references";
import { LINK_KIND_NAMES, linksBetween, relatedPassages, type LinkKind } from "../../core/related";
import { SaveToGuide } from "../guide-pick";
import { hashForReference, parseReadParts } from "../routes";
import { useData } from "../store";
import { Empty, ErrorNote, Loading, useAsync } from "../ui";
import { useMedia } from "./scholar-ui";

const SEP = "--";
export const passagesHash = (refs: string[]) => `passages${refs.length ? "-" : ""}${refs.map((r) => hashForReference(r)?.slice(5)).filter(Boolean).join(SEP)}`;
function refsFromTail(tail: string): string[] {
  return tail.split(SEP).flatMap((part) => {
    const r = parseReadParts(part);
    return r ? [refOf(r.book, r.chapter, r.verse, r.verseEnd)] : [];
  });
}

/** Checks one typed reference against the Bible's chapters and verses, and gives its standard form. */
async function checkOne(text: string): Promise<{ ok: true; ref: string } | { ok: false; text: string; reason: string }> {
  const segs = parseReference(text);
  if (!segs?.length) return { ok: false, text, reason: "isn't a reference this app recognizes" };
  for (const s of segs) {
    const chapters = await chapterCount(s.book);
    if (s.chapter > chapters || s.chapterEnd > chapters) return { ok: false, text, reason: `${bookName(s.book)} has ${chapters} ${chapters === 1 ? "chapter" : "chapters"}` };
    if (s.verseStart) {
      const verses = await verseCount(s.book, s.chapter);
      if (s.verseStart > verses || (s.verseEnd ?? 0) > verses) return { ok: false, text, reason: `${bookName(s.book)} ${s.chapter} has ${verses} verses` };
    }
  }
  return { ok: true, ref: segs.map((s) => formatSegment(s)).join("; ") };
}

function PassageText({ refText, translation }: { refText: string; translation: TranslationId }) {
  const { data, loading } = useAsync(() => getPassage(translation, refText), [refText, translation]);
  if (loading) return <Loading label={`Loading ${refText}`} />;
  if (!data) return <p className="note warn">{refText} couldn't be read.</p>;
  return (
    <div className="scripture small cmp-text" tabIndex={0} role="region" aria-label={`${refText} text`}>
      {data.parts.map((p, i) => <p key={i}>{data.parts.length > 1 && <strong>{p.label} </strong>}{p.verses.map((v) => <span key={v.verse}><sup>{v.verse}</sup>{v.text || "(not in this translation)"} </span>)}</p>)}
    </div>
  );
}

/** Passages linked to one of yours: read any, tick the ones to add, then add them after it. */
function LinkedPicker({ refText, translation, have, onAdd }: { refText: string; translation: TranslationId; have: string[]; onAdd: (refs: string[]) => void }) {
  const seg = parseReference(refText)?.[0];
  const { data, loading } = useAsync(async () => {
    if (!seg) return [];
    const end = seg.verseStart ? seg.verseEnd ?? seg.verseStart : await verseCount(seg.book, seg.chapter);
    return relatedPassages(seg.book, seg.chapter, seg.verseStart ?? 1, end);
  }, [refText]);
  const [picked, setPicked] = useState<string[]>([]);
  const [reading, setReading] = useState("");
  if (loading) return <Loading label="Finding linked passages" />;
  const list = (data ?? []).filter((x) => !have.includes(x.ref)).slice(0, 10);
  if (!list.length) return <Empty>No other linked passages are recorded for {refText}.</Empty>;
  return (
    <div className="cmp-linked">
      <ul className="related-list">
        {list.map((x) => (
          <li key={x.ref} className="related-row">
            <div className="related-line">
              <label className="check"><input type="checkbox" checked={picked.includes(x.ref)} onChange={(e) => setPicked(e.target.checked ? [...picked, x.ref] : picked.filter((r) => r !== x.ref))} /> {x.ref}</label>
              <span className="shared">{x.label}{x.shared ? `: “${x.shared}”` : ""}</span>
              <button type="button" className="link-btn" aria-expanded={reading === x.ref} onClick={() => setReading(reading === x.ref ? "" : x.ref)}>{reading === x.ref ? "Hide" : "Read"}</button>
            </div>
            {reading === x.ref && <div className="related-preview"><PassageText refText={x.ref} translation={translation} /></div>}
          </li>
        ))}
      </ul>
      <button type="button" className="btn small" disabled={!picked.length} onClick={() => { onAdd(picked); setPicked([]); }}>
        {picked.length ? `Add ${picked.length} to the comparison` : "Tick passages to add them"}
      </button>
    </div>
  );
}

export function ComparePassagesPage({ tail }: { tail?: string }) {
  const { prefs } = useData();
  const translation = prefs.translation;
  const wide = useMedia("(min-width: 1100px)");
  const [refs, setRefs] = useState<string[]>(() => (tail ? refsFromTail(tail) : []));
  const [typed, setTyped] = useState("");
  const [bad, setBad] = useState<{ text: string; reason: string }[]>([]);
  const [chosen, setChosen] = useState<string[]>(refs);
  const noteKey = `vl.compare.notes.${refs.join("|")}`;
  const [notes, setNotes] = useState("");
  useEffect(() => { try { setNotes(sessionStorage.getItem(noteKey) ?? ""); } catch { /* storage off */ } }, [noteKey]);
  const saveNotes = (v: string) => { setNotes(v); try { sessionStorage.setItem(noteKey, v); } catch { /* storage off */ } };
  // The link follows the list, without adding a Back step for each change.
  useEffect(() => { try { history.replaceState(history.state, "", `#${passagesHash(refs)}`); } catch { /* some hosts refuse this */ } }, [refs.join("|")]);
  const setList = (next: string[]) => { setRefs(next); setChosen((c) => [...c.filter((r) => next.includes(r)), ...next.filter((r) => !refs.includes(r))]); };

  const add = async () => {
    const parts = typed.split(/[;\n]+/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return;
    const results = await Promise.all(parts.map(checkOne));
    const good = results.flatMap((r) => (r.ok && !refs.includes(r.ref) ? [r.ref] : []));
    setBad(results.flatMap((r) => (r.ok ? [] : [{ text: r.text, reason: r.reason }])));
    if (good.length) setList([...refs, ...good]);
    setTyped(results.filter((r) => !r.ok).map((r) => (r as { text: string }).text).join("; "));
  };
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= refs.length) return;
    const next = [...refs];
    [next[i], next[j]] = [next[j], next[i]];
    setList(next);
  };
  const remove = (i: number) => setList(refs.filter((_, k) => k !== i));
  const insertAfter = (i: number, more: string[]) => setList([...refs.slice(0, i + 1), ...more.filter((r) => !refs.includes(r)), ...refs.slice(i + 1)]);

  const links = useAsync(() => (refs.length > 1 ? linksBetween(refs) : Promise.resolve([])), [refs.join("|")]);
  const byKind = useMemo(() => {
    const m: Record<LinkKind, NonNullable<typeof links.data>> = { shared: [], xref: [], allusion: [] };
    for (const l of links.data ?? []) m[l.kind].push(l);
    return m;
  }, [links.data]);
  const columns = wide && refs.length > 1 && refs.length <= 3;

  const sections = (): GuideSection[] => {
    const picked = refs.filter((r) => chosen.includes(r));
    const out: GuideSection[] = picked.map((r) => ({ id: newId(), kind: "passage", heading: r, origin: "assembled", ref: r }));
    const kept = (links.data ?? []).filter((l) => chosen.includes(refs[l.a]) && chosen.includes(refs[l.b]));
    if (kept.length) out.push({ id: newId(), kind: "crossrefs", heading: `How ${picked.join(", ")} connect`, origin: "assembled",
      items: kept.map((l) => ({ label: l.kind === "shared" ? "Shared wording" : l.kind === "xref" ? "Recorded cross-reference" : "Possible allusion", ref: l.to, text: ` from ${l.from}${l.shared ? `: “${l.shared}”` : ""}${l.votes && l.kind === "xref" ? ` (OpenBible.info, ${l.votes} votes)` : ""}` })) });
    if (notes.trim()) out.push({ id: newId(), kind: "text", heading: "Observations", origin: "you", body: notes.trim() });
    return out;
  };
  const pickedCount = refs.filter((r) => chosen.includes(r)).length;

  return (
    <div className={`page cmp-page${columns ? " wide-page" : ""}`}>
      <h1 className="page-title">Compare passages</h1>
      <p className="sub">Read passages side by side, see how they're linked, and keep what you find in a guide.</p>
      <form className="cmp-add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <label className="label" htmlFor="cmp-input">Add passages</label>
        <div className="cmp-add-row">
          <input id="cmp-input" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Genesis 3; Luke 10:19; Acts 28:3–6" aria-describedby="cmp-help" />
          <button type="submit" className="btn primary" disabled={!typed.trim()}>Add</button>
        </div>
        <p id="cmp-help" className="fine">Whole chapters, ranges or verses. Separate several with semicolons; they're kept in the order you type them.</p>
        {bad.length > 0 && <ul className="note warn cmp-bad" role="alert">{bad.map((b) => <li key={b.text}>“{b.text}” {b.reason}.</li>)}</ul>}
      </form>

      {!refs.length && <Empty>Add two or more passages to compare them.</Empty>}
      <div className={`cmp-grid${columns ? " cols" : ""}`} style={columns ? { "--n": refs.length } as React.CSSProperties : undefined}>
        {refs.map((r, i) => (
          <article key={r} className="cmp-card" aria-label={r}>
            <header className="cmp-head">
              <label className="check"><input type="checkbox" checked={chosen.includes(r)} onChange={(e) => setChosen(e.target.checked ? [...chosen, r] : chosen.filter((x) => x !== r))} aria-label={`Include ${r} when saving`} /></label>
              <h2><a href={`#${hashForReference(r) ?? "read"}`}>{r}</a></h2>
              <span className="cmp-tools">
                <button type="button" className="icon-btn small" aria-label={`Move ${r} ${columns ? "left" : "up"}`} disabled={i === 0} onClick={() => move(i, -1)}>{columns ? "‹" : "↑"}</button>
                <button type="button" className="icon-btn small" aria-label={`Move ${r} ${columns ? "right" : "down"}`} disabled={i === refs.length - 1} onClick={() => move(i, 1)}>{columns ? "›" : "↓"}</button>
                <button type="button" className="icon-btn small" aria-label={`Remove ${r}`} onClick={() => remove(i)}>×</button>
              </span>
            </header>
            <PassageText refText={r} translation={translation} />
            <details className="study-detail"><summary>Linked passages</summary><LinkedPicker refText={r} translation={translation} have={refs} onAdd={(more) => insertAfter(i, more)} /></details>
          </article>
        ))}
      </div>
      {refs.length > 0 && <p className="fine">{translationInfo(translation).name}. Change the translation in the Reader.</p>}

      {refs.length > 1 && (
        <section className="cmp-evidence" aria-labelledby="cmp-ev">
          <h2 id="cmp-ev">How they connect</h2>
          {links.loading && <Loading label="Looking for links between them" />}
          <ErrorNote error={links.error} />
          {links.data && (["shared", "xref", "allusion"] as LinkKind[]).map((k) => (
            <div key={k}>
              <h3>{LINK_KIND_NAMES[k]}</h3>
              {byKind[k].length ? (
                <ul className="link-list">{byKind[k].slice(0, 30).map((l, n) => (
                  <li key={n}><a href={`#${hashForReference(l.from) ?? "read"}`}>{l.from}</a> → <a href={`#${hashForReference(l.to) ?? "read"}`}>{l.to}</a>
                    <span className="shared">{l.shared ? `“${l.shared}”` : l.votes ? `${l.votes} votes` : ""}</span></li>
                ))}</ul>
              ) : <p className="fine">None recorded between these passages.</p>}
            </div>
          ))}
          <p className="fine">Shared wording and cross-references come from OpenBible.info's cross-references; none of this is AI. A theme the data doesn't record is yours to note below.</p>
          <label className="label" htmlFor="cmp-notes">Your observations</label>
          <textarea id="cmp-notes" className="input" rows={5} value={notes} onChange={(e) => saveNotes(e.target.value)} placeholder="What do these passages share? Where do they differ?" />
        </section>
      )}

      {refs.length > 0 && (
        <div className="cmp-save">
          <SaveToGuide primary what={pickedCount === 1 ? refs.find((r) => chosen.includes(r))! : `${pickedCount} passages`}
            guideTitle={(() => { const picked = refs.filter((r) => chosen.includes(r)); return `Comparing ${picked.slice(0, 3).join(", ")}${picked.length > 3 ? "…" : ""}`; })()}
            label={pickedCount === refs.length ? "Save all to guide" : "Save selected to guide"} disabled={!pickedCount} sections={sections} />
          <span className="fine" role="status"><strong>{pickedCount} of {refs.length} selected.</strong> Saves the ticked passages in this order{refs.length > 1 ? ", the connections between them" : ""}{notes.trim() ? " and your observations" : ""}.</span>
        </div>
      )}
    </div>
  );
}

