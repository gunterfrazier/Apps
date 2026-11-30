// Tap a word in the Reader: translations other than the BSB borrow its Strong's tags where the wording lines up.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, test } from "node:test";
import { getVerse } from "../src/core/bible";
import { setLoader } from "../src/core/data";
import { getLexEntry, mainSense, normalizeStrongs } from "../src/core/lexicon";
import { alignedWordTag, readingWords, stemKey } from "../src/core/reader-text";
import { taggedVerse } from "../src/core/scholar";

before(() => setLoader(async (p) => JSON.parse(await fs.promises.readFile(path.join("public/data", p), "utf8"))));

async function tagOf(t: "BSB" | "KJV" | "ASV", b: number, c: number, v: number, word: string) {
  const words = readingWords(await getVerse(t, b, c, v));
  const i = words.findIndex((w) => w.key === word);
  assert.ok(i >= 0, `${word} isn't in ${t} ${b}:${c}:${v}`);
  const r = alignedWordTag(words, i, await taggedVerse(b, c, v));
  return { id: normalizeStrongs(r.strong) ?? "", loose: r.loose };
}

test("the BSB keeps its own tags", async () => {
  assert.equal((await tagOf("BSB", 43, 3, 16, "loved")).id, "G25");
});

test("the KJV finds the Greek and Hebrew through the BSB's wording", async () => {
  assert.equal((await tagOf("KJV", 43, 3, 16, "loved")).id, "G25");
  assert.equal((await tagOf("KJV", 43, 3, 16, "perish")).id, "G622");
  assert.equal((await tagOf("KJV", 1, 1, 1, "created")).id, "H1254");
  assert.equal((await tagOf("KJV", 23, 53, 5, "healed")).id, "H7495");
});

test("old endings and the divine name match by stem, and say so", async () => {
  const believeth = await tagOf("KJV", 43, 3, 16, "believeth");
  assert.equal(believeth.id, "G4100");
  assert.equal(believeth.loose, true);
  assert.equal((await tagOf("ASV", 19, 23, 1, "jehovah")).id, "H3068");
  assert.equal(stemKey("believeth"), stemKey("believes"));
  assert.equal(stemKey("heaven"), stemKey("heavens"));
  assert.equal(stemKey("is"), "is");
});

test("a word with nothing to line up with stays unmatched", async () => {
  assert.equal((await tagOf("KJV", 43, 3, 16, "begotten")).id, "");
});

// Genesis 16:1, from the reader's own report: the BSB tags phrases ("Now Abram's" = H87, "had not" = H3808,
// "to him, but she had an Egyptian" = H4713), so the small words inside a phrase must not take its tag.
const NIV_GEN_16_1 = "Now Sarai, Abram’s wife, had borne him no children. But she had an Egyptian slave named Hagar;";
async function tagsIn(text: string, b: number, c: number, v: number) {
  const words = readingWords(text), tags = await taggedVerse(b, c, v);
  return Object.fromEntries(words.map((w, i) => [`${w.key}${words.slice(0, i).filter((x) => x.key === w.key).length || ""}`, normalizeStrongs(alignedWordTag(words, i, tags).strong) ?? ""]));
}

test("small words inside a tagged phrase take no Hebrew or Greek word", async () => {
  const niv = await tagsIn(NIV_GEN_16_1, 1, 16, 1);
  assert.equal(niv.now, "");
  assert.equal(niv.had, "");
  assert.equal(niv.him, "");
  assert.equal(niv.she, "");
  assert.equal(niv.egyptian, "H4713");
  assert.equal(niv["abram's"], "H87");
  assert.equal(niv.hagar, "H1904");
  const bsb = await tagsIn(await getVerse("BSB", 1, 16, 1), 1, 16, 1);
  assert.equal(bsb.now, "");
  assert.equal(bsb.had, "");
  assert.equal(bsb.egyptian, "H4713");
});

test("a word in a different place in the verse still matches when it appears once", async () => {
  assert.equal((await tagsIn(NIV_GEN_16_1, 1, 16, 1)).sarai, "H8297");
  assert.equal((await tagOf("KJV", 1, 16, 1, "sarai")).id, "H8297");
});

test("stemming never turns a small word into a match (shall → 'not' in Psalm 23:1)", async () => {
  assert.equal((await tagOf("ASV", 19, 23, 1, "shall")).id, "");
  assert.equal((await tagOf("ASV", 19, 23, 1, "not")).id, "H3808");
});

test("the main sense is the word's own, not a compound listed first", async () => {
  const sense = mainSense(await getLexEntry("H7462"));
  assert.equal(sense?.g, "to pasture");
  assert.equal(mainSense(await getLexEntry("G25"))?.g, (await getLexEntry("G25"))?.m?.[0]?.g);
});
