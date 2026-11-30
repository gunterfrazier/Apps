// Passages related to a verse or passage, each with the relationship it was recorded under: quotations and parallel
// wording (matched wording in OpenBible.info cross-references), cross-references themselves, strongest first, and
// possible allusions between the Testaments. The reader's Related tab lists them; nothing here is AI.
import { refOf } from "./bible";
import { segmentsOverlap } from "./content";
import { getInsights } from "./insights";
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

