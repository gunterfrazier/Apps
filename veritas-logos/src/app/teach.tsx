// ---------- Teaching on a second screen ----------
// "Second screen" (in the reader on a computer, and on a guide) opens a window to drag onto a projector or TV. It shows
// Scripture or a guide large and plain, and follows the main window:
//   Reader: the verse (or range) you pick is shown; pick another and it changes.
//   Guide: one section at a time; Previous and Next in the main window (or the arrow keys in either window).
// B blanks the screen. Both windows talk over a BroadcastChannel, so it works with no server. Phones don't show it.
import { useEffect, useState } from "react";
import { getChapter, getPassage, refOf, type TranslationId } from "../core/bible";
import type { GuideSection } from "../core/guide";
import { parseReadParts, readHash } from "./routes";
import { toast, useData } from "./store";
import { useAsync } from "./ui";

type Msg =
  | { type: "verse"; book: number; chapter: number; verse: number; end: number; translation: TranslationId }
  | { type: "guide"; id: string; index: number }
  | { type: "blank"; on: boolean }
  | { type: "at"; index: number; total: number }
  | { type: "step"; by: number }
  | { type: "hello" };
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("vl-teach") : null;
const send = (m: Msg) => channel?.postMessage(m);
let win: Window | null = null;

/** Opens (or brings forward) the teaching window. */
export function openTeach(hash: string) {
  if (win && !win.closed) { win.location.hash = hash; win.focus(); return true; }
  win = window.open(`${location.pathname}${location.search}#${hash}`, "vl-teach", "popup,width=1280,height=720");
  if (!win) { toast("The browser blocked the window. Allow pop-ups for this site, then try again."); return false; }
  return true;
}
export const teachOpen = () => !!win && !win.closed;
export const teachVerse = (m: Omit<Extract<Msg, { type: "verse" }>, "type">) => { if (teachOpen()) send({ type: "verse", ...m }); };
export const teachGuide = (id: string, index: number) => send({ type: "guide", id, index });
export const teachStep = (by: number) => send({ type: "step", by });
export const teachBlank = (on: boolean) => send({ type: "blank", on });

/** The main window's view of the teaching window: where the guide is, and whether it's open. */
export function useTeachState() {
  const [at, setAt] = useState<{ index: number; total: number } | null>(null);
  const [open, setOpen] = useState(teachOpen());
  useEffect(() => {
    const on = (e: MessageEvent<Msg>) => { if (e.data.type === "at") { setAt({ index: e.data.index, total: e.data.total }); setOpen(true); } };
    channel?.addEventListener("message", on);
    const t = setInterval(() => setOpen(teachOpen()), 1000);
    return () => { channel?.removeEventListener("message", on); clearInterval(t); };
  }, []);
  return { at, open };
}

/* ---------- The teaching window itself: #teach-<passage> or #teach-guide-<id> ---------- */
export function TeachScreen({ route }: { route: string }) {
  const guideId = route.startsWith("guide-") ? route.slice(6) : "";
  const [verse, setVerse] = useState<Extract<Msg, { type: "verse" }> | null>(null);
  const [index, setIndex] = useState(0);
  const [blank, setBlank] = useState(false);
  const { guides, prefs } = useData();
  const guide = guides.find((g) => g.id === guideId);
  const total = guide?.sections.length ?? 0;
  useEffect(() => { document.documentElement.classList.add("teaching"); document.title = "Veritas Logos: second screen"; return () => document.documentElement.classList.remove("teaching"); }, []);
  useEffect(() => {
    const on = (e: MessageEvent<Msg>) => {
      const m = e.data;
      if (m.type === "verse") setVerse(m);
      else if (m.type === "guide" && m.id === guideId) setIndex(m.index);
      else if (m.type === "step") setIndex((i) => Math.max(0, Math.min(total - 1, i + m.by)));
      else if (m.type === "blank") setBlank(m.on);
    };
    channel?.addEventListener("message", on);
    return () => channel?.removeEventListener("message", on);
  }, [guideId, total]);
  useEffect(() => { if (guide) send({ type: "at", index, total }); }, [index, total, guide?.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key)) { e.preventDefault(); setIndex((i) => Math.min(total - 1, i + 1)); }
      else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
      else if (e.key === "b" || e.key === "B" || e.key === ".") setBlank((x) => !x);
      else if (e.key === "f" || e.key === "F") document.documentElement.requestFullscreen?.().catch(() => {});
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [total]);
  if (blank) return <div className="teach blank" onDoubleClick={() => setBlank(false)} />;
  if (guideId) return guide
    ? <div className="teach"><TeachSection section={guide.sections[index]} translation={guide.translation} /><p className="teach-foot">{guide.title} · {index + 1} of {total}</p></div>
    : <div className="teach"><p className="teach-wait">This guide isn't on this computer.</p></div>;
  // A passage: whatever the reader picked last, or the passage in the link to start with.
  return <div className="teach"><TeachPassage start={route} picked={verse} translation={prefs.translation} /></div>;
}

function TeachPassage({ start, picked, translation }: { start: string; picked: Extract<Msg, { type: "verse" }> | null; translation: TranslationId }) {
  const { data } = useAsync(async () => {
    if (picked) {
      const lines = await getChapter(picked.translation, picked.book, picked.chapter);
      return { ref: refOf(picked.book, picked.chapter, picked.verse, picked.end > picked.verse ? picked.end : undefined), t: picked.translation,
        verses: lines.filter((l) => l.verse >= picked.verse && l.verse <= picked.end) };
    }
    const r = parseReadParts(start);
    if (!r) return null;
    // A whole chapter is too much for a screen: show its name until a verse is picked.
    if (!r.verse) return { ref: refOf(r.book, r.chapter), t: r.translation ?? translation, verses: [] };
    const lines = await getChapter(r.translation ?? translation, r.book, r.chapter);
    const from = r.verse ?? 1, to = r.verseEnd ?? (r.verse ?? lines.length);
    return { ref: refOf(r.book, r.chapter, r.verse ? from : undefined, r.verse && to > from ? to : undefined), t: r.translation ?? translation,
      verses: lines.filter((l) => l.verse >= from && l.verse <= to) };
  }, [start, picked?.book, picked?.chapter, picked?.verse, picked?.end, picked?.translation, translation]);
  if (!data) return <p className="teach-wait">Pick a verse in the reader to show it here.</p>;
  if (!data.verses.length) return <><h1 className="teach-title">{data.ref}</h1><p className="teach-wait">Pick a verse in the reader to show it here.</p></>;
  const long = data.verses.reduce((n, v) => n + v.text.length, 0) > 600;
  return (
    <>
      <div className={`teach-text${long ? " long" : ""}`}>{data.verses.map((v) => <span key={v.verse}>{data.verses.length > 1 && <sup>{v.verse}</sup>}{v.text} </span>)}</div>
      <p className="teach-ref">{data.ref} <span>{data.t}</span></p>
    </>
  );
}

function TeachSection({ section: s, translation }: { section?: GuideSection; translation: TranslationId }) {
  const { data } = useAsync(async () => (s?.ref ? getPassage(translation, s.ref) : null), [s?.ref, translation]);
  if (!s) return <p className="teach-wait">This guide has no sections yet.</p>;
  return (
    <div className="teach-sec">
      <h1>{s.heading}</h1>
      {data && <div className="teach-text long">{data.parts.flatMap((p) => p.verses).map((v) => <span key={`${v.chapter}.${v.verse}`}><sup>{v.verse}</sup>{v.text} </span>)}</div>}
      {s.body && !s.ref && <p className="teach-body">{s.body}</p>}
      {s.items && s.items.length > 0 && (
        <ol className={`teach-items${s.kind === "questions" ? " numbered" : ""}`}>
          {s.items.slice(0, 8).map((it, i) => <li key={i}>{it.label && <b>{it.label}{it.text || it.ref ? ": " : ""}</b>}{it.ref ?? ""}{it.ref && it.text ? " " : ""}{it.text}</li>)}
        </ol>
      )}
    </div>
  );
}

/** For a button: the link that opens the teaching window on the reader's passage. */
export const teachHashFor = (book: number, chapter: number, verse?: number, end?: number) => `teach-${readHash({ book, chapter, verse, verseEnd: end }).slice(5)}`;
