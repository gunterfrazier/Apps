// Screens that come back on the right slide (72n-screens-reconnect.js, Backend.firstTime in 70-backend.js).
// Run: node test/reconnect.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (f) => readFileSync(new URL(`../src/js/${f}`, import.meta.url), "utf8");
const back = read("70-backend.js"), a = back.indexOf("  firstTime(payload) {"), b = back.indexOf("\n  },", a);
const makeBackend = () => new Function(`return { lastLive: {}, liveSeq: {}, seen: [], ${back.slice(a, b)}\n  } };`)();
const rec = read("72n-screens-reconnect.js"), f0 = rec.indexOf("function followFresh"), f1 = rec.indexOf("\nfunction followKeep");
const fresh = (follow) => new Function("follow", `${rec.slice(f0, f1)}; return followFresh;`)(follow);
let pass = 0;
const check = (name, fn) => { fn(); pass++; console.log(`ok ${name}`); };

check("a beat repeating what a screen already has is dropped before any screen sees it", () => {
  const B = makeBackend();
  assert.equal(B.firstTime({ key: "service-1", seq: 100, _id: "a" }), true);
  assert.equal(B.firstTime({ key: "service-1", seq: 100, beat: true, _id: "b" }), false);
  assert.ok(B.lastLive["service-1"] > 0, "the beat still counts as hearing from the booth");
});
check("a screen that missed a change while offline takes the next beat", () => {
  const B = makeBackend();
  assert.equal(B.firstTime({ key: "service-1", seq: 100, _id: "a" }), true);
  assert.equal(B.firstTime({ key: "service-1", seq: 140, beat: true, _id: "c" }), true);
  assert.equal(B.firstTime({ key: "service-1", seq: 140, beat: true, _id: "d" }), false);
});
check("a reloaded screen (nothing heard yet) takes the first beat", () => {
  assert.equal(makeBackend().firstTime({ key: "service-1", seq: 50, beat: true, _id: "e" }), true);
});
check("a screen never steps back to an older slide that arrives late", () => {
  const follow = { msg: { key: "service-1", seq: 200, index: 7 }, at: 0 }, ok = fresh(follow);
  assert.equal(ok({ key: "service-1", seq: 150, index: 6 }), false);
  assert.equal(ok({ key: "service-1", seq: 200, index: 7 }), false);
  assert.equal(ok({ key: "service-1", seq: 250, index: 8 }), true);
  assert.equal(ok({ key: "service-2", seq: 10, index: 0 }), true, "another plan is always taken");
  assert.equal(ok({ key: "service-1", index: 3 }), true, "an older booth without numbers still works");
});
console.log(`${pass} passed`);
