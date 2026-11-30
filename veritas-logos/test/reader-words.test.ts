// Tap a word in the Reader: translations other than the BSB borrow its Strong's tags where the wording lines up.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, test } from "node:test";
import { getVerse } from "../src/core/bible";
import { setLoader } from "../src/core/data";
import { normalizeStrongs } from "../src/core/lexicon";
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
