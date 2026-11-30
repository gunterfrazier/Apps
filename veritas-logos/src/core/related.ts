// Passages related to a verse or passage, each with the relationship it was recorded under: quotations and parallel
// wording (matched wording in OpenBible.info cross-references), cross-references themselves, strongest first, and
// possible allusions between the Testaments. The reader's Related tab lists them; nothing here is AI.
import { refOf } from "./bible";
import { segmentsOverlap } from "./content";
import { getInsights, versesIn } from "./insights";
import { getCrossRefs } from "./lexicon";
import { bookName, parseReference } from "./references";

export interface RelatedItem { ref: string; label: string; shared?: string; votes?: number }
export const RELATED_GROUPS: { label: string; title: string; note?: string }[] = [
  { label: "Quotes", title: "This passage quotes" },
  { label: "Quoted in", title: "Quoted in" },
  { label: "Parallel wording", title: "Parallel wording" },
  { label: "Cross-reference", title: "Cross-references", note: "From OpenBible.info, strongest first." },
  { label: "Possible link", title: "Possible allusions or links", note: "Strong cross-references between the Testaments with no matching wording. Treat these as leads to check." },
];
export async function relatedPassages(book: number, chapter: number, verse: number, end: number): Promise<RelatedItem[]> {
  const reference = refOf(book, chapter, verse, end > verse ? end : undefined);
  const own = parseReference(reference) ?? [];
  const overlaps = (ref: string) => (parseReference(ref) ?? []).some((x) => own.some((o) => segmentsOverlap(x, o)));
  const insights = await getInsights(reference);
  const out: RelatedItem[] = [
    ...insights.quotes.map((q) => ({ ref: q.ref, shared: q.shared, label: "Quotes" })),
    ...insights.quotedBy.map((q) => ({ ref: q.ref, shared: q.shared, label: "Quoted in" })),
    ...insights.parallels.map((q) => ({ ref: q.ref, shared: q.shared, label: "Parallel wording" })),
  ];
  const listed = new Set(out.map((x) => x.ref));
  // Cross-references for every verse picked (up to ten), strongest first, without repeats or the passage itself.
  const xrefs = new Map<string, number>();
  for (let v = verse; v <= Math.min(end, verse + 9); v++) {
    for (const x of await getCrossRefs(book, chapter, v, bookName)) xrefs.set(x.ref, Math.max(xrefs.get(x.ref) ?? 0, x.votes));
  }
  [...xrefs].sort((a, b) => b[1] - a[1]).filter(([ref]) => !listed.has(ref) && !overlaps(ref)).slice(0, 12)
    .forEach(([ref, votes]) => { out.push({ ref, votes, label: "Cross-reference" }); listed.add(ref); });
  insights.possibleAllusions.filter((x) => !listed.has(x.ref)).slice(0, 8).forEach((x) => out.push({ ref: x.ref, votes: x.votes, label: "Possible link" }));
  return out;
}


// ---------- Between passages you chose ----------
// For Compare Passages: how each pair of chosen passages is connected, kept apart by the kind of evidence. Shared wording
// is a quotation or parallel the data matched word for word; a recorded cross-reference is OpenBible.info's (with its
// votes); a possible allusion is a strong cross-reference between the Testaments with no shared wording. Your own
// observations are yours and never come from here.
export type LinkKind = "shared" | "xref" | "allusion";
export interface PassageLink { a: number; b: number; kind: LinkKind; from: string; to: string; shared?: string; votes?: number }
export const LINK_KIND_NAMES: Record<LinkKind, string> = { shared: "Shared wording", xref: "Recorded cross-references", allusion: "Possible allusions" };

export async function linksBetween(refs: string[]): Promise<PassageLink[]> {
  const segs = refs.map((r) => parseReference(r) ?? []);
  const lands = (ref: string, j: number) => (parseReference(ref) ?? []).some((x) => segs[j].some((y) => segmentsOverlap(x, y)));
  const out: PassageLink[] = [];
  const seen = new Set<string>();
  const push = (l: PassageLink) => {
    const [x, y] = l.a < l.b ? [l.from, l.to] : [l.to, l.from];
    const key = `${Math.min(l.a, l.b)}-${Math.max(l.a, l.b)}-${l.kind}-${x}-${y}`;
    if (!seen.has(key)) { seen.add(key); out.push(l); }
  };
  for (let i = 0; i < refs.length; i++) {
    if (!segs[i].length) continue;
    const ins = await getInsights(refs[i]);
    const verses = await versesIn(segs[i], 80);
    const xrefs: { from: string; to: string; votes: number }[] = [];
    for (const { b, c, v } of verses) for (const x of await getCrossRefs(b, c, v, bookName)) xrefs.push({ from: refOf(b, c, v), to: x.ref, votes: x.votes });
    for (let j = 0; j < refs.length; j++) {
      if (j === i || !segs[j].length) continue;
      for (const q of [...ins.quotes, ...ins.quotedBy, ...ins.parallels]) if (lands(q.ref, j)) push({ a: i, b: j, kind: "shared", from: refs[i], to: q.ref, shared: q.shared });
      for (const x of xrefs) if (lands(x.to, j)) push({ a: i, b: j, kind: "xref", from: x.from, to: x.to, votes: x.votes });
      // An allusion is a cross-reference without shared wording, so one already listed as a cross-reference isn't repeated.
      const same = (x: string, y: string) => (parseReference(x) ?? []).some((p) => (parseReference(y) ?? []).some((q) => segmentsOverlap(p, q)));
      for (const al of ins.possibleAllusions) if (lands(al.ref, j) && !out.some((l) => l.kind === "xref" && ((l.a === i && same(l.to, al.ref)) || (l.b === i && same(l.from, al.ref))))) push({ a: i, b: j, kind: "allusion", from: refs[i], to: al.ref, votes: al.votes });
    }
  }
  return out.sort((p, q) => (p.kind === q.kind ? (q.votes ?? 0) - (p.votes ?? 0) : ["shared", "xref", "allusion"].indexOf(p.kind) - ["shared", "xref", "allusion"].indexOf(q.kind)));
}
