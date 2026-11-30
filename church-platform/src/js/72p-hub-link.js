// ---------- Connecting to the local hub ----------
// The booth computer can run the local hub (hub/hub.mjs) during an internet outage. Devices keep using the app as
// they always do (saved on each device for offline use) and connect to the hub over the church network:
//  - #hub, on the booth computer: whether the hub is running, its 6-digit pairing code and a QR code for the other
//    devices, and the devices paired so far. The code comes only from the hub on this same computer.
//  - #hub-join, on any device: the hub's address (from the QR code, or typed) and the code. Pairing is the handshake in
//    72m-hub-pairing.js; the device keeps its key (the browser won't hand it out) to reconnect after a reload.
//  - Once paired, what the booth presents goes to every paired screen through the hub, and Sunday records made offline
//    (check-ins, pickups, who was here, attendance, serving) go to every paired device. Every message is encrypted;
//    the hub refuses anything else.
//  - When the internet is back, each device sends its own changes to the server as usual (70-backend.js), so records
//    that came through the hub reach the server once, by their id.

const HUB_ADDR_KEY = "ofc-hub-addr", HUB_KINDS = ["checkins", "presence", "attendance", "serving", "eventCheckins"];
const HubLink = {
  addr: (() => { try { return localStorage.getItem(HUB_ADDR_KEY) || ""; } catch { return ""; } })(),
  ws: null, channel: null, id: "", status: "off", error: "", sent: new Map(), bc: null, retry: 0,
  base() { return this.addr ? `https://${this.addr}` : ""; },
  setAddr(a) { this.addr = String(a || "").trim().replace(/^https?:\/\//, "").replace(/\/.*$/, ""); try { localStorage.setItem(HUB_ADDR_KEY, this.addr); } catch {} },
};
const hubStoreKey = () => `hub:${HubLink.addr}`;

/** Opens the socket and runs `first` once it's open. */
function hubSocket(first) {
  try { HubLink.ws?.close(); } catch {}
  const ws = new WebSocket(`wss://${HubLink.addr}/hub/ws`);
  HubLink.ws = ws; HubLink.status = "connecting";
  ws.onopen = () => first(ws);
  ws.onclose = () => { if (HubLink.ws !== ws) return; HubLink.status = HubLink.channel ? "lost" : "off"; render(); if (HubLink.channel) { clearTimeout(HubLink.retry); HubLink.retry = setTimeout(hubResume, 4000); } };
  ws.onerror = () => { HubLink.error = `Can't reach the hub at ${HubLink.addr}. Is it running, and has this device opened ${HubLink.base()}/hub once?`; };
  ws.onmessage = (e) => hubHeard(e.data).catch((err) => console.warn("hub", err));
  return ws;
}
async function hubSave() {
  if (!HubLink.channel) return;
  const c = HubLink.channel;
  await vaultPut(hubStoreKey(), { id: HubLink.id, key: c.key, sent: c.sent, seen: c.seen, at: new Date().toISOString() }).catch(() => {});
}
async function hubSend(value) {
  if (!HubLink.channel || HubLink.ws?.readyState !== 1) return false;
  HubLink.ws.send(JSON.stringify({ type: "msg", m: await HubLink.channel.seal(value) }));
  hubSave();
  return true;
}
const hubName = () => thisDevice()?.name || `${S.me()?.name || "Someone"}'s ${/mobile/i.test(navigator.userAgent) ? "phone" : "computer"}`;

async function hubPairNow(code) {
  const offer = await (await fetch(`${HubLink.base()}/hub/offer`)).json();
  const req = await HubPair.request(offer.text, code);
  return new Promise((ok, no) => {
    hubSocket((ws) => ws.send(JSON.stringify({ type: "pair", text: req.text, name: hubName() })));
    HubLink.pending = async (m) => {
      if (m.type !== "paired") return;
      HubLink.pending = null;
      try {
        HubLink.channel = await req.finish(m.text); HubLink.id = m.id; HubLink.status = "on"; HubLink.error = "";
        await hubSave(); await hubSend({ type: "hello", name: hubName() }); ok();
      } catch (e) { HubLink.status = "off"; no(e); }
    };
  });
}
/** Reconnects with the key this device kept, after a reload or a dropped connection. */
async function hubResume() {
  if (!HubLink.addr || !vaultSupported()) return;
  const kept = await vaultGet(hubStoreKey()).catch(() => null); if (!kept) return;
  const ch = new HubChannel(kept.key, "device"); ch.sent = kept.sent || 0; ch.seen = kept.seen || 0;
  Object.assign(HubLink, { channel: ch, id: kept.id });
  hubSocket(async (ws) => { ws.send(JSON.stringify({ type: "resume", id: kept.id, m: await ch.seal({ type: "hello", name: hubName() }) })); hubSave(); HubLink.status = "on"; render(); });
}
async function hubHeard(text) {
  const m = JSON.parse(text);
  if (HubLink.pending) return HubLink.pending(m);
  if (m.type === "unknown") { HubLink.channel = null; HubLink.status = "off"; HubLink.error = "The hub was restarted. Pair this device again."; await vaultPut(hubStoreKey(), null).catch(() => {}); render(); return; }
  if (m.type === "error") { HubLink.error = m.text; render(); return; }
  if (m.type !== "msg" || !HubLink.channel) return;
  const v = await HubLink.channel.open(m.m); hubSave();
  if (v.type === "live" && v.m) { try { HubLink.bc?.postMessage({ ...v.m, _hub: true }); } catch {} }
  if (v.type === "records") hubTakeRecords(v.list || []);
}

// What the booth presents goes to the hub; what the hub relays comes in on the same local channel the screens listen
// to (a second BroadcastChannel in this tab reaches the first, and every other tab of the app).
try { HubLink.bc = "BroadcastChannel" in window ? new BroadcastChannel("our-faithful-present") : null; } catch { HubLink.bc = null; }
if (HubLink.bc) HubLink.bc.onmessage = (e) => { const m = e.data; if (m?.key && !m._hub && !m.room && HubLink.status === "on") hubSend({ type: "live", m }); };

/** Sunday records changed on this device since they last went to the hub. */
function hubOutgoing() {
  const out = [];
  HUB_KINDS.forEach((kind) => (S.state?.[kind] || []).forEach((r) => {
    if (r.churchId !== S.state.current) return;
    const json = JSON.stringify(r);
    if (HubLink.sent.get(`${kind}|${r.id}`) !== json) { out.push({ kind, id: r.id, data: r }); HubLink.sent.set(`${kind}|${r.id}`, json); }
  }));
  return out;
}
function hubTakeRecords(list) {
  let changed = 0;
  list.forEach(({ kind, id, data }) => {
    if (!HUB_KINDS.includes(kind) || !data || data.churchId !== S.state.current) return;
    const arr = (S.state[kind] ||= []), i = arr.findIndex((x) => x.id === id);
    if (i >= 0 && JSON.stringify(arr[i]) === JSON.stringify(data)) return;
    if (i >= 0) arr[i] = data; else arr.push(data);
    HubLink.sent.set(`${kind}|${id}`, JSON.stringify(data)); changed++;
  });
  if (changed) { S.save(); render(); }
}
setInterval(() => { if (HubLink.status === "on" && S.state?.current) { const list = hubOutgoing(); if (list.length) hubSend({ type: "records", list }); } }, 2000);
setTimeout(() => { if (HubLink.addr) hubResume().catch(() => {}); }, 1200);

// ----- #hub: the booth computer's page -----
let hubStatus = null;
async function hubPoll() {
  try { hubStatus = await (await fetch(`https://localhost:${(HubLink.addr.split(":")[1] || 7443)}/hub/status`, { cache: "no-store" })).json(); }
  catch { hubStatus = { off: true }; }
  if (location.hash === "#hub") render();
}
Screens.hub = (tail = "") => {
  if (tail.startsWith("join")) return hubJoinScreen(tail.slice(5));
  if (!S.isMember() || !S.canAny(["present", "manage.devices"])) return { redirect: "home" };
  if (!hubStatus) hubPoll();
  const st = hubStatus, join = st?.addresses?.[0] ? `${location.origin}${location.pathname}#hub-join~${new URL(st.addresses[0]).host}` : "";
  return {
    title: "Local hub", back: "booth-screens", after: () => { clearTimeout(hubPoll.t); hubPoll.t = setTimeout(() => { if (location.hash === "#hub") hubPoll(); }, 3000); },
    body: !st ? html`<p class="muted" style="margin-top:14px">Looking for the hub on this computer...</p>`
      : st.off ? html`<div class="panel" style="margin-top:14px"><p style="margin-top:0"><b>The hub isn't running on this computer.</b></p>
          <p>When the internet goes down, the booth computer can keep the building working together: the kiosks, the roster, the booth and every screen. On this computer, run:</p>
          <pre class="code">node hub/hub.mjs</pre><p class="faint">From the app's folder (church-platform), after <code>node build.mjs</code>. It needs Node 20 or newer and OpenSSL, and nothing else. Then open this page again.</p></div>`
      : html`<p class="muted" style="margin-top:14px">The hub is running. Pair each device once: scan the QR code with it, or open the app there and go to Me, Local hub, then type this computer's address and the pairing code.</p>
        <div class="panel hub-code"><div><span class="faint">Pairing code</span><b class="hub-digits">${st.code.replace(/(\d{3})(\d{3})/, "$1 $2")}</b><span class="faint">Expires ${fmtClock(new Date(st.expires))}. Each code pairs one device.</span></div>
          ${join ? html`<div class="hub-qr">${raw(qrSvg(join, { size: 200 }))}</div>` : ""}</div>
        <p class="faint">Addresses: ${st.addresses.map((a) => new URL(a).host).join(", ")}. Certificate ${st.fingerprint}.</p>
        <section class="sec"><h2 class="sec-head">Paired devices</h2><div class="rows">${st.devices.length ? st.devices.map((d) => html`<div class="row"><span class="body"><span class="t">${d.name}</span><span class="s">Paired ${fmtClock(new Date(d.pairedAt))}</span></span><span class="wall-status ${d.online ? "on" : "off"}">${d.online ? "Connected" : "Away"}</span></div>`) : empty("No devices yet.")}</div></section>
        <p class="faint">${plural(st.records, "check-in or attendance record")} kept on the hub.</p>
        ${HubLink.status !== "on" ? html`<div class="btns"><button class="btn" data-act="hub-pair-here" data-code="${st.code}" data-addr="localhost:${new URL(st.addresses[0] || "https://x:7443").port || 7443}">Pair this computer too</button></div>` : html`<p><span class="wall-status on">This computer is paired</span></p>`}`,
  };
};
Actions["hub-pair-here"] = async (el) => {
  HubLink.setAddr(el.dataset.addr);
  try { await hubPairNow(el.dataset.code); toast("This computer is paired with the hub"); } catch (e) { toast(e.message); }
  render();
};

// ----- #hub-join: any device -----
function hubJoinScreen(addr) {
  if (addr && addr !== HubLink.addr) HubLink.setAddr(decodeURIComponent(addr));
  return {
    title: "Connect to the booth computer", back: "me",
    body: html`${HubLink.status === "on" ? html`<div class="panel" style="margin-top:14px"><p style="margin:0"><span class="wall-status on">Connected</span> This device is paired with the hub at ${HubLink.addr}. Screens follow the booth, and check-ins reach every paired device, even without the internet.</p>
        <div class="btns"><button class="btn ghost sm" data-act="hub-forget">Forget this hub</button></div></div>`
      : html`<p class="muted" style="margin-top:14px">When the internet is down, the booth computer can keep the building working together. Pair this device with it once, using the code on the booth computer's Local hub page.</p>
        <form class="panel" data-form="hub-join" novalidate>
          <label class="field" style="margin-top:0"><span>Booth computer's address</span><input name="addr" value="${HubLink.addr}" placeholder="192.168.1.20:7443" autocomplete="off" required></label>
          <p class="faint" style="margin:6px 0 0">First time on this device? Open <a href="${HubLink.base() || "#"}/hub" target="_blank" rel="noopener">the hub's address</a> once and accept its certificate, then come back.</p>
          <label class="field"><span>Pairing code</span><input name="code" inputmode="numeric" pattern="[0-9 ]*" maxlength="7" placeholder="123 456" autocomplete="one-time-code" required></label>
          <button class="btn block">Pair</button>
          ${HubLink.error ? html`<p class="form-error" role="alert">${HubLink.error}</p>` : ""}</form>`}`,
  };
}
Forms["hub-join"] = async (d, f) => {
  const code = String(d.code || "").replace(/\D/g, "");
  if (!d.addr || code.length !== 6) return formError(f, "Type the address and the 6-digit code from the booth computer.");
  HubLink.setAddr(d.addr); HubLink.error = "";
  try { await hubPairNow(code); toast("Paired with the booth computer"); render(); }
  catch (e) { formError(f, e.message || HubLink.error || "That didn't pair. Check the code and try again."); }
};
Actions["hub-forget"] = async () => { try { HubLink.ws?.close(); } catch {} await vaultPut(hubStoreKey(), null).catch(() => {}); Object.assign(HubLink, { channel: null, id: "", status: "off" }); render(); };

// The booth's status bar says when the hub is connected; the booth's screens page and Me link to the hub's pages.
{
  const status = boothStatus;
  boothStatus = (tail) => HubLink.status === "on" ? raw(String(status(tail)).replace(`<span class="bd-st bd-clock">`, `<a class="bd-st ok" href="#hub">Local hub connected</a><span class="bd-st bd-clock">`)) : status(tail);
}
{
  const screens = Screens["booth-screens"];
  Screens["booth-screens"] = () => { const v = screens(); if (v?.body) v.body = html`${v.body}<section class="sec"><h2 class="sec-head">When the internet is down</h2><a class="row panel" href="#hub"><span class="lead-ic">${icon("layers")}</span><span class="body"><span class="t">Local hub</span><span class="s">Run the building from this computer: kiosks, the roster and every screen keep working together</span></span>${icon("chev")}</a></section>`; return v; };
}
