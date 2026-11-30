import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, test } from "node:test";
import { setLoader } from "../src/core/data";
import { relatedPassages } from "../src/core/related";

before(() => setLoader(async (p) => JSON.parse(await fs.promises.readFile(path.join("public/data", p), "utf8"))));

test("related passages: John 3:14–15 leads to the bronze serpent in Numbers 21", async () => {
  const items = await relatedPassages(43, 3, 14, 15);
  const refs = items.map((x) => x.ref);
  assert.ok(refs.some((r) => r.startsWith("Numbers 21:")), refs.join("; "));
  // Labelled, without repeats, and never the passage itself.
  assert.equal(new Set(refs).size, refs.length);
  assert.ok(items.every((x) => ["Quotes", "Quoted in", "Parallel wording", "Cross-reference", "Possible link"].includes(x.label)));
  assert.ok(!refs.some((r) => /^John 3:1[45]\b/.test(r)));
  // Cross-references come strongest first.
  const votes = items.filter((x) => x.label === "Cross-reference").map((x) => x.votes ?? 0);
  assert.deepEqual(votes, [...votes].sort((a, b) => b - a));
});

test("related passages: a single verse with links in both Testaments", async () => {
  const items = await relatedPassages(1, 3, 15, 15);
  assert.ok(items.length > 0);
  assert.ok(items.some((x) => x.ref.startsWith("Revelation") || x.ref.startsWith("Romans") || x.ref.startsWith("Galatians")), items.map((x) => x.ref).join("; "));
});
