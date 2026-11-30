#!/usr/bin/env node
// ---------- Our Faithful local hub: the booth computer as the church's server during an internet outage ----------
// Run on the booth computer:   node hub/hub.mjs            (after `node build.mjs`; Node 20 or newer, nothing to install)
// Options:  --port 7443   --app ../dist/app (the built app)   --data ~/.ourfaithful-hub (certificate and saved records)
//
// What it does:
//  - Listens over HTTPS on the church network, with its own certificate made once with openssl. Devices keep using the
//    app at its usual address (saved on each device for offline use) and connect to the hub from it; opening
//    https://<this computer>:7443/hub once on each device is how its browser learns to trust the certificate. The hub
//    also serves the built app at /app/ for a device that has never opened it.
//  - Pairs devices with a 6-digit code shown only on this computer (https://localhost:7443/app/#hub). Pairing and
//    every message after it use 72m-hub-pairing.js: being on the Wi-Fi alone gives no access.
//  - Relays what the booth presents to every paired screen, and the Sunday records made offline (check-ins, pickups,
//    who was here, attendance, serving) to every paired device, so the kiosk, the roster and the booth agree.
//  - Keeps those records in a file so a restart loses nothing; each device still sends its own to the server when the
//    internet is back (the server sees each record once, by its id).
// It never talks to the internet, and it stores no giving, prayer or contact details.

import { createServer } from "node:https";
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, extname, normalize, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash, webcrypto } from "node:crypto";
import { networkInterfaces, homedir } from "node:os";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const PORT = +arg("port", process.env.HUB_PORT || 7443);
const APP = arg("app", join(here, "..", "dist", "app"));
const DATA = arg("data", join(homedir(), ".ourfaithful-hub"));
const QUIET = process.argv.includes("--quiet");
const log = (...a) => { if (!QUIET) console.log(...a); };

// The pairing and encryption the app uses, loaded from the app's own source so both sides are the same code.
globalThis.crypto ||= webcrypto;
const pairSrc = readFileSync(join(here, "..", "src", "js", "72m-hub-pairing.js"), "utf8");
const { HubPair, HubChannel } = new Function(`${pairSrc}; return { HubPair, HubChannel };`)();

// ----- Certificate -----
mkdirSync(DATA, { recursive: true });
const keyFile = join(DATA, "hub-key.pem"), certFile = join(DATA, "hub-cert.pem");
const lanAddresses = () => Object.values(networkInterfaces()).flat().filter((n) => n && n.family === "IPv4" && !n.internal).map((n) => n.address);
if (!existsSync(keyFile) || !existsSync(certFile)) {
  const san = ["DNS:localhost", "IP:127.0.0.1", ...lanAddresses().map((a) => `IP:${a}`)].join(",");
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-days", "825", "-subj", "/CN=Our Faithful local hub",
      "-addext", `subjectAltName=${san}`, "-keyout", keyFile, "-out", certFile], { stdio: "ignore" });
  } catch {
    console.error("The hub needs a certificate, and openssl wasn't found to make one. Install OpenSSL (it comes with Git for Windows), or put hub-key.pem and hub-cert.pem in", DATA);
    process.exit(1);
  }
}
const fingerprint = createHash("sha256").update(readFileSync(certFile)).digest("hex").slice(0, 16).toUpperCase().replace(/(.{4})/g, "$1 ").trim();

// ----- Saved records -----
const SUNDAY_KINDS = new Set(["checkins", "presence", "attendance", "serving", "eventCheckins"]);
const recFile = join(DATA, "records.json");
let records = {};   // "kind|id" -> { kind, id, data, at, from }
try { records = JSON.parse(readFileSync(recFile, "utf8")); } catch { records = {}; }
let saveTimer = 0;
const saveRecords = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => writeFileSync(recFile, JSON.stringify(records)), 500); };

// ----- Pairing state -----
let offer = null, offerShownAt = 0;
const newOffer = async () => { offer = await HubPair.offer(); offerShownAt = Date.now(); log(`\n  Pairing code: ${offer.code}   (expires in 5 minutes)\n`); return offer; };
const devices = new Map();   // id -> { name, channel, socket, pairedAt, lastSeen }
let lastLive = null;          // the booth's latest presentation state, for screens that join or come back

// ----- A small WebSocket server (RFC 6455: text frames, ping/pong, close), so nothing needs installing -----
function wsAccept(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key) { socket.destroy(); return null; }
  const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const ws = { socket, onmessage: null, onclose: null, closed: false,
    send(text) { if (this.closed) return; const body = Buffer.from(text); const len = body.length; const head = len < 126 ? Buffer.from([0x81, len]) : len < 65536 ? Buffer.from([0x81, 126, len >> 8, len & 255]) : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(len)); return b; })()]); socket.write(Buffer.concat([head, body])); },
    close() { if (!this.closed) { this.closed = true; try { socket.end(Buffer.from([0x88, 0])); } catch {} this.onclose?.(); } } };
  let buf = Buffer.alloc(0), parts = [];
  socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80; let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; } else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (len > 4 * 1024 * 1024) { ws.close(); return; }
      const need = off + (masked ? 4 : 0) + len; if (buf.length < need) return;
      const mask = masked ? buf.subarray(off, off + 4) : null, data = Buffer.from(buf.subarray(off + (masked ? 4 : 0), need));
      if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(need);
      if (op === 0x8) { ws.close(); return; }
      if (op === 0x9) { socket.write(Buffer.concat([Buffer.from([0x8a, data.length]), data])); continue; }
      if (op === 0x1 || op === 0x0) { parts.push(data); if (fin) { const text = Buffer.concat(parts).toString("utf8"); parts = []; ws.onmessage?.(text); } }
    }
  });
  socket.on("close", () => { ws.closed = true; ws.onclose?.(); });
  socket.on("error", () => ws.close());
  return ws;
}

// ----- Messages from devices -----
async function sendTo(dev, value) { if (dev.socket && !dev.socket.closed) dev.socket.send(JSON.stringify({ type: "msg", m: await dev.channel.seal(value) })); }
async function toOthers(fromId, value) { for (const [id, dev] of devices) if (id !== fromId) await sendTo(dev, value).catch(() => {}); }
async function onDeviceMessage(dev, value) {
  dev.lastSeen = Date.now();
  if (value.type === "live") { lastLive = value.m; await toOthers(dev.id, value); }
  else if (value.type === "records") {
    const fresh = (value.list || []).filter((r) => SUNDAY_KINDS.has(r.kind) && r.id && r.data && JSON.stringify(records[`${r.kind}|${r.id}`]?.data) !== JSON.stringify(r.data));
    fresh.forEach((r) => { records[`${r.kind}|${r.id}`] = { kind: r.kind, id: r.id, data: r.data, at: Date.now(), from: dev.id }; });
    if (fresh.length) { saveRecords(); await toOthers(dev.id, { type: "records", list: fresh }); }
  } else if (value.type === "hello") {
    dev.name = String(value.name || dev.name || "Device").slice(0, 60);
    await sendTo(dev, { type: "records", list: Object.values(records) });
    if (lastLive) await sendTo(dev, { type: "live", m: lastLive });
  }
}

function onSocket(ws, fromLocal) {
  let dev = null;
  ws.onmessage = async (text) => {
    let m; try { m = JSON.parse(text); } catch { return ws.close(); }
    try {
      if (m.type === "pair") {
        if (!offer) await newOffer();
        const res = await HubPair.accept(offer, m.text);
        if (!res.channel) { ws.send(JSON.stringify({ type: "paired", text: res.text })); if (/expired|Too many/.test(res.text)) await newOffer(); return; }
        const id = `dev-${webcrypto.randomUUID().slice(0, 8)}`;
        dev = { id, name: String(m.name || "Device").slice(0, 60), channel: res.channel, socket: ws, pairedAt: Date.now(), lastSeen: Date.now() };
        devices.set(id, dev);
        ws.send(JSON.stringify({ type: "paired", text: res.text, id }));
        log(`  Paired: ${dev.name} (${id})`);
        await newOffer();   // each code pairs one device
      } else if (m.type === "msg" && dev) {
        await onDeviceMessage(dev, await dev.channel.open(m.m));
      } else if (m.type === "resume") {
        // A device that was paired before and reconnected: its next sealed message proves it.
        const d = devices.get(m.id); if (!d) { ws.send(JSON.stringify({ type: "unknown" })); return; }
        const first = await d.channel.open(m.m);
        dev = d; dev.socket = ws; await onDeviceMessage(dev, first);
      } else ws.close();
    } catch (e) { ws.send(JSON.stringify({ type: "error", text: e.message })); }
  };
  ws.onclose = () => { if (dev && dev.socket === ws) dev.socket = null; };
}

// ----- HTTP: the app's files, and the hub's own pages -----
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2", ".mp4": "video/mp4", ".webm": "video/webm" };
const isLocal = (req) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
// The app on its usual address (ourfaithfulchurch.com, saved for offline use on each device) talks to the hub across
// origins, so the hub's own routes allow that, including Chrome's check for reaching a device on the local network.
const CORS = { "access-control-allow-origin": "*", "access-control-allow-private-network": "true", "access-control-allow-headers": "content-type" };
const json = (res, code, value) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...CORS }); res.end(JSON.stringify(value)); };

const server = createServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, async (req, res) => {
  const url = new URL(req.url, "https://hub");
  if (req.method === "OPTIONS" && url.pathname.startsWith("/hub/")) { res.writeHead(204, CORS); return res.end(); }
  // Visiting the hub's address once in a browser is how a device learns to trust its certificate.
  if (url.pathname === "/hub" || url.pathname === "/hub/") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Our Faithful local hub</title><body style="font:18px system-ui;padding:24px;max-width:36em"><h1>Our Faithful local hub</h1><p>This device can reach the booth computer. Go back to the app and enter the pairing code.</p><p style="color:#666">Certificate ${fingerprint}</p></body>`); }
  if (url.pathname === "/hub/info") return json(res, 200, { hub: true, fingerprint, local: isLocal(req), addresses: lanAddresses().map((a) => `https://${a}:${PORT}/app/`) });
  if (url.pathname === "/hub/offer") { if (!offer || Date.now() - offerShownAt > 4.5 * 60e3) await newOffer(); return json(res, 200, { text: offer.text }); }
  // The code is shown only on this computer, never to another device on the network.
  if (url.pathname === "/hub/status") {
    if (!isLocal(req)) return json(res, 403, { error: "The pairing code is shown only on the hub computer." });
    if (!offer || Date.now() - offerShownAt > 4.5 * 60e3) await newOffer();
    return json(res, 200, { code: offer.code, expires: offerShownAt + 5 * 60e3, fingerprint, addresses: lanAddresses().map((a) => `https://${a}:${PORT}/app/#hub-join`),
      devices: [...devices.values()].map((d) => ({ id: d.id, name: d.name, online: !!d.socket && !d.socket.closed, pairedAt: d.pairedAt, lastSeen: d.lastSeen })), records: Object.keys(records).length });
  }
  if (url.pathname === "/" ) { res.writeHead(302, { location: "/app/" }); return res.end(); }
  let rel = decodeURIComponent(url.pathname.replace(/^\/app\/?/, "/")); if (rel.endsWith("/")) rel += "index.html";
  const file = normalize(join(APP, rel));
  if (!file.startsWith(normalize(APP)) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404); return res.end("Not found"); }
  res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "cache-control": "no-cache" });
  res.end(readFileSync(file));
});
server.on("upgrade", (req, socket) => {
  if (new URL(req.url, "https://hub").pathname !== "/hub/ws") return socket.destroy();
  const ws = wsAccept(req, socket); if (ws) onSocket(ws, isLocal(req));
});
server.listen(PORT, () => {
  log(`Our Faithful local hub is running.\n  On this computer: https://localhost:${PORT}/app/#hub`);
  lanAddresses().forEach((a) => log(`  On the church network: https://${a}:${PORT}/app/`));
  log(`  Certificate fingerprint: ${fingerprint}`);
  newOffer();
});
export { server };
