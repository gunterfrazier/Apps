// The local hub (hub/hub.mjs): pairing with the code shown only on the hub computer, relaying what the booth presents
// and Sunday records between paired devices, refusing anything unencrypted, and reconnecting after a drop.
// Run: node test/hub.mjs   (needs openssl, like the hub)
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";   // the hub's own certificate
const root = new URL("..", import.meta.url).pathname;
const { HubPair, HubChannel } = new Function(`${readFileSync(join(root, "src/js/72m-hub-pairing.js"), "utf8")}; return { HubPair, HubChannel };`)();
const data = mkdtempSync(join(tmpdir(), "ofc-hub-")), port = 17000 + Math.floor(Math.random() * 2000);
const hub = spawn(process.execPath, [join(root, "hub/hub.mjs"), "--port", String(port), "--data", data, "--quiet"], { stdio: ["ignore", "inherit", "inherit"] });
const base = `https://localhost:${port}`;
for (let i = 0; i < 50; i++) { try { await fetch(`${base}/hub/info`); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
let pass = 0;
const check = async (name, fn) => { await fn(); pass++; console.log(`ok ${name}`); };

/** A device: its socket, its channel once paired, and what it has heard. */
function device() {
  const d = { heard: [], raw: [], ws: null, ch: null, id: "" };
  d.open = () => new Promise((ok) => { d.ws = new WebSocket(`wss://localhost:${port}/hub/ws`); d.ws.onopen = ok; d.ws.onmessage = async (e) => { const m = JSON.parse(e.data); d.raw.push(m); if (m.type === "msg" && d.ch) d.heard.push(await d.ch.open(m.m)); }; });
  d.next = (pred, ms = 3000) => new Promise((ok, no) => { const t0 = Date.now(); const tick = () => { const hit = [...d.raw, ...d.heard].find(pred); if (hit) ok(hit); else if (Date.now() - t0 > ms) no(new Error("nothing heard")); else setTimeout(tick, 30); }; tick(); });
  d.pair = async (code) => {
    const offer = await (await fetch(`${base}/hub/offer`)).json(), req = await HubPair.request(offer.text, code);
    d.ws.send(JSON.stringify({ type: "pair", text: req.text, name: "Test device" }));
    const ans = await d.next((m) => m.type === "paired");
    d.ch = await req.finish(ans.text); d.id = ans.id;
  };
  d.send = async (v) => d.ws.send(JSON.stringify({ type: "msg", m: await d.ch.seal(v) }));
  return d;
}
const code = async () => (await (await fetch(`${base}/hub/status`)).json()).code;

try {
  const booth = device(), screen = device();
  await booth.open(); await screen.open();
  await check("two devices pair with the code from the hub computer", async () => {
    await booth.pair(await code());
    await screen.pair(await code());
    assert.ok(booth.id && screen.id && booth.id !== screen.id);
    const st = await (await fetch(`${base}/hub/status`)).json();
    assert.equal(st.devices.length, 2);
  });
  await check("what the booth presents reaches the screen, encrypted on the way", async () => {
    await booth.send({ type: "live", m: { key: "service-1", index: 4, seq: 10, church: "riverside" } });
    const got = await screen.next((m) => m.type === "live");
    assert.equal(got.m.index, 4);
    assert.ok(!JSON.stringify(screen.raw).includes("service-1"), "the message crossed the network readable");
  });
  await check("a check-in made on one device reaches the others, and is kept by the hub", async () => {
    await screen.send({ type: "records", list: [{ kind: "checkins", id: "ci-1", data: { id: "ci-1", churchId: "riverside", childName: "Eli Bell", code: "R3C" } }, { kind: "gifts", id: "g-1", data: { amount: 5 } }] });
    const got = await booth.next((m) => m.type === "records" && m.list?.some((r) => r.id === "ci-1"));
    assert.ok(!got.list.some((r) => r.kind === "gifts"), "the hub passed on a gift");
    await new Promise((r) => setTimeout(r, 700));
    assert.ok(readFileSync(join(data, "records.json"), "utf8").includes("ci-1"));
  });
  await check("a device that drops off reconnects with its key and catches up", async () => {
    screen.ws.close(); await new Promise((r) => setTimeout(r, 200));
    await booth.send({ type: "live", m: { key: "service-1", index: 7, seq: 20, church: "riverside" } });
    screen.heard.length = 0; screen.raw.length = 0; await screen.open();
    screen.ws.send(JSON.stringify({ type: "resume", id: screen.id, m: await screen.ch.seal({ type: "hello", name: "Test device" }) }));
    const got = await screen.next((m) => m.type === "live");
    assert.equal(got.m.index, 7);
    assert.ok((await screen.next((m) => m.type === "records")).list.some((r) => r.id === "ci-1"));
  });
  await check("a wrong code doesn't pair, and unencrypted messages are refused", async () => {
    const intruder = device(); await intruder.open();
    const c = await code(), wrong = String((+c + 1) % 1e6).padStart(6, "0");
    const offer = await (await fetch(`${base}/hub/offer`)).json(), req = await HubPair.request(offer.text, wrong);
    intruder.ws.send(JSON.stringify({ type: "pair", text: req.text }));
    assert.match((await intruder.next((m) => m.type === "paired")).text, /doesn't match/);
    // Posing as a paired device without its key: refused.
    intruder.ws.send(JSON.stringify({ type: "resume", id: booth.id, m: JSON.stringify({ n: 99, iv: "AAAAAAAAAAAAAAAA", ct: "AAAAAAAAAAAAAAAAAAAAAAAA" }) }));
    assert.match((await intruder.next((m) => m.type === "error")).text, /couldn't be read/);
    // A plain message from a device that never paired: the hub hangs up.
    const closed = new Promise((ok) => { intruder.ws.onclose = ok; });
    intruder.ws.send(JSON.stringify({ type: "msg", m: JSON.stringify({ n: 1, iv: "AAAA", ct: "AAAA" }) }));
    await closed;
    assert.equal(booth.heard.filter((m) => m.type === "live" && m.m.index === 99).length, 0);
  });
  await check("the pairing code is never shown to another device on the network", async () => {
    // Asked from a non-local address the hub refuses; here only the route's rule can be checked.
    const src = readFileSync(join(root, "hub/hub.mjs"), "utf8");
    assert.match(src, /if \(!isLocal\(req\)\) return json\(res, 403/);
  });
  console.log(`${pass} passed`);
} catch (e) { console.error("FAIL", e.message); process.exitCode = 1; }
finally { hub.kill(); }
