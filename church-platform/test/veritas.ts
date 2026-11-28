// Checks the Veritas Logos source material for game night (supabase/functions/veritas). Run: deno run --allow-read --allow-env test/veritas.ts
// Tests the Veritas source material against a local copy of the Veritas Logos data (read only).
import { card, inPassage, material, search, passage, unpack } from "../supabase/functions/veritas/material.ts";
// Reads a local copy of the Veritas Logos site (VERITAS_PUBLIC, or ../veritas-logos/public beside this app). Read only.
const ROOT = (Deno.env.get("VERITAS_PUBLIC") || new URL("../../veritas-logos/public/", import.meta.url).pathname).replace(/\/?$/, "/");
try { await Deno.stat(ROOT + "data/figures.json"); } catch { console.log("skipped: no Veritas Logos data at " + ROOT); Deno.exit(0); }
const cache = new Map<string, unknown>();
const load = async (p: string) => { if (!cache.has(p)) cache.set(p, await unpack(await Deno.readTextFile(ROOT + p))); return cache.get(p); };
let n = 0; const ok = (c: boolean, m: string) => { if (!c) throw new Error(m); n++; console.log("ok ", m); };
// Packed files unpack the same as plain ones.
const plain = { a: [1, 2] }, gz = new Response(new Blob([JSON.stringify(plain)]).stream().pipeThrough(new CompressionStream("gzip")));
const b64 = btoa(String.fromCharCode(...new Uint8Array(await gz.arrayBuffer())));
ok(JSON.stringify(await unpack(JSON.stringify(b64))) === JSON.stringify(plain), "a packed file (gzip + base64) unpacks");
ok((await passage(load, "John 3:16")).includes("For God so loved the world"), "John 3:16 from the BSB");
ok((await passage(load, "1 Samuel 17:49")).toLowerCase().includes("stone"), "1 Samuel 17:49");
ok((await passage(load, "Psalm 23:1")).includes("shepherd"), "Psalm (singular) 23:1");
const moses = await search(load, "people", "moses"); ok(moses[0]?.id === "moses-1", `search people: ${moses[0]?.name}`);
const gal = await search(load, "places", "galilee"); ok(gal.length > 0, `search places: ${gal[0]?.name}`);
ok((await search(load, "stories", "")).length >= 30, "stories list");
ok((await search(load, "history", "nicaea")).length > 0, "search church history: Nicaea");
ok((await search(load, "topics", "forgive")).length > 0, "search topics: forgiveness");
const picks = await material(load, { picks: [{ type: "people", id: "moses-1" }, { type: "scriptures", id: "Acts 2:1-4" }, { type: "places", id: gal[0].id }], count: 3 });
ok(picks.cards.length === 3 && picks.cards[0].title === "Moses" && picks.cards[1].text.includes("Pentecost"), "picks come first, as cards");
ok(picks.cards[2].text.includes(":"), "a place card quotes its verses");
for (const lvl of ["kids", "easy", "medium", "hard", "mixed"] as const) {
  const m = await material(load, { sources: ["people", "places", "stories", "timeline", "history", "topics"], level: lvl, count: 12 });
  const types = new Set(m.cards.map((c) => c.type));
  ok(m.cards.length === 12 && types.size >= 5, `${lvl}: 12 cards from ${types.size} sources, ${m.credits.length} credits`);
  ok(m.cards.every((c) => c.text.length <= 900), `${lvl}: cards stay short`);
}
const kids = await material(load, { sources: ["people"], level: "kids", count: 10 }), hard = await material(load, { sources: ["people"], level: "hard", count: 10 });
console.log("  kids people:", kids.cards.map((c) => c.title).join(", ")); console.log("  hard people:", hard.cards.map((c) => c.title).join(", "));
const pv = await load("data/person-verses-all.json") as Record<string, unknown[]>;
const lib = new Set(((await load("family/lessons/lessons.json")) as any).people.filter((x: any) => x.inStories).map((x: any) => x.id));
ok(kids.cards.every((c) => lib.has(c.id)), "kids people are ones the Family Library's stories are about");
ok(hard.cards.every((c) => pv[c.id].length <= 14), "hard people are lesser known (14 or fewer verses)");
const all = await material(load, { sources: ["people", "places", "stories", "timeline", "history", "topics"], count: 30 });
ok(JSON.stringify(all.cards).length < 24000, `30 cards fit in a drafting request (${JSON.stringify(all.cards).length} characters)`);
// The builders' Study pane: who and what a passage names, and one item's card.
const ex3 = await inPassage(load, "Exodus 3:1-10");
ok(ex3.people.some((p) => p.id === "moses-1") && ex3.people.some((p) => p.name === "Jethro"), `Exodus 3:1-10 names Moses and Jethro: ${ex3.people.map((p) => p.name).join(", ")}`);
ok(ex3.places.some((p) => /Horeb|Egypt/.test(p.name)), `and places: ${ex3.places.map((p) => p.name).join(", ")}`);
const lk = await inPassage(load, "Luke 2:1-7"); ok(lk.places.some((p) => p.name === "Bethlehem") && lk.people.some((p) => p.name === "Joseph"), `Luke 2:1-7: ${lk.people.map((p) => p.name).join(", ")}; ${lk.places.map((p) => p.name).join(", ")}`);
const c = await card(load, "people", "moses-1"); ok(c.card?.title === "Moses" && c.credits.length === 1, "one card with its credit");
ok((await inPassage(load, "Not a reference")).people.length === 0, "a bad reference names nobody");
console.log(`\n${n} checks passed`);
