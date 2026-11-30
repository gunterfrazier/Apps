import { test } from "node:test";
import assert from "node:assert/strict";
import { orderTools, TOOLS, type ToolPrefs } from "../src/app/tools";

const ids = (p: ToolPrefs) => orderTools(p).map((t) => t.id);
const blank: ToolPrefs = { uses: {}, pinned: {}, mode: "used", order: [] };

test("blocks start in the starting order", () => {
  assert.deepEqual(ids(blank), TOOLS.map((t) => t.id));
});

test("most used come first, ties keep the starting order", () => {
  const order = ids({ ...blank, uses: { timeline: 5, lexicon: 2, tree: 2 } });
  assert.deepEqual(order.slice(0, 3), ["timeline", "lexicon", "tree"]);
  assert.equal(order.length, TOOLS.length);
});

test("a pinned block stays at its place whatever the use", () => {
  const order = ids({ ...blank, uses: { timeline: 9, lexicon: 8 }, pinned: { "word-study": 3 } });
  assert.equal(order[3], "word-study");
  assert.deepEqual(order.slice(0, 2), ["timeline", "lexicon"]);
});

test("my order only follows the saved order, with new tools at the end", () => {
  const order = ids({ ...blank, mode: "mine", order: ["tree", "guides"] });
  assert.deepEqual(order.slice(0, 2), ["tree", "guides"]);
  assert.equal(new Set(order).size, TOOLS.length);
});
