/**
 * People and places named in a verse, for tapping a name in the reader. Uses the verse-by-verse indexes the app
 * already has: every person's verse list (person-verses-all.json, from BibleData) and every place's mentions
 * (study/places.json, from OpenBible). A word is marked only when the index has that person or place in the verse
 * and the word matches their name or another name, so a tap opens the right one rather than a guess.
 */
import { load } from "./data";
import { ensureFigures } from "./people";
import { getFigure } from "./figure-graph";
import type { Figure } from "./figure-types";

export interface PlaceInfo {
  id: string;
  name: string;
  slug: string;
  types: string[];
  mentions: [book: number, chapter: number, verse: number, wording: "named" | "varies" | "context"][];
  candidates: { id: string; name: string; slug: string; point: [number, number] }[];
}
export type NameRef = { kind: "person"; id: string; name: string } | { kind: "place"; id: string; name: string };
export interface VerseNames { people: Figure[]; places: PlaceInfo[] }

const code = (b: number, c: number, v: number) => b * 1e6 + c * 1e3 + v;
let index: Promise<{ people: Map<number, string[]>; places: Map<number, PlaceInfo[]>; placeById: Map<string, PlaceInfo> }> | null = null;

function loadIndex() {
  index ??= Promise.all([
    load<Record<string, number[]>>("person-verses-all.json"),
    load<PlaceInfo[]>("study/places.json"),
    ensureFigures(),
  ]).then(([personVerses, places]) => {
    const people = new Map<number, string[]>();
    for (const [id, deltas] of Object.entries(personVerses)) {
      let cur = 0;
      for (const d of deltas) {
        cur += d;
        const list = people.get(cur);
        if (list) { if (!list.includes(id)) list.push(id); } else people.set(cur, [id]);
      }
    }
    const byVerse = new Map<number, PlaceInfo[]>();
    for (const p of places) {
      for (const [b, c, v] of p.mentions) {
        const k = code(b, c, v);
        const list = byVerse.get(k);
        if (list) { if (!list.includes(p)) list.push(p); } else byVerse.set(k, [p]);
      }
    }
    return { people, places: byVerse, placeById: new Map(places.map((p) => [p.id, p])) };
  });
  return index;
}

/** Everyone and every place the indexes record for a verse, whether or not the verse names them. */
export async function namesInVerse(book: number, chapter: number, verse: number): Promise<VerseNames> {
  const i = await loadIndex();
  const k = code(book, chapter, verse);
  return {
    people: (i.people.get(k) ?? []).flatMap((id) => { const f = getFigure(id); return f && !f.unnamed ? [f] : []; }),
    places: i.places.get(k) ?? [],
  };
}

/** The names in a chapter, verse by verse. */
export async function namesInChapter(book: number, chapter: number, verses: number): Promise<Map<number, VerseNames>> {
  const out = new Map<number, VerseNames>();
  for (let v = 1; v <= verses; v++) {
    const n = await namesInVerse(book, chapter, v);
    if (n.people.length || n.places.length) out.set(v, n);
  }
  return out;
}

export async function getPlace(id: string): Promise<PlaceInfo | undefined> {
  return (await loadIndex()).placeById.get(id);
}

const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/[’']s$/, "").replace(/’/g, "'");
/** The capitalized words of a name and its other names: "Mary Magdalene" gives mary and magdalene. */
function nameTokens(...names: (string | undefined)[]): Set<string> {
  const out = new Set<string>();
  for (const n of names) {
    for (const part of (n ?? "").split(/[,;/]|\bor\b/)) {
      for (const w of part.match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu) ?? []) {
        if (/^\p{Lu}/u.test(w) && w.length > 1) out.add(norm(w));
      }
    }
  }
  return out;
}

/** The people and places a tapped word names. Only capitalized words count, so "east" and "king" don't. */
export function matchName(word: string, names: VerseNames | undefined): NameRef[] {
  if (!names || !/^\p{Lu}/u.test(word)) return [];
  const key = norm(word);
  const out: NameRef[] = [];
  for (const f of names.people) if (nameTokens(f.name, f.altNames).has(key)) out.push({ kind: "person", id: f.id, name: f.name });
  for (const p of names.places) if (nameTokens(p.name).has(key)) out.push({ kind: "place", id: p.id, name: p.name });
  return out;
}

/** A short line telling apart two choices of the same name. */
export function nameHint(ref: NameRef, names: VerseNames | undefined): string {
  if (ref.kind === "person") {
    const f = names?.people.find((p) => p.id === ref.id) ?? getFigure(ref.id);
    return f?.title ? `Person: ${f.title.split(/[.;]/)[0]}` : "Person";
  }
  const p = names?.places.find((x) => x.id === ref.id);
  return p?.types.length ? `Place: ${p.types.join(", ")}` : "Place";
}
