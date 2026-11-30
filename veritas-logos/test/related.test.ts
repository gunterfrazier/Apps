import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, test } from "node:test";
import { setLoader } from "../src/core/data";
import { linksBetween, relatedPassages } from "../src/core/related";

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

test("links between chosen passages: the serpent passages", async () => {
  const refs = ["Genesis 3", "Luke 10:19", "Acts 28:3–6", "Revelation 20:10"];
  const links = await linksBetween(refs);
  assert.ok(links.length > 0);
  // Every link joins two different passages from the list, and lands where it says.
  for (const l of links) { assert.notEqual(l.a, l.b); assert.ok(l.a < refs.length && l.b < refs.length); }
  assert.ok(links.some((l) => l.kind === "xref" && ((l.a === 1 && l.b === 2) || (l.a === 2 && l.b === 1))), JSON.stringify(links.slice(0, 6)));
  // No repeats of the same connection.
  const keys = links.map((l) => `${Math.min(l.a, l.b)}-${Math.max(l.a, l.b)}-${l.kind}-${[l.from, l.to].sort().join("|")}`);
  assert.equal(new Set(keys).size, keys.length);
  // A possible allusion never repeats a link already listed as a cross-reference.
  const withPsalm = await linksBetween(["Luke 10:19", "Psalm 91:13"]);
  assert.ok(withPsalm.some((l) => l.kind === "xref"));
  assert.ok(!withPsalm.some((l) => l.kind === "allusion"), JSON.stringify(withPsalm));
});
