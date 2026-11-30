// ---------- Pairing devices to the local hub, and encrypting what they say to it ----------
// During an internet outage the booth computer can act as the church's server on its own Wi-Fi (the local hub, built in
// the booth's desktop app). Kiosks, stage screens and teachers' tablets connect to it there. Being on the church Wi-Fi
// must not be enough to read or send anything, so each device pairs with the hub once, and everything between them is
// encrypted with a key only those two hold. This file is that handshake and the encryption; the hub and its screens
// use it.
//
// Pairing, with the code the hub shows (as six digits and inside a QR code with the hub's address):
//  1. The hub makes a one-time key pair (ECDH, P-256) and shows a 6-digit code. Its offer carries its public key.
//  2. The device makes its own key pair and sends its public key with a proof: an HMAC of both public keys, keyed by
//     the code. Someone on the Wi-Fi who didn't see the screen can't make the proof, so can't pair.
//  3. Both work out the same secret (ECDH), then a session key with HKDF over the secret, salted with the code and
//     both public keys. The hub answers with its own proof, so the device knows it reached the real hub.
//  4. Messages are AES-256-GCM, each with a fresh IV and a counter in the authenticated data, so a message replayed
//     or reordered by someone on the network is refused.
// Codes expire after five minutes and allow five tries, after which the hub makes a new one.

const HUB_INFO = "ofc-hub-v1", HUB_CODE_MINUTES = 5, HUB_TRIES = 5;
const hubTe = new TextEncoder(), hubTd = new TextDecoder();
const hubB64 = (u) => { let s = ""; const a = new Uint8Array(u); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };
const hubUnb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hubJoin = (...parts) => { const n = parts.reduce((t, p) => t + p.length, 0), out = new Uint8Array(n); let o = 0; parts.forEach((p) => { out.set(p, o); o += p.length; }); return out; };
const hubSame = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };
async function hubMac(code, label, ...keys) {
  const k = await crypto.subtle.importKey("raw", hubTe.encode(`${HUB_INFO}|code|${code}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, hubJoin(hubTe.encode(label), ...keys)));
}
async function hubSessionKey(priv, theirPub, code, hubPub, devPub) {
  const pub = await crypto.subtle.importKey("raw", theirPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = await crypto.subtle.deriveBits({ name: "ECDH", public: pub }, priv, 256);
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  const salt = new Uint8Array(await crypto.subtle.digest("SHA-256", hubJoin(hubTe.encode(code), hubPub, devPub)));
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: hubTe.encode(HUB_INFO) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
const hubKeys = async () => { const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]); return { kp, pub: new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)) }; };

/** An encrypted channel between the hub and one device. Each side counts what it sends and what it has received. */
class HubChannel {
  constructor(key, role) { this.key = key; this.role = role; this.sent = 0; this.seen = 0; }
  async seal(value) {
    const n = ++this.sent, iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: hubTe.encode(`${this.role}|${n}`) }, this.key, hubTe.encode(JSON.stringify(value)));
    return JSON.stringify({ n, iv: hubB64(iv), ct: hubB64(ct) });
  }
  async open(text) {
    const m = JSON.parse(text), from = this.role === "hub" ? "device" : "hub";
    if (!(m.n > this.seen)) throw new Error("A message was repeated or out of order, and was refused.");
    let plain;
    try { plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: hubUnb64(m.iv), additionalData: hubTe.encode(`${from}|${m.n}`) }, this.key, hubUnb64(m.ct)); }
    catch { throw new Error("A message couldn't be read: it wasn't from a paired device, or it was changed on the way."); }
    this.seen = m.n;
    return JSON.parse(hubTd.decode(plain));
  }
}

const HubPair = {
  /** The hub: a fresh code and offer to show. offer.text goes in the QR code with the hub's address. */
  async offer() {
    const { kp, pub } = await hubKeys(), code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, "0");
    return { code, kp, pub, made: Date.now(), tries: 0, text: JSON.stringify({ v: 1, hub: hubB64(pub) }) };
  },
  /** The device: answers an offer with the code the person typed. Returns its request and, once the hub answers, a channel. */
  async request(offerText, code) {
    const offer = JSON.parse(offerText), hubPub = hubUnb64(offer.hub), { kp, pub } = await hubKeys();
    const proof = await hubMac(code, "device", hubPub, pub);
    return {
      text: JSON.stringify({ v: 1, device: hubB64(pub), proof: hubB64(proof) }),
      async finish(answerText) {
        const a = JSON.parse(answerText);
        if (a.error) throw new Error(a.error);
        if (!hubSame(hubUnb64(a.proof), await hubMac(code, "hub", hubPub, pub))) throw new Error("That isn't the church's hub. Check the code on its screen.");
        return new HubChannel(await hubSessionKey(kp.privateKey, hubPub, code, hubPub, pub), "device");
      },
    };
  },
  /** The hub: checks a device's request against the code it showed. Returns its answer and, if it matched, a channel. */
  async accept(offer, requestText) {
    if (Date.now() - offer.made > HUB_CODE_MINUTES * 60e3) return { text: JSON.stringify({ error: "That code has expired. The hub is showing a new one." }) };
    if (++offer.tries > HUB_TRIES) return { text: JSON.stringify({ error: "Too many tries with that code. The hub is showing a new one." }) };
    const r = JSON.parse(requestText), devPub = hubUnb64(r.device);
    if (!hubSame(hubUnb64(r.proof), await hubMac(offer.code, "device", offer.pub, devPub))) return { text: JSON.stringify({ error: "That code doesn't match the one on the hub's screen." }) };
    const channel = new HubChannel(await hubSessionKey(offer.kp.privateKey, devPub, offer.code, offer.pub, devPub), "hub");
    return { channel, text: JSON.stringify({ v: 1, proof: hubB64(await hubMac(offer.code, "hub", offer.pub, devPub)) }) };
  },
};
