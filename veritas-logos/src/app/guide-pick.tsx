// Saving to a study guide from anywhere: a new guide or one you have, a confirmation that names the guide with a link to
// open it, and if this browser won't save, a way to try again with the same choice. The Reader's Add to guide and
// Compare Passages both use it.
import { useRef, useState } from "react";
import type { GuideSection } from "../core/guide";
import { addSectionsToGuide } from "./pages/insights";
import { getData, saveNow, useData } from "./store";
import { Sheet } from "./ui";

export function SaveToGuide({ what, guideTitle, sections, label = "Add to guide", small, primary, disabled }: {
  /** What's being added, as the confirmation says it: "Numbers 21:9", "3 passages". */
  what: string;
  /** The title a new guide gets. */
  guideTitle: string;
  sections: () => GuideSection[];
  label?: string; small?: boolean; primary?: boolean; disabled?: boolean;
}) {
  const { guides, prefs } = useData();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ ok: true; id: string; title: string; created: boolean; already?: boolean } | { ok: false; target: string | null; where: { id: string; title: string; created: boolean } } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const busy = useRef(false);
  const add = (id: string | null) => {
    // One save per choice: a second tap, or a retry after it worked, doesn't add the passage twice.
    if (busy.current) return;
    busy.current = true;
    setTimeout(() => { busy.current = false; }, 600);
    setOpen(false);
    const adding = sections();
    const refs = adding.map((x) => x.ref).filter(Boolean);
    const all = getData().guides;
    const target = id ? all.find((g) => g.id === id) : all.find((g) => g.title === guideTitle && refs.length > 0 && refs.every((r) => g.sections.some((x) => x.ref === r)));
    if (target && refs.length && refs.every((r) => target.sections.some((x) => x.ref === r))) {
      setResult({ ok: true, id: target.id, title: target.title || "Untitled guide", created: false, already: true });
      return;
    }
    const where = addSectionsToGuide(adding, guideTitle, all, id, prefs.translation, prefs.lens, true);
    setResult(saveNow() ? { ok: true, ...where } : { ok: false, target: id, where });
  };
  // The passage is already in the guide on this page; trying again only writes it to the browser.
  const retry = (failed: { where: { id: string; title: string; created: boolean } }) => {
    if (saveNow()) setResult({ ok: true, ...failed.where });
  };
  const targetName = (id: string | null) => (id ? `“${guides.find((g) => g.id === id)?.title || "Untitled guide"}”` : `a new guide, “${guideTitle}”`);
  const recent = [...guides].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")).slice(0, 8);
  return (
    <>
      <button type="button" ref={button} disabled={disabled} className={`btn${small ? " small" : ""}${primary ? " primary" : ""}`} onClick={() => { setResult(null); setOpen(true); }}>{label}</button>
      {result && (
        <p className={`guide-added${result.ok ? "" : " note warn"}`} role="status">
          {result.ok
            ? <>{result.already ? <>{what} is already in “{result.title}”.</> : result.created ? <>Started the guide “{result.title}” with {what}.</> : <>Added {what} to “{result.title}”.</>} <a href={`#guide-${result.id}`}>Open guide</a></>
            : <>Couldn't save {what} to {result.where.created ? `a new guide, “${result.where.title}”` : targetName(result.target)}: this browser's storage is full or turned off. Your choice is kept. <button type="button" className="link-btn" onClick={() => retry(result)}>Try again</button></>}
        </p>
      )}
      {open && (
        <Sheet title={`Add ${what} to a guide`} onClose={() => { setOpen(false); button.current?.focus({ preventScroll: true }); }}>
          <div className="guide-pick">
            <button type="button" className="btn primary" onClick={() => add(null)}>New guide: {guideTitle}</button>
            {recent.length > 0 && <h4>Or add to an existing guide</h4>}
            {recent.map((g) => <button type="button" key={g.id} className="btn" onClick={() => add(g.id)}>{g.title || "Untitled guide"}<span className="fine"> · {g.sections.length} {g.sections.length === 1 ? "section" : "sections"}</span></button>)}
          </div>
        </Sheet>
      )}
    </>
  );
}
