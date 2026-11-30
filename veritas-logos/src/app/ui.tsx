import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { getPassage, GROUP_NAMES, OFFERED, translationInfo, type TranslationGroup, type TranslationId } from "../core/bible";
import { LENS_IDS, type LensId } from "../core/content";
import { lensName, lensSources, lensSourcesLine, type LensSources, ORIGIN_LABEL, ORIGIN_MEANS, shownOrigin, type GuideSection, type Origin } from "../core/guide";
import { findReferences } from "../core/references";
import { hashForReference } from "./routes";
import { navigate, openPeek, setPref, THEMES, useData, useUi } from "./store";
import { CLAUDE_URL } from "./ai-client";
import { contrastName, setContrast, useContrast } from "./contrast";

// A failed load can be tried again from its error message: the message's button asks every failed load on the page
// to run once more, so pages don't each need their own retry wiring.
const RETRY = "vl-retry";
export function useAsync<T>(fn: () => Promise<T>, deps: readonly unknown[]): { data?: T; error?: Error; loading: boolean } {
  const [s, setS] = useState<{ data?: T; error?: Error; loading: boolean }>({ loading: true });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setS((p) => ({ ...p, loading: true, error: undefined }));
    fn().then(
      (data) => live && setS({ data, loading: false }),
      (error) => live && setS({ error, loading: false }),
    );
    return () => { live = false; };
  }, [...deps, attempt]);
  const failed = Boolean(s.error);
  useEffect(() => {
    if (!failed) return;
    const again = () => setAttempt((n) => n + 1);
    window.addEventListener(RETRY, again);
    window.addEventListener("online", again);
    return () => { window.removeEventListener(RETRY, again); window.removeEventListener("online", again); };
  }, [failed]);
  return s;
}

export const Loading = ({ label = "Loading" }: { label?: string }) => <div className="loading" role="status"><span className="dot" />{label}…</div>;
/** One way to say a load failed, everywhere: what happened, and a button to try again. */
export const ErrorNote = ({ error }: { error?: Error | null }) => {
  if (!error) return null;
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  return (
    <div className="note warn error-note" role="alert">
      <p>{offline ? "You're offline, so this couldn't load. It will try again when you're back online." : "This couldn't load. Check your connection and try again."}</p>
      <button type="button" className="btn small" onClick={() => window.dispatchEvent(new Event(RETRY))}>Try again</button>
    </div>
  );
};

export function RefLink({ refText, children }: { refText: string; children?: ReactNode }) {
  return <button type="button" className="ref" onClick={() => openPeek(refText)}>{children ?? refText}</button>;
}

/** Text with every Scripture reference tappable. */
export function RefText({ text }: { text: string }) {
  const parts = findReferences(text);
  return <>{parts.map((p, i) => (p.ref ? <RefLink key={i} refText={p.ref} /> : <span key={i}>{p.text}</span>))}</>;
}

export const Paras = ({ text }: { text: string }) => <>{text.split(/\n{2,}/).map((p, i) => <p key={i}><RefText text={p} /></p>)}</>;

/** What a section's label rests on: the sources or verses it names. */
export function originBasis(s: GuideSection): string {
  const o = shownOrigin(s);
  if (o === "quoted") {
    const names = [...new Set((s.items ?? []).map((it) => it.label).filter(Boolean))].slice(0, 4);
    if (s.kind === "passage" && s.ref) return `${s.ref}, in the Bible translation chosen for this guide.`;
    if (s.kind === "words") return "Strong's Hebrew and Greek dictionaries, with the occurrence counts in the guide's translation.";
    return names.length ? `Named here: ${names.join("; ")}${(s.items?.length ?? 0) > names.length ? "; and others" : ""}.` : "";
  }
  if (o === "found") {
    const refs = [...new Set((s.items ?? []).map((it) => it.ref).filter(Boolean))];
    return s.kind === "crossrefs" && refs.length ? `${refs.length} ${refs.length === 1 ? "passage" : "passages"}, each linked so you can read it in context.` : "";
  }
  return "";
}

/** A section's source label. Tap it to read what the label means and what the section rests on. */
export function OriginTag({ origin, section }: { origin: Origin; section?: GuideSection }) {
  const o = section ? shownOrigin(section) : shownOrigin({ origin, kind: "text" });
  if (o === "you") return null;
  const basis = section ? originBasis(section) : "";
  return (
    <details className="origin-tag">
      <summary className={`origin origin-${o}`}>{ORIGIN_LABEL[o]}</summary>
      <div className="origin-note"><p>{ORIGIN_MEANS[o]}</p>{basis && <p><strong>Rests on:</strong> {basis}</p>}</div>
    </details>
  );
}

export function Tag({ children, tone }: { children: ReactNode; tone?: string }) {
  return <span className={`tag ${tone ? `tag-${tone}` : ""}`}>{children}</span>;
}

interface SheetEntry { startHref: string; closedByBack: boolean; close: () => void }
const sheetStack: SheetEntry[] = [];
let ignoredPops = 0;
if (typeof window !== "undefined") window.addEventListener("popstate", () => {
  if (ignoredPops > 0) { ignoredPops--; return; }
  const top = sheetStack.at(-1);
  if (!top || location.href !== top.startHref) return;
  top.closedByBack = true;
  top.close();
});

export function Sheet({ title, onClose, children, wide, manageFocus, expandable }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; manageFocus?: boolean; expandable?: boolean }) {
  const titleId = useId();
  // A study sheet can fill the screen on a phone; its title stays the heading either way.
  const [full, setFull] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    let entryClose: (() => void) | null = null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && sheetStack.at(-1)?.close === entryClose) close.current();
      if (event.key !== "Tab" || !manageFocus || !dialog.current) return;
      const controls = Array.from(dialog.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex="0"]'
      )).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
      if (!dialog.current.contains(document.activeElement) || document.activeElement === (event.shiftKey ? controls[0] : controls.at(-1))) {
        event.preventDefault();
        (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
      }
    };
    if (manageFocus) closeButton.current?.focus({ preventScroll: true });
    window.addEventListener("keydown", onKey);
    document.body.classList.add("sheet-open");
    // The phone's Back button closes the sheet instead of leaving the page. Sheets can open from inside a sheet (a
    // guide picker in the study sheet), so Back closes only the top one, and a sheet that closes itself steps back
    // past its own history entry without the sheet under it taking that for Back.
    const entry: SheetEntry = { startHref: location.href, closedByBack: false, close: () => close.current() };
    entryClose = entry.close;
    sheetStack.push(entry);
    try { history.pushState({ sheet: true }, ""); } catch { /* some hosts refuse this */ }
    return () => {
      window.removeEventListener("keydown", onKey);
      sheetStack.splice(sheetStack.indexOf(entry), 1);
      if (!sheetStack.length) document.body.classList.remove("sheet-open");
      if (!entry.closedByBack && location.href === entry.startHref && history.state?.sheet) {
        try { ignoredPops++; history.back(); } catch { ignoredPops = Math.max(0, ignoredPops - 1); }
      }
    };
  }, []);
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className={`sheet ${wide ? "wide" : ""}${full ? " full" : ""}`} ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 id={titleId} className="sheet-title">{title}</h2>
          {expandable && (
            <button type="button" className="icon-btn sheet-expand" aria-pressed={full} aria-label={full ? "Shrink to a sheet" : "Expand to full screen"} title={full ? "Shrink" : "Full screen"} onClick={() => setFull(!full)}>
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={full ? "M4 14h6v6M20 10h-6V4M10 14l-7 7M14 10l7-7" : "M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"} />
              </svg>
            </button>
          )}
          <button ref={closeButton} type="button" className="icon-btn" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

/** Picks a translation, grouped. `localOnly` leaves out the licensed ones, for features that work on the built-in
 * text (search, AI, guides). */
export function TranslationSelect({ value, onChange, id = "translation", label = "Bible translation", allowNone, short, localOnly }: { value: TranslationId | ""; onChange: (v: any) => void; id?: string; label?: string; allowNone?: boolean; short?: boolean; localOnly?: boolean }) {
  const groups = Object.keys(GROUP_NAMES) as TranslationGroup[];
  return (
    <>
      <select id={id} aria-label={label} aria-describedby={localOnly ? `${id}-why` : undefined} value={value} onChange={(e) => onChange(e.target.value)}>
        {allowNone && <option value="">None</option>}
        {groups.map((g) => (
          <optgroup key={g} label={localOnly && g === "online" ? `${GROUP_NAMES[g]} (read in the app only)` : GROUP_NAMES[g]}>
            {OFFERED.filter((t) => t.group === g).map((t) => {
              const off = localOnly && g === "online";
              return <option key={t.id} value={t.id} disabled={off}>{short ? t.id : `${t.id} · ${t.name}`}{off ? " (read only)" : ""}</option>;
            })}
          </optgroup>
        ))}
      </select>
      {localOnly && <p className="fine" id={`${id}-why`}>{OFFERED.filter((t) => t.group === "online").map((t) => t.id).join(", ")}: read in the app only. Their licenses don't allow copying them into guides, handouts or study tools. <a href="#library-about">Compare translations</a></p>}
    </>
  );
}

/** Contrast, from soft to high, for every appearance (contrast.ts). Kept on this device. */
export function ContrastSlider({ id }: { id: string }) {
  const value = useContrast();
  return (
    <div className="contrast-slider">
      <div className="contrast-head"><label className="label" htmlFor={id}>Contrast</label><span className="fine" aria-hidden="true">{contrastName(value)}</span></div>
      <div className="contrast-row">
        <span className="fine" aria-hidden="true">Soft</span>
        <input id={id} type="range" min="0" max="100" step="5" value={value} aria-valuetext={`${value}, ${contrastName(value)}`}
          onChange={(e) => setContrast(Number(e.target.value))} />
        <span className="fine contrast-high" aria-hidden="true">High</span>
      </div>
      {value !== 50 && <button type="button" className="link-btn" onClick={() => setContrast(50)}>Back to standard</button>}
    </div>
  );
}

export function ThemeSelect({ id }: { id: string }) {
  const { prefs } = useData();
  return (
    <select id={id} value={prefs.theme} onChange={(e) => {
      const theme = THEMES.find(([value]) => value === e.target.value);
      if (theme) setPref("theme", theme[0]);
    }}>
      {THEMES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
  );
}

/** The lens picker. Given a passage, it marks the traditions that have indexed sources for it
 *  (historic confessions citing it, or writers in the Writers collection); other lenses get questions only. */
export function LensSelect({ value, onChange, id = "lens", reference }: { value: LensId; onChange: (v: LensId) => void; id?: string; reference?: string }) {
  const { data: sources, loading } = useAsync(() => (reference ? lensSources(reference) : Promise.resolve({})), [reference ?? ""]);
  const has: Partial<Record<LensId, LensSources>> = sources ?? {};
  const marked = !!reference && !loading && sources !== undefined;
  const chosen = value !== "all" ? has[value] : undefined;
  return (
    <>
      <select id={id} aria-label="Theological lens" aria-describedby={marked ? `${id}-sources` : undefined} value={value} onChange={(e) => onChange(e.target.value as LensId)}>
        {LENS_IDS.map((l) => <option key={l} value={l}>{lensName(l)}{marked && has[l] ? " ✓ has sources" : ""}</option>)}
      </select>
      {marked && (
        <p className="fine lens-sources" id={`${id}-sources`}>
          {value === "all"
            ? Object.keys(has).length ? `✓ marks traditions with sources indexed for ${reference}.` : `No tradition has sources indexed for ${reference} yet; lenses add questions only.`
            : chosen ? `${lensName(value)} for ${reference}: ${lensSourcesLine(chosen)}.` : `No ${lensName(value)} sources are indexed for ${reference}, so this lens adds questions only.`}
        </p>
      )}
    </>
  );
}

/** Shows a passage from anywhere in the app. Mounted once at the root. */
export function PassagePeek() {
  const { peek } = useUi();
  const { prefs } = useData();
  const { data, loading } = useAsync(() => (peek ? getPassage(prefs.translation, peek) : Promise.resolve(null)), [peek, prefs.translation]);
  if (!peek) return null;
  const hash = hashForReference(peek);
  return (
    <Sheet title={peek} onClose={() => openPeek(null)}>
      {loading && <Loading />}
      {!loading && !data && <p className="note warn">{peek} isn't a reference this app can find.</p>}
      {data && (
        <>
          <div className="scripture small">
            {data.parts.map((p, i) => (
              <p key={i}>{data.parts.length > 1 && <strong>{p.label} </strong>}{p.verses.map((v) => <span key={v.verse}><sup>{v.verse}</sup>{v.text || "(not in this translation)"} </span>)}</p>
            ))}
          </div>
          <p className="fine">{translationInfo(data?.translation ?? prefs.translation).name}</p>
          {hash && <button type="button" className="btn" onClick={() => { openPeek(null); navigate(hash); }}>Open in reader</button>}
        </>
      )}
    </Sheet>
  );
}

export function Toast() {
  const { toast } = useUi();
  return toast ? <div className="toast" role="status">{toast}</div> : null;
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

/** Renders the lexicon's limited markup (<b>, <i>, newlines) without using raw HTML. */
export function LexText({ text }: { text: string }) {
  const nodes: ReactNode[] = [];
  const re = /<(b|i)>(.*?)<\/\1>/gs;
  let last = 0, m: RegExpExecArray | null, k = 0;
  const pushPlain = (s: string) => {
    s.split("\n").forEach((line, i) => {
      if (i) nodes.push(<br key={`br${k++}`} />);
      if (line) nodes.push(<span key={`t${k++}`}>{line}</span>);
    });
  };
  while ((m = re.exec(text))) {
    pushPlain(text.slice(last, m.index));
    nodes.push(m[1] === "b" ? <strong key={`b${k++}`}>{m[2].replace(/<[^>]+>/g, "")}</strong> : <em key={`i${k++}`}>{m[2].replace(/<[^>]+>/g, "")}</em>);
    last = m.index + m[0].length;
  }
  pushPlain(text.slice(last));
  return <>{nodes}</>;
}

/** Where AI isn't available. On the website it points to the Claude version, which has the AI tools. */
export function NoAiNote({ what }: { what: string }) {
  if (CLAUDE_URL) return <p className="note">{what} come from the AI assistant, which isn't on this website. It's in the <a href={CLAUDE_URL} target="_blank" rel="noopener">Claude version of Veritas Logos</a>, for anyone with a Claude account.</p>;
  return <p className="note">{what} come from the AI assistant, which isn't available in this copy of the app. See Library for how to turn it on.</p>;
}
