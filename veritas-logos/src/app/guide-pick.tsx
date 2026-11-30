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
  const [result, setResult] = useState<{ ok: true; id: string; title: string; created: boolean } | { ok: false; target: string | null } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const add = (id: string | null) => {
    setOpen(false);
    const where = addSectionsToGuide(sections(), guideTitle, getData().guides, id, prefs.translation, prefs.lens, true);
    setResult(saveNow() ? { ok: true, ...where } : { ok: false, target: id });
  };
  const recent = [...guides].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")).slice(0, 8);
  return (
    <>
      <button type="button" ref={button} disabled={disabled} className={`btn${small ? " small" : ""}${primary ? " primary" : ""}`} onClick={() => { setResult(null); setOpen(true); }}>{label}</button>
      {result && (
        <p className={`guide-added${result.ok ? "" : " note warn"}`} role="status">
          {result.ok
            ? <>{result.created ? <>Started the guide “{result.title}” with {what}.</> : <>Added {what} to “{result.title}”.</>} <a href={`#guide-${result.id}`}>Open guide</a></>
            : <>Couldn't save {what} to this browser. <button type="button" className="link-btn" onClick={() => add(result.target)}>Try again</button></>}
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
