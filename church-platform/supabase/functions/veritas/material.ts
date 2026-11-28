// Source material from Veritas Logos for game night questions: people, places, Bible stories, scripture, the Bible
// timeline, church history and topics. It reads the same public data files the Veritas Logos site uses (packed as
// gzip + base64, or plain JSON) and turns them into short "cards" the drafting AI writes questions from.
// Kept apart from index.ts so it can be tested with local files (test/veritas.ts).

export type Card = { type: string; id: string; title: string; text: string; refs: string[] };
export type Load = (path: string) => Promise<any>;
export const SOURCES = ["people", "places", "stories", "scriptures", "timeline", "history", "topics"] as const;
export type Level = "kids" | "easy" | "medium" | "hard" | "mixed";

/** Every dataset's credit line. Show the ones used wherever their questions appear (DATA-LICENSES.md in Veritas Logos). */
export const CREDITS: Record<string, string> = {
  people: "People: TIPNR by STEPBible.org, based on work at Tyndale House Cambridge (CC BY 4.0), and BibleData by Brady Stephenson (CC BY 4.0)",
  places: "Places: OpenBible.info Bible Geocoding Data (CC BY 4.0)",
  stories: "Stories: the Veritas Logos Family Library",
  scriptures: "Scripture: the Berean Standard Bible (public domain)",
  timeline: "Timeline: BibleData chronology by Brady Stephenson (CC BY 4.0)",
  history: "Church history: events checked against Philip Schaff's History of the Christian Church (public domain)",
  topics: "Topics: Nave's Topical Bible (public domain), BibleData edition (CC BY 4.0)",
};

/** Unpacks a Veritas Logos data file: a JSON string of gzip + base64, or plain JSON. */
export async function unpack(text: string) {
  let v = JSON.parse(text);
  if (typeof v === "string" && v.startsWith("H4sI")) {
    const bytes = Uint8Array.from(atob(v), (c) => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    v = JSON.parse(await new Response(stream).text());
  }
  return v;
}

const clip = (s: unknown, n: number) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, "")}…` : t; };
const shuffle = <T>(a: T[]) => { const o = [...a]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };
const parseList = (v: unknown) => { if (Array.isArray(v)) return v; try { return JSON.parse(String(v || "[]").replace(/'/g, '"')); } catch { return []; } };

// ----- Scripture text (BSB) -----
async function books(load: Load): Promise<string[]> { return (await load("data/books.json")).map((b: { name: string }) => b.name); }
const BOOK_ALIASES: Record<string, string> = { psalm: "Psalms", "song of songs": "Song of Solomon", "song of solomon": "Song of Solomon", revelations: "Revelation" };
/** "1 Samuel 17:4-7" → { book, chapter, from, to }, with the book's index (0 = Genesis). */
export async function parseRef(load: Load, ref: string) {
  const m = String(ref).trim().match(/^((?:[1-3]\s*)?[A-Za-z][A-Za-z ]*?)\s+(\d+)(?::(\d+)(?:\s*[-–]\s*(\d+))?)?/);
  if (!m) return null;
  const names = await books(load), want = (BOOK_ALIASES[m[1].toLowerCase()] || m[1]).toLowerCase().replace(/\s+/g, " ");
  const book = names.findIndex((n) => n.toLowerCase() === want);
  if (book < 0) return null;
  return { book, name: names[book], chapter: +m[2], from: m[3] ? +m[3] : 1, to: m[4] ? +m[4] : m[3] ? +m[3] : 0 };
}
/** The BSB text of a reference, up to max verses. */
export async function passage(load: Load, ref: string, max = 12) {
  const r = await parseRef(load, ref); if (!r) return "";
  const nt = r.book >= 39, bible = await load(`data/bible/BSB-${nt ? "nt" : "ot"}.json`);
  const ch = bible?.[nt ? r.book - 39 : r.book]?.[r.chapter - 1]; if (!ch) return "";
  const to = Math.min(r.to || ch.length, r.from + max - 1, ch.length);
  return ch.slice(r.from - 1, to).map((v: string, i: number) => `${r.from + i} ${v}`).join(" ");
}
async function verseAt(load: Load, b: number, c: number, v: number) {
  const nt = b > 39, bible = await load(`data/bible/BSB-${nt ? "nt" : "ot"}.json`);
  return bible?.[nt ? b - 40 : b - 1]?.[c - 1]?.[v - 1] || "";
}

// ----- How well known: picks people and places a level's players are likely to know -----
const PEOPLE_BAND: Record<Level, [number, number]> = { kids: [60, 1e9], easy: [40, 1e9], medium: [10, 80], hard: [3, 14], mixed: [3, 1e9] };
const PLACE_BAND: Record<Level, [number, number]> = { kids: [30, 1e9], easy: [20, 1e9], medium: [6, 40], hard: [2, 7], mixed: [2, 1e9] };
const TIMELINE_KINDS: Record<Level, string[]> = { kids: ["nt", "event"], easy: ["nt", "event"], medium: ["event", "reign", "nt"], hard: ["judge", "prophet", "reign", "period"], mixed: ["nt", "event", "reign", "judge", "prophet"] };

// ----- Cards, one source at a time -----
async function people(load: Load) {
  const [figs, verses] = await Promise.all([load("data/figures.json"), load("data/person-verses-all.json")]);
  return (figs as any[]).filter((p) => p.id !== "jesus-christ").map((p) => ({ p, n: (verses[p.id] || []).length }));
}
function personCard(p: any): Card {
  const refs = parseList(p.scriptures).map((s: { ref: string }) => s.ref).filter(Boolean).slice(0, 4);
  const facts = parseList(p.facts).map((f: unknown) => typeof f === "string" ? f : (f as { text?: string })?.text).filter(Boolean).slice(0, 3);
  return { type: "people", id: p.id, title: p.name, refs,
    text: clip([p.title, p.bio, p.era ? `Era: ${p.era}.` : "", p.meaning ? `The name means "${p.meaning}".` : "", ...facts].filter(Boolean).join(" "), 650) };
}
async function places(load: Load) { return ((await load("data/study/places.json")) as any[]).map((p) => ({ p, n: (p.mentions || []).length })); }
async function placeCard(load: Load, p: any): Promise<Card> {
  const names = await books(load), picks = (p.mentions || []).slice(0, 3);
  const lines = await Promise.all(picks.map(async ([b, c, v]: number[]) => `${names[b - 1]} ${c}:${v}: ${await verseAt(load, b, c, v)}`));
  return { type: "places", id: p.slug || p.id, title: p.name, refs: picks.map(([b, c, v]: number[]) => `${names[b - 1]} ${c}:${v}`),
    text: clip(`${p.name} (${(p.types || []).join(", ") || "place"}), named in ${(p.mentions || []).length} verses. ${lines.join(" ")}`, 700) };
}
async function stories(load: Load) { return ((await load("family/lessons/lessons.json")).stories || []) as any[]; }
function storyCard(s: any): Card {
  const ed = s.editions?.older || s.editions?.young || Object.values(s.editions || {})[0] || {};
  const quiz = s.activity ? `Example question: ${s.activity.prompt} (${s.activity.options?.[s.activity.answer]})` : "";
  return { type: "stories", id: s.id, title: s.title, refs: [s.reference].filter(Boolean),
    text: clip(`${s.title} (${s.reference}). Scenes: ${(s.scenes || []).join("; ")}. ${(ed.paragraphs || []).join(" ")} ${quiz}`, 750) };
}
async function timeline(load: Load) {
  const t = await load("data/timeline.json");
  const rows = (t.rows || []).filter((r: any) => r.kind !== "life").map((r: any) => ({ kind: r.kind, id: r.id, label: r.label, ref: r.startRef, when: r.estimated ? "about" : "" }));
  const events = (t.events || []).map((e: any, i: number) => ({ kind: "event", id: `e${i}`, label: e.label, ref: e.ref, when: e.bce ? `${e.bce} BC (one reckoning)` : "" }));
  const nt = (t.nt || []).map((e: any, i: number) => ({ kind: "nt", id: `n${i}`, label: e.label, ref: e.ref, when: "" }));
  return [...rows, ...events, ...nt];
}
/** A timeline card holds a few events in order, so In Order and quiz questions can compare them. */
function timelineCard(list: any[], start: number): Card {
  const run = list.slice(start, start + 5);
  return { type: "timeline", id: run.map((r) => r.id).join(","), title: `${run[0]?.label} … ${run.at(-1)?.label}`, refs: run.map((r) => r.ref).filter(Boolean),
    text: clip(`In the order they happened: ${run.map((r, i) => `${i + 1}. ${r.label}${r.ref ? ` (${r.ref})` : ""}`).join("; ")}.`, 700) };
}
async function history(load: Load) { return ((await load("data/scholar/church.json")).events || []) as any[]; }
const historyCard = (e: any): Card => ({ type: "history", id: e.id, title: e.title, refs: e.refs || [],
  text: clip(`${e.title}, ${e.approx ? "about " : ""}${e.y1}${e.y2 ? `–${e.y2}` : ""}. ${e.summary}`, 600) });
async function topicFile(load: Load, letter: string) { try { return await load(`data/topics/${letter}.json`); } catch { return {}; } }
async function topicCard(load: Load, slug: string, t: any): Promise<Card> {
  const items = (t.items || []).slice(0, 6), refs = items.flatMap((i: any) => i.r || []).slice(0, 4);
  const texts = await Promise.all(refs.slice(0, 3).map(async (r: string) => `${r}: ${await passage(load, r, 2)}`));
  return { type: "topics", id: slug, title: t.name, refs, text: clip(`Topic: ${t.name}. ${items.map((i: any) => `${i.t} (${(i.r || []).slice(0, 2).join("; ")})`).join("; ")}. ${texts.join(" ")}`, 750) };
}
async function scriptureCard(load: Load, ref: string): Promise<Card | null> {
  const text = await passage(load, ref, 15); if (!text) return null;
  return { type: "scriptures", id: ref, title: ref, refs: [ref], text: clip(`${ref} (BSB): ${text}`, 900) };
}

// ----- Search, for picking specific items -----
export async function search(load: Load, type: string, q: string) {
  const want = String(q || "").toLowerCase().trim();
  const has = (s: string) => !want || s.toLowerCase().includes(want);
  if (type === "people") return (await people(load)).filter(({ p }) => has(p.name)).sort((a, b) => b.n - a.n).slice(0, 20).map(({ p }) => ({ id: p.id, name: p.name, note: clip(p.title, 90) }));
  if (type === "places") return (await places(load)).filter(({ p }) => has(p.name)).sort((a, b) => b.n - a.n).slice(0, 20).map(({ p, n }) => ({ id: p.slug || p.id, name: p.name, note: `${(p.types || []).join(", ")}, ${n} verses` }));
  if (type === "stories") return (await stories(load)).filter((s) => has(s.title) || has(s.reference || "")).slice(0, 40).map((s) => ({ id: s.id, name: s.title, note: s.reference }));
  if (type === "history") return (await history(load)).filter((e) => has(e.title)).slice(0, 30).map((e) => ({ id: e.id, name: e.title, note: `${e.approx ? "about " : ""}${e.y1}` }));
  if (type === "topics") {
    if (!want) return [];
    const file = await topicFile(load, want[0].match(/[a-z]/) ? want[0] : "0");
    return Object.entries(file).filter(([, t]: any) => has(t.name)).slice(0, 20).map(([slug, t]: any) => ({ id: slug, name: t.name, note: `${(t.items || []).length} entries` }));
  }
  if (type === "timeline") return (await timeline(load)).filter((r) => has(r.label)).slice(0, 30).map((r) => ({ id: r.id, name: r.label, note: r.ref }));
  return [];
}

// ----- The material for one game -----
export type Pick = { type: string; id: string };
/** Cards for a game: the host's own picks first, then random ones from the chosen sources at the level, mixed evenly. */
export async function material(load: Load, { sources = [], picks = [], level = "mixed", count = 8 }: { sources?: string[]; picks?: Pick[]; level?: Level; count?: number }) {
  const n = Math.max(1, Math.min(30, count)), out: Card[] = [], seen = new Set<string>(), used = new Set<string>();
  const add = (c: Card | null) => { if (c && !seen.has(`${c.type}:${c.id}`) && out.length < n) { seen.add(`${c.type}:${c.id}`); out.push(c); used.add(c.type); } };
  for (const p of picks.slice(0, 30)) {
    try {
      if (p.type === "people") { const x = (await people(load)).find(({ p: f }) => f.id === p.id); if (x) add(personCard(x.p)); }
      else if (p.type === "places") { const x = (await places(load)).find(({ p: f }) => (f.slug || f.id) === p.id); if (x) add(await placeCard(load, x.p)); }
      else if (p.type === "stories") { const s = (await stories(load)).find((x) => x.id === p.id); if (s) add(storyCard(s)); }
      else if (p.type === "history") { const e = (await history(load)).find((x) => x.id === p.id); if (e) add(historyCard(e)); }
      else if (p.type === "topics") { const t = (await topicFile(load, p.id[0]))[p.id]; if (t) add(await topicCard(load, p.id, t)); }
      else if (p.type === "scriptures") add(await scriptureCard(load, p.id));
      else if (p.type === "timeline") { const list = await timeline(load), i = list.findIndex((r) => r.id === p.id); if (i >= 0) add(timelineCard(list, Math.max(0, i - 2))); }
    } catch { /* a pick that can't be read is left out */ }
  }
  // The rest at random from the sources, taking turns so no one source crowds out the others.
  const want = sources.filter((s) => (SOURCES as readonly string[]).includes(s) && s !== "scriptures");
  const pools: Record<string, () => Promise<Card[]>> = {
    people: async () => {
      const [lo, hi] = PEOPLE_BAND[level];
      // Kids: people the Family Library's stories are about, so they're ones children meet in Sunday school.
      const known = level === "kids" ? new Set(((await load("family/lessons/lessons.json").catch(() => ({}))).people || []).filter((x: any) => x.inStories).map((x: any) => x.id)) : null;
      return shuffle((await people(load)).filter(({ p, n: c }) => known?.size ? known.has(p.id) && c >= 20 : c >= lo && c <= hi)).slice(0, n).map(({ p }) => personCard(p));
    },
    places: async () => { const [lo, hi] = PLACE_BAND[level]; return Promise.all(shuffle((await places(load)).filter(({ n: c }) => c >= lo && c <= hi)).slice(0, n).map(({ p }) => placeCard(load, p))); },
    stories: async () => shuffle(await stories(load)).slice(0, n).map(storyCard),
    timeline: async () => { const list = (await timeline(load)).filter((r) => TIMELINE_KINDS[level].includes(r.kind)); return shuffle(Array.from({ length: Math.max(1, Math.floor(list.length / 5)) }, (_, i) => i * 5)).slice(0, n).map((s) => timelineCard(list, s)); },
    history: async () => shuffle(await history(load)).slice(0, n).map(historyCard),
    topics: async () => { const letter = "abcdefghijklmnoprstw"[Math.floor(Math.random() * 20)], file = await topicFile(load, letter);
      return Promise.all(shuffle(Object.entries(file)).slice(0, n).map(([slug, t]) => topicCard(load, slug, t))); },
  };
  const lists = await Promise.all(want.map((s) => pools[s]().catch(() => [] as Card[])));
  for (let i = 0; out.length < n && lists.some((l) => l.length); i++) { const l = lists[i % lists.length]; if (l.length) add(l.shift()!); }
  return { cards: out, credits: [...used].map((t) => CREDITS[t]).filter(Boolean) };
}

// ----- Who and what a passage names, for the builders' Study pane -----
let verseIndex: Promise<Map<number, string[]>> | null = null;
/** People by verse: person-verses-all lists each person's verses as book*1e6 + chapter*1e3 + verse, each after the
 *  first as a step from the one before. Built once per warm function. */
function peopleByVerse(load: Load) {
  verseIndex ||= (async () => {
    const all = await load("data/person-verses-all.json") as Record<string, number[]>, map = new Map<number, string[]>();
    for (const [id, steps] of Object.entries(all)) { let v = 0; for (const s of steps) { v += s; const l = map.get(v); if (l) l.push(id); else map.set(v, [id]); } }
    return map;
  })().catch((e) => { verseIndex = null; throw e; });
  return verseIndex;
}
/** The people and places a passage names, best known first. */
export async function inPassage(load: Load, ref: string) {
  const r = await parseRef(load, ref); if (!r) return { people: [], places: [] };
  const b = r.book + 1, from = r.from, to = r.to || 999;
  const inside = (bb: number, c: number, v: number) => bb === b && c === r.chapter && v >= from && v <= to;
  const [byVerse, figs, verses, pl] = await Promise.all([peopleByVerse(load), load("data/figures.json"), load("data/person-verses-all.json"), load("data/study/places.json")]);
  const ids = new Set<string>();
  for (let v = from; v <= Math.min(to, 200); v++) for (const id of byVerse.get(b * 1e6 + r.chapter * 1e3 + v) || []) ids.add(id);
  const byId = new Map((figs as any[]).map((p) => [p.id, p]));
  const people = [...ids].map((id) => byId.get(id)).filter(Boolean).sort((x: any, y: any) => (verses[y.id]?.length || 0) - (verses[x.id]?.length || 0))
    .slice(0, 24).map((p: any) => ({ id: p.id, name: p.name, note: clip(p.title, 90) }));
  const places = (pl as any[]).filter((p) => (p.mentions || []).some(([bb, c, v]: number[]) => inside(bb, c, v))).sort((x, y) => (y.mentions?.length || 0) - (x.mentions?.length || 0))
    .slice(0, 16).map((p) => ({ id: p.slug || p.id, name: p.name, note: (p.types || []).join(", ") }));
  return { people, places };
}
/** One item's card, with its credit line. */
export async function card(load: Load, type: string, id: string) {
  const out = await material(load, { picks: [{ type, id }], count: 1 });
  return { card: out.cards[0] || null, credits: out.credits };
}
