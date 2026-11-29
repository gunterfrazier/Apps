import assert from "node:assert/strict";
import { before, test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { setLoader } from "../src/core/data";
import { getVerse } from "../src/core/bible";
import { readingWords } from "../src/core/reader-text";
import { matchName, namesInVerse } from "../src/core/names";

before(() => setLoader(async (p) => JSON.parse(await fs.promises.readFile(path.join("public/data", p), "utf8"))));

const tapped = async (b: number, c: number, v: number) => {
  const names = await namesInVerse(b, c, v);
  const text = await getVerse("BSB", b, c, v);
  return readingWords(text).map((w) => [w.text, matchName(w.text, names)] as const).filter(([, m]) => m.length);
};

test("a name in a verse opens the right person, including other names", async () => {
  const g12 = await tapped(1, 12, 1);
  assert.ok(g12.some(([w, m]) => w === "Abram" && m[0].id === "abram-1"));
  const m2 = await tapped(40, 2, 1);
  assert.ok(m2.some(([w, m]) => w === "Jesus" && m[0].kind === "person"));
  assert.ok(m2.some(([w, m]) => w === "Bethlehem" && m[0].kind === "place"));
  assert.ok(!m2.some(([w]) => w.toLowerCase() === "east"));
});

test("only capitalized words that the index has for the verse are names", async () => {
  const names = await namesInVerse(1, 12, 1);
  assert.deepEqual(matchName("abram", names), []);
  assert.deepEqual(matchName("Moses", names), []);
});
