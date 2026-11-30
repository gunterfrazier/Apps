// Matching deposits to a bank statement (98ac-bank-match.js) and pairing devices to the local hub (72m-hub-pairing.js).
// Run: node test/books-hub.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (f) => readFileSync(new URL(`../src/js/${f}`, import.meta.url), "utf8");
const cut = (s, from, to) => s.slice(s.indexOf(from), to ? s.indexOf(to, s.indexOf(from)) : undefined);
const bank = read("98ac-bank-match.js");
const matchDeposits = new Function(`const DAY = 864e5; const fromIsoDay = (d) => new Date(d + "T12:00:00Z"); const cents = (n) => Math.round((+n || 0) * 100) / 100;
  ${cut(bank, "function matchDeposits(", "\n/** A bank statement CSV")}; return matchDeposits;`)();
const H = new Function(`${cut(read("72m-hub-pairing.js"), "const HUB_INFO")}; return HubPair;`)();
let pass = 0;
const check = async (name, fn) => { await fn(); pass++; console.log(`ok ${name}`); };

await check("an offering deposit matches its exact amount, online gifts match less fees, and the rest is listed", () => {
  const expected = [{ kind: "offering", date: "2026-11-23", amount: 1520.5, min: 1520.5, label: "Sunday" }, { kind: "online", date: "2026-11-25", amount: 300, min: 282, label: "Online 11/23" }, { kind: "offering", date: "2026-11-30", amount: 99, min: 99, label: "Missing" }];
  const lines = [{ date: "2026-11-24", amount: 1520.5, text: "DEPOSIT" }, { date: "2026-11-26", amount: 290.7, text: "STRIPE PAYOUT" }, { date: "2026-11-26", amount: 12, text: "INTEREST" }, { date: "2026-11-26", amount: -40, text: "FEE" }];
  const r = matchDeposits(lines, expected);
  assert.deepEqual(r.matched.map((m) => [m.expected.label, m.fees]), [["Sunday", 0], ["Online 11/23", 9.3]]);
  assert.deepEqual(r.extra.map((l) => l.text), ["INTEREST"]);
  assert.deepEqual(r.missing.map((e) => e.label), ["Missing"]);
});
await check("a deposit more than five days away isn't matched", () => {
  const r = matchDeposits([{ date: "2026-12-10", amount: 50, text: "" }], [{ kind: "offering", date: "2026-11-30", amount: 50, min: 50, label: "x" }]);
  assert.equal(r.matched.length, 0);
});

const offer = await H.offer();
await check("pairing with the code on the hub's screen gives both sides one key", async () => {
  const req = await H.request(offer.text, offer.code), ans = await H.accept(offer, req.text);
  assert.ok(ans.channel, ans.text);
  const dev = await req.finish(ans.text);
  const msg = await dev.seal({ checkIn: ["Eli"] });
  assert.ok(!msg.includes("Eli"));
  assert.deepEqual(await ans.channel.open(msg), { checkIn: ["Eli"] });
  assert.equal((await dev.open(await ans.channel.seal({ ok: true }))).ok, true);
  await assert.rejects(ans.channel.open(msg), /repeated/);
  const changed = JSON.parse(await dev.seal({ a: 1 })); changed.n = 99;
  await assert.rejects(ans.channel.open(JSON.stringify(changed)), /couldn't be read/);
});
await check("a wrong code doesn't pair, and too many tries ends the code", async () => {
  const o = await H.offer();
  const wrong = String((+o.code + 1) % 1e6).padStart(6, "0");
  for (let i = 0; i < 5; i++) assert.match((await H.accept(o, (await H.request(o.text, wrong)).text)).text, /doesn't match/);
  assert.match((await H.accept(o, (await H.request(o.text, o.code)).text)).text, /Too many tries/);
});
await check("a device won't pair with a fake hub that doesn't know the code", async () => {
  const req = await H.request(offer.text, offer.code), fake = await H.offer();
  const ans = await H.accept({ ...fake, code: "000000", pub: fake.pub }, req.text);
  await assert.rejects(req.finish(ans.text), /doesn't match|isn't the church's hub/);
});
console.log(`${pass} passed`);
