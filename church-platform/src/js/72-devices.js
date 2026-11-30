// ---------- Church devices: kiosks, signage, presentation screens, stage displays, overlays and the booth ----------
// Staff add a device and get a short pairing code. On the device, someone opens the app, chooses "Set up a church
// device" and types the code (or scans its QR code). The device then signs in as itself, not as a person, and is
// locked to its one job. With Supabase, each device gets its own account with only the access that job needs;
// removing the device signs it out everywhere.

const DEVICE_TYPES = {
  kiosk: ["Check-in kiosk", "kid", "Families check in their kids and print name tags"],
  signage: ["Signage screen", "image", "Plays a signage playlist in the lobby or a hallway"],
  display: ["Presentation screen", "screen", "Shows the slides the booth is presenting"],
  room: ["Room display", "door", "A TV or projector in a classroom or conference room. Whoever has the room presents to it"],
  stage: ["Stage display", "music", "Words, what's next, timers and messages for the band and speaker"],
  overlay: ["Livestream overlay", "live", "Lyrics, Scripture and captions for the streaming computer"],
  booth: ["Booth computer", "list", "Runs service plans and sermon slides for the screens"],
  workstation: ["Workstation", "lock", "A shared office or security desk computer. People sign in with their name and PIN, and it locks itself when they're done"],
};
const canDevices = () => S.isMember() && S.can("manage.devices");
const DEVICE_KEY = "our-faithful-device";

/** The device this browser is set up as, if any. With Supabase it's the device account; otherwise it's kept per tab. */
function thisDevice() {
  if (Backend.on) return Backend.user ? S.list("devices").find((d) => d.deviceUser === Backend.user.id) || null : null;
  if (typeof Workstation !== "undefined" && Workstation.person()) return null;   // someone signed in on a workstation
  let id = null; try { id = sessionStorage.getItem(DEVICE_KEY); } catch {}
  return id ? S.get("devices", id) : null;
}
/** Where a device is allowed to go, first one being its home screen. */
function deviceRoutes(d) {
  const km = d.settings?.kioskMode;
  return { kiosk: km === "wayfind" ? ["wayfind"] : km === "both" ? ["kiosk", "wayfind"] : ["kiosk"], signage: [`signage-${d.settings?.playlistId || ""}`], display: ["display-follow"], room: ["display-room"], stage: ["stage-follow"], overlay: ["overlay-follow"],
    booth: ["booth", "present", "booth-check", "boothwin", "booth-screens", "display-follow", "stage-follow"], workstation: ["workstation"] }[d.type] || ["home"];
}
// In the preview, devices are other tabs in the same browser. This keeps the admin's tab and the device's tab in step.
let devChannel = null;
try { devChannel = "BroadcastChannel" in window ? new BroadcastChannel("our-faithful-devices") : null; } catch { devChannel = null; }
function devicePing(d, patch) { if (!Backend.on) try { devChannel?.postMessage({ id: d.id, patch }); } catch {} }
if (devChannel) devChannel.onmessage = (e) => {
  const { id, patch } = e.data || {}, d = S.get("devices", id);
  if (!d || Backend.on) return;
  const mine = thisDevice()?.id === id;
  if (!patch) {
    S.state.devices = S.state.devices.filter((x) => x.id !== id);
    if (mine) { try { sessionStorage.removeItem(DEVICE_KEY); } catch {} document.body.classList.remove("device-mode"); toast("This device was removed"); go(S.me().name ? "home" : "welcome"); }
    return;
  }
  const was = d.status; Object.assign(d, patch);
  if (was !== "paired" && d.status === "paired" && $("#scrim .pair-code")) { closeSheet(true); toast(`${d.name} is paired`); }
  if (mine || (location.hash === "#devices" && !$("#scrim"))) render();
};
const pairCode = () => { const a = "ACDEFHJKLMNPQRTUVWXY34679"; return Array.from({ length: 6 }, () => a[Math.floor(Math.random() * a.length)]).join(""); };
const deviceStatus = (d) => d.status !== "paired" ? (new Date(d.codeExpires) > new Date() ? "Waiting to pair" : "Code expired") : d.lastSeen && Date.now() - new Date(d.lastSeen) < 5 * 60e3 ? "Online" : d.lastSeen ? `Last seen ${ago(d.lastSeen)}` : "Paired";

// ----- Managing devices -----
Screens.devices = () => {
  if (!canDevices()) return { redirect: hasAdminTools() ? "admin" : "me" };
  const list = S.list("devices").sort((a, b) => a.name.localeCompare(b.name));
  return {
    title: "Screens and devices", back: hasAdminTools() ? "admin" : "ministry",
    body: html`<p class="muted" style="margin-top:16px">Sign in the church's shared screens and tablets as devices, not as people. Each one does one job and stays signed in. Remove a device to sign it out.</p>
      <div class="btns"><button class="btn" data-act="device-new">${icon("plus")}Add a device</button><a class="btn ghost" href="#admin-rooms">${icon("door")}Rooms</a><a class="btn ghost" href="#booth-check">${icon("screen")}Check a booth computer</a><a class="btn ghost" href="#control-keys">${icon("key")}Control keys</a><a class="btn ghost" href="#wall">${icon("layers")}Screen wall</a><a class="btn ghost" href="#signs">${icon("image")}Signage playlists</a></div>
      ${screenHealthPanel()}
      ${Object.entries(DEVICE_TYPES).map(([k, [label, ic]]) => { const ds = list.filter((d) => d.type === k); return ds.length ? html`<section class="sec"><h2 class="sec-head">${label}s</h2><div class="rows">${ds.map((d) => { const st = deviceStatus(d);
        return html`<button class="row" data-act="device-open" data-id="${d.id}"><span class="lead-ic">${icon(ic)}</span><span class="body"><span class="t">${d.name}</span><span class="s">${[d.locationId ? locName(d.locationId) : "", deviceSummary(d)].filter(Boolean).join(". ")}</span></span>
          <span class="tag ${st === "Online" ? "ok" : st === "Code expired" ? "warn" : st === "Waiting to pair" ? "brand" : ""}">${st}</span></button>`; })}</div></section>` : ""; })}
      ${!list.length ? html`<div class="rows" style="margin-top:14px">${empty("No devices yet. Add the lobby screen, a check-in tablet or the booth computer.")}</div>` : ""}`,
  };
};
function deviceSummary(d) {
  const s = d.settings || {};
  if (d.type === "signage") return S.get("signage", s.playlistId)?.name ? `Plays ${S.get("signage", s.playlistId).name}` : "No playlist chosen";
  if (d.type === "room") { const pl = S.get("signage", s.playlistId)?.name;
    return `${s.room || "No room chosen"}. When no one is presenting, ${s.idle === "mirror" ? "it shows what the main screens show" : pl ? `it plays ${pl}` : "it shows the church's logo"}`; }
  if (["display", "stage", "overlay"].includes(d.type)) return `${d.type === "display" && s.look && s.look !== "full" ? `${lookName(s.look)}. ` : ""}Follows the booth${s.idlePlaylistId && S.get("signage", s.idlePlaylistId) ? `, ${S.get("signage", s.idlePlaylistId).name} between services` : ""}`;
  if (d.type === "kiosk") return s.kioskMode === "wayfind" ? `Campus map: find your way${s.mapSpot ? ` from ${mapSpotName(s.mapSpot)}` : ""}` : `${LABEL_SIZES[s.labelSize || "4x2"][0].split(" (")[0]} tags${s.kioskMode === "both" ? ", and the campus map" : ""}${s.exitPin ? ", exit code set" : ""}`;
  return "";
}
function deviceForm(d = { type: "signage", settings: {} }) {
  const s = d.settings || {}, lists = S.list("signage"), roomLocs = S.church().locations.filter((l) => (l.rooms || []).length), roomNow = d.locationId && s.room ? `${d.locationId}~${s.room}` : "";
  return html`<form data-form="device-save" data-change="device-type" novalidate><input type="hidden" name="id" value="${d.id || ""}">
    <label class="field"><span>Name</span><input type="text" name="name" value="${d.name || (d.type === "room" && s.room ? `${s.room} screen` : DEVICE_TYPES[d.type][0])}" required maxlength="50" placeholder="Lobby screen" ${attr(!d.id, 'data-auto="1"')}></label>
    ${d.id ? html`<input type="hidden" name="type" value="${d.type}"><p class="faint" style="margin:0">${DEVICE_TYPES[d.type][0]}</p>` : html`<fieldset class="field" style="border:0;padding:0"><legend class="flabel">What does it do?</legend>
      <div class="rows">${Object.entries(DEVICE_TYPES).map(([k, [l, ic, sub]]) => html`<label class="row" style="cursor:pointer"><input type="radio" name="type" value="${k}" ${attr(k === d.type, "checked")} style="accent-color:var(--brand)"><span class="lead-ic">${icon(ic)}</span><span class="body"><span class="t">${l}</span><span class="s">${sub}</span></span></label>`)}</div></fieldset>`}
    <div class="dev-opt" data-for="kiosk gate signage display stage overlay booth" ${attr(d.type === "room", "hidden")}><label class="field"><span>Location</span><select name="locationId">${locationOptions(d.locationId, "Any location")}</select></label></div>
    <div class="dev-opt" data-for="room" ${attr(d.type !== "room", "hidden")}>
      <label class="field"><span>Room</span><select name="roomKey"><option value="">Choose a room</option>${roomLocs.map((l) => html`<optgroup label="${l.name}">${l.rooms.map((r) => { const sub = roomSub(l, r, false); return html`<option value="${l.id}~${r}" ${attr(`${l.id}~${r}` === roomNow, "selected")}>${r}${sub ? ` (${sub})` : ""}</option>`; })}</optgroup>`)}</select>
        <small>${S.can("manage.locations") ? html`Add rooms, their numbers and where they are under <a href="#admin-rooms">Rooms</a>.` : "Rooms come from each campus's list of rooms."}</small></label>
      <fieldset class="field" style="border:0;padding:0"><legend class="flabel">When no one is presenting</legend><div class="rows">
        <label class="row" style="cursor:pointer"><input type="radio" name="idle" value="signage" ${attr(s.idle !== "mirror", "checked")} style="accent-color:var(--brand)"><span class="body"><span class="t">Play signage</span><span class="s">The playlist below, or the church's logo</span></span></label>
        <label class="row" style="cursor:pointer"><input type="radio" name="idle" value="mirror" ${attr(s.idle === "mirror", "checked")} style="accent-color:var(--brand)"><span class="body"><span class="t">Show what the main screens show</span><span class="s">Follows the booth at this campus, and plays the playlist between services</span></span></label></div></fieldset>
      <label class="field"><span>Playlist</span><select name="roomPlaylistId"><option value="">The church's logo</option>${lists.map((p) => html`<option value="${p.id}" ${attr(d.type === "room" && p.id === s.playlistId, "selected")}>${p.name}</option>`)}</select></label>
      <label class="check"><input type="checkbox" name="hint" ${attr(s.hint !== false, "checked")}><span>Show the room's name and a QR code teachers can scan to start presenting</span></label></div>
    <div class="dev-opt" data-for="signage" ${attr(d.type !== "signage", "hidden")}><label class="field"><span>Playlist</span><select name="playlistId"><option value="">Choose a playlist</option>${lists.map((p) => html`<option value="${p.id}" ${attr(p.id === s.playlistId, "selected")}>${p.name}</option>`)}</select>${!lists.length ? html`<small><a href="#signs">Make a playlist first</a></small>` : ""}</label></div>
    <div class="dev-opt" data-for="display stage overlay" ${attr(!["display", "stage", "overlay"].includes(d.type), "hidden")}><label class="field"><span>Between services, show</span><select name="idlePlaylistId"><option value="">The church's logo</option>${lists.map((p) => html`<option value="${p.id}" ${attr(p.id === s.idlePlaylistId, "selected")}>${p.name} (signage)</option>`)}</select><small>Switches to the booth's slides as soon as it starts presenting${d.locationId ? "" : " at this location"}.</small></label></div>
    <div class="dev-opt" data-for="display" ${attr(d.type !== "display", "hidden")}><label class="field"><span>Look</span><select name="look">${SCREEN_LOOKS.map(([v, l]) => html`<option value="${v}" ${attr(v === (s.look || "full"), "selected")}>${l}</option>`)}</select><small>Lower thirds show only the words, for a video switcher's key or a livestream screen.</small></label></div>
    <div class="dev-opt" data-for="kiosk" ${attr(d.type !== "kiosk", "hidden")}><label class="field"><span>Label size</span><select name="labelSize">${Object.entries(LABEL_SIZES).map(([k, [l]]) => html`<option value="${k}" ${attr(k === (s.labelSize || "4x2"), "selected")}>${l}</option>`)}</select></label></div>
    ${scheduleFields(d)}
    ${deviceMapFields(d)}
    <label class="field"><span>Exit code (optional)</span><input type="text" name="exitPin" inputmode="numeric" maxlength="6" value="${s.exitPin || ""}" autocomplete="off" placeholder="4 to 6 digits"><small>Needed to take the device out of its job on the device itself.</small></label>
    ${d.id && SCREEN_TYPES.includes(d.type) ? html`<a class="btn ghost sm" href="#screenremote-${d.id}" style="margin-top:8px">${icon("screen")}Remote: see and change what's playing</a>` : ""}
    <div class="btns"><button class="btn">${d.id ? "Save" : "Add and get a pairing code"}</button>${d.id ? html`<button type="button" class="btn danger" data-act="device-remove" data-id="${d.id}">Remove device</button>` : ""}</div></form>`;
}
Inputs["device-type"] = (form, e) => {
  const el = e.target; if (el.name !== "type") return;
  $$(".dev-opt", form).forEach((o) => { o.hidden = !o.dataset.for.split(" ").includes(el.value); });
  const n = form.elements.name, rk = form.elements.roomKey?.value;
  if (!n.value || n.dataset.auto) { n.value = el.value === "room" && rk ? `${rk.slice(rk.indexOf("~") + 1)} screen` : DEVICE_TYPES[el.value][0]; n.dataset.auto = "1"; }
  n.addEventListener("input", () => delete n.dataset.auto, { once: true });
};
Actions["device-new"] = (el) => { const t = el?.dataset?.type;
  openSheet("Add a device", deviceForm(t === "room" ? { type: "room", locationId: el.dataset.loc, settings: { room: el.dataset.room } } : undefined), { wide: true }); };
Actions["device-open"] = (el) => {
  const d = S.get("devices", el.dataset.id);
  if (d.status !== "paired") return pairSheet(d);
  openSheet(d.name, deviceForm(d), { wide: true });
};
Forms["device-save"] = (d, f) => {
  if (!d.name) return formError(f, "Name the device.");
  if (d.exitPin && !/^\d{4,6}$/.test(d.exitPin)) return formError(f, "The exit code should be 4 to 6 digits.");
  if (d.type === "signage" && !d.playlistId) return formError(f, "Choose the playlist it plays.");
  if (d.type === "room" && !d.roomKey) return formError(f, "Choose the room it's in.");
  let settings = { playlistId: d.playlistId || null, idlePlaylistId: d.idlePlaylistId || null, labelSize: d.labelSize || "4x2", exitPin: d.exitPin || "", ...(d.type === "display" && d.look && d.look !== "full" ? { look: d.look } : {}) }, locationId = d.locationId || null;
  if (d.type === "room") { const i = d.roomKey.indexOf("~"); locationId = d.roomKey.slice(0, i); settings = { room: d.roomKey.slice(i + 1), idle: d.idle === "mirror" ? "mirror" : "signage", playlistId: d.roomPlaylistId || null, hint: !!d.hint, exitPin: d.exitPin || "" }; }
  Object.assign(settings, deviceMapSettings(d));
  const sched = scheduleFromForm(d); if (sched.error) return formError(f, sched.error);
  settings.schedule = sched.rules;
  if (d.id) { const dev = S.get("devices", d.id); Object.assign(dev, { name: d.name, locationId, settings }); S.save(); devicePing(dev, { name: dev.name, locationId: dev.locationId, settings }); closeSheet(); toast("Saved"); render(); return; }
  const dev = S.add("devices", { name: d.name, type: d.type, locationId, settings, status: "waiting", code: pairCode(), codeExpires: new Date(Date.now() + 30 * 60e3).toISOString(), deviceUser: null, lastSeen: null, at: new Date().toISOString() });
  closeSheet(true); render(); pairSheet(dev);
};
/** Where pairing codes only work for practice: the demo, training, the preview and a copy with no server keep everything
 *  in this one browser, so a code made there means nothing to any other device. */
const practiceOnly = () => !Backend.on;
const practicePlace = () => SANDBOX ? (SANDBOX === "demo" ? "the demo" : "training") : IN_PREVIEW ? "the preview" : "a copy with no server";
function practiceNote() {
  const place = practicePlace(), real = liveSite();
  return html`<div class="room-msg warn" role="note">${icon("info")}<div><b>This is a practice code.</b> You're in ${place}, which keeps everything in this browser, so the code only works here: open ${PLATFORM.name} in another tab of this browser and choose <b>Set up a church device</b>.
    <br>${SANDBOX && real ? `To set up a real screen, leave ${place}, sign in to your church and add the device there.` : SANDBOX || IN_PREVIEW ? "To set up a real screen, sign in to your church on its own website and add the device there." : "To set up screens on other devices, connect the app to its server first."}${SANDBOX || IN_PREVIEW ? " That code works on any device." : ""}
    ${SANDBOX && real ? html`<br><button type="button" class="link-btn" data-act="sandbox-exit">Leave ${place} and sign in</button>` : ""}</div></div>`;
}
/** Shows a device's pairing code. On a live site the code is only shown once the server has it, so it's sure to work. */
async function pairSheet(d) {
  const id = d.id, name = d.name, title = `Pair ${name}`, mine = () => $("#scrim .pair-wait");
  if (Backend.on && d.status !== "paired" && new Date(d.codeExpires) > new Date()) {
    openSheet(title, html`<div class="pair-wait" data-id="${id}" role="status"><p class="muted" style="margin:0"><span class="ai-dot"></span> Getting the code ready...</p></div>`);
    const ok = await Backend.saved("devices", id).catch(() => false);
    if (mine()?.dataset.id !== id) return;   // closed, or another sheet opened, while it saved
    if (!ok) { openSheet(title, html`<p class="room-msg warn" role="alert" style="margin-top:0">${icon("info")}<span><b>${name} couldn't be saved yet</b>, so its code wouldn't work. Check this phone or computer is online, then try again.</span></p>
      <div class="btns"><button class="btn" data-act="device-code" data-id="${id}">${icon("bolt")}Try again</button><button class="btn danger" data-act="device-remove" data-id="${id}">Remove</button></div>`); return; }
    d = S.get("devices", id) || d;
    if (d.status === "paired") { closeSheet(true); toast(`${name} is paired`); render(); return; }
  }
  const fresh = new Date(d.codeExpires) > new Date(), link = appLink(`pair-${d.code}`);
  openSheet(title, html`${fresh ? html`${practiceOnly() ? practiceNote() : html`<p class="muted" style="margin-top:0">On the ${DEVICE_TYPES[d.type][0].toLowerCase()}, open ${PLATFORM.name}, choose <b>Set up a church device</b> and enter this code. It works for 30 minutes.</p>`}
      <div class="pair-code" data-id="${d.id}" aria-label="Pairing code ${d.code.split("").join(" ")}">${d.code}</div>
      ${practiceOnly() ? "" : html`<div class="pair-qr">${raw(qrSvg(link, { size: 200 }))}<span>Or scan this with the device's camera</span></div>
      <div class="copy-line"><input type="text" readonly value="${link}" aria-label="Pairing link"><button class="btn sm" data-act="copy" data-text="${link}">${icon("copy")}Copy</button></div>`}`
    : html`<p style="margin-top:0">This pairing code has expired.</p>`}
    <div class="btns"><button class="btn ghost" data-act="device-code" data-id="${d.id}">${icon("bolt")}New code</button><button class="btn danger" data-act="device-remove" data-id="${d.id}">Remove</button></div>`);
}
/** Called when fresh data arrives: an open pairing sheet closes itself once its device has paired. */
function pairSheetCheck() {
  const d = S.get("devices", $("#scrim .pair-code")?.dataset.id || "");
  if (d?.status === "paired") { closeSheet(true); toast(`${d.name} is paired`); render(); }
}
Actions["device-code"] = (el) => { const d = S.get("devices", el.dataset.id); if (!d) return; Object.assign(d, { code: pairCode(), codeExpires: new Date(Date.now() + 30 * 60e3).toISOString(), status: "waiting" }); S.save(); render(); pairSheet(d); };
Actions["device-remove"] = (el) => openSheet("Remove this device?", html`<p style="margin-top:0">It's signed out right away and goes back to the normal sign-in screen. You can pair it again with a new code.</p>
  <div class="btns"><button class="btn danger" data-act="device-remove-yes" data-id="${el.dataset.id}">Remove</button><button class="btn ghost" data-act="close-sheet">Keep it</button></div>`);
Actions["device-remove-yes"] = async (el) => {
  const d = S.get("devices", el.dataset.id);
  if (Backend.on && d.deviceUser) { try { await Backend.call("device-pair", { action: "remove", deviceId: d.id, churchId: d.churchId }); } catch (e) { toast(`Couldn't sign it out: ${e.message}`); return; } }
  S.remove("devices", d.id); devicePing(d, null); closeSheet(true); toast(`${d.name} removed`); render();
};

// ----- On the device: pairing -----
/** #pair or #pair-CODE (from the QR code). Works signed out, since a device has no person's account. */
Screens.pair = (code = "") => ({
  page: html`<div class="welcome"><div class="wrap">${brandWord()}
    <form data-form="pair" class="panel pair-form" novalidate><h1 style="font-size:1.5rem">Set up a church device</h1>
      ${pairNotice ? html`<p class="room-msg warn" role="alert">${icon("info")}${pairNotice}</p>` : ""}
      <p class="muted">For a check-in kiosk, lobby screen, classroom or presentation screen, stage screen, or the booth computer. Ask a church admin to add the device under <b>Admin, Screens and devices</b> for a code.</p>
      ${practiceOnly() ? html`<p class="room-msg warn" role="note">${icon("info")}<span>${SANDBOX && liveSite() ? `This browser is in ${practicePlace()}. A code from your church's real account works here too: pairing takes this browser out of ${practicePlace()}.`
        : `You're in ${practicePlace()}, so only practice codes made in this browser work here.`}</span></p>` : ""}
      <p class="faint">You only pair a device once. It stays signed in, even after a restart or a power cut. ${ON_TV ? "Use the remote's number buttons, or the on-screen keyboard, to type the code." : `On an iPad, add ${PLATFORM.name} to the Home Screen first (Share, then Add to Home Screen) and pair it from there so it's never signed out.`}</p>
      <label class="field"><span>Pairing code</span><input type="text" name="code" value="${code.toUpperCase()}" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" class="pair-input" required></label>
      <button class="btn block">Pair this device</button>
      <a class="linkish" href="#${Backend.on ? "signin" : S.me().name ? "home" : "welcome"}">Back</a></form></div></div>`,
});
/** True on a church's own website (it has a server), even while this browser is in the demo or training. */
const liveSite = () => !IN_PREVIEW && !!PLATFORM.supabaseUrl && !!PLATFORM.supabasePublishableKey;
/** Asks the church's server to pair without the signed-in client, for a browser that's in the demo or training. */
async function pairRemote(code) {
  const key = PLATFORM.supabasePublishableKey;
  const res = await fetch(`${PLATFORM.supabaseUrl}/functions/v1/device-pair`, { method: "POST", headers: { "content-type": "application/json", apikey: key, Authorization: `Bearer ${key}` }, body: JSON.stringify({ action: "pair", code }) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.email) throw new Error(out.error || "That code didn't work.");
  return out;
}
/** Says why a code failed, and what to check: most often it was made somewhere that only practises. */
function pairFailed(f, msg = "") {
  if (/fetch|network|failed to send|load failed/i.test(msg)) return formError(f, "Couldn't reach the server. Check this device is online, then try again.");
  formError(f, msg || "That code didn't work. Codes last 30 minutes; ask for a new one.");
  if ($(".pair-help", f)) return;
  const help = document.createElement("div"); help.className = "pair-help";
  help.innerHTML = flat(html`<b>Things to check</b><ul>
    <li>The code is typed exactly as shown and is less than 30 minutes old. <b>New code</b> under Screens and devices makes a fresh one.</li>
    <li>It was made while signed in to your church. A code made in the demo, in training or in a preview only works in the browser that made it.</li></ul>`);
  f.appendChild(help);
}
let pairing = false;
Forms.pair = async (d, f) => {
  const code = String(d.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 6) return formError(f, "The code has 6 letters and numbers.");
  if (pairing) return;   // a second tap while the first is on its way would pair the device twice
  const btn = $("button.btn", f), label = btn?.textContent;
  pairing = true; if (btn) { btn.disabled = true; btn.textContent = "Pairing..."; }
  try { await pairDevice(code, f); }
  finally { pairing = false; if (btn?.isConnected) { btn.disabled = false; btn.textContent = label; } }
};
async function pairDevice(code, f) {
  if (Backend.on) {
    try {
      DeviceSignin.clear();
      if (Backend.user) await Backend.client.auth.signOut();
      const { email, password } = await Backend.call("device-pair", { action: "pair", code });
      const { data, error } = await Backend.client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      Backend.user = data.user; await Backend.afterSignIn();
      // Keep the device's own sign-in so it never needs a code again, and ask the browser not to clear it.
      DeviceSignin.set({ email, password, name: thisDevice()?.name || "" }); pairNotice = "";
      try { await navigator.storage?.persist?.(); } catch {}
      go(deviceRoutes(thisDevice() || {})[0]);
    } catch (e) { pairFailed(f, e.message); }
    return;
  }
  S.load(); // pick up a device the admin just added in another tab
  const dev = (S.state.devices || []).find((x) => x.code === code && x.status !== "paired" && new Date(x.codeExpires) > new Date());
  if (!dev) {
    if (!(SANDBOX && liveSite())) return pairFailed(f);
    // In the demo or training on the church's own site, a real code still pairs: this browser leaves the practice copy
    // and comes back as the device, signed in with the device's own account.
    try {
      const { email, password } = await pairRemote(code);
      DeviceSignin.set({ email, password, name: "" });
      S.flush();
      try { localStorage.removeItem(SANDBOX_KEY); } catch {}
      try { await navigator.storage?.persist?.(); } catch {}
      history.replaceState(null, "", appPath()); location.reload();
    } catch (e) { pairFailed(f, e.message); }
    return;
  }
  const paired = { status: "paired", pairedAt: new Date().toISOString(), lastSeen: new Date().toISOString(), code: null };
  Object.assign(dev, paired); S.state.current = dev.churchId; S.save(); devicePing(dev, paired);
  try { sessionStorage.setItem(DEVICE_KEY, dev.id); } catch {}
  toast(`${dev.name} is set up`); go(deviceRoutes(dev)[0]);
}

// ----- On the device: staying in its lane -----
/** Called by render(). Sends a device to its home screen if it wanders, and keeps the screen awake. */
const DEVICE_EMAIL = /@devices\.our-faithful\.invalid$/;
function deviceGate(head, tail) {
  const d = thisDevice();
  document.body.classList.toggle("device-mode", !!d);
  // A device account whose device was removed signs itself out, but only once a fresh load from the server agrees
  // (a device that's offline or still loading keeps going with what it has).
  if (!d && Backend.on && Backend.ready && Backend.synced && DEVICE_EMAIL.test(Backend.user?.email || "")) { deviceMissing(); return null; }
  if (!d) return null;
  const routes = deviceRoutes(d), here = tail ? `${head}-${tail}` : head;
  const ok = routes.some((r) => r === here || (!r.includes("-") && r === head));
  keepAwake();
  return ok ? null : routes[0];
}
let missingCheck = null;
function deviceMissing() {
  missingCheck ||= setTimeout(async () => {
    try { await Backend.pull(); } catch { missingCheck = null; return; }
    missingCheck = null;
    if (!thisDevice() && DEVICE_EMAIL.test(Backend.user?.email || "")) { DeviceSignin.clear(); pairNotice = "This screen was removed from Screens and devices. Ask a church admin for a new code to set it up again."; Backend.signOut(); }
    else render();
  }, 5e3);
}
let wake = null;
async function keepAwake() { try { if (!wake && "wakeLock" in navigator && document.visibilityState === "visible") { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => { wake = null; }); } } catch { wake = null; } }
document.addEventListener("visibilitychange", () => { if (thisDevice()) keepAwake(); });
// Let staff see each device is alive.
setInterval(() => { const d = thisDevice(); if (d) { d.lastSeen = new Date().toISOString(); d.health = screenReport(); S.save(); devicePing(d, { lastSeen: d.lastSeen, health: d.health }); } }, 2 * 60e3);
/** A small lock in the corner of every device screen: leave device mode with the exit code. */
const deviceExitBtn = () => thisDevice() ? html`<button class="device-exit" data-act="device-exit" aria-label="Device settings">${icon("lock")}</button>` : "";
Actions["device-exit"] = () => {
  const d = thisDevice(); if (!d) return;
  openSheet(d.name, html`<p class="muted" style="margin-top:0">${DEVICE_TYPES[d.type][0]}${d.locationId ? `, ${locName(d.locationId)}` : ""}.</p>
    <form data-form="device-leave" novalidate>${d.settings?.exitPin ? html`<label class="field"><span>Exit code</span><input type="password" name="pin" inputmode="numeric" maxlength="6" autocomplete="off"></label>` : ""}
      <div class="btns"><button type="button" class="btn ghost" data-act="printers-setup">${icon("printer")}Printers</button><button class="btn danger">Stop being a device</button><button type="button" class="btn ghost" data-act="close-sheet">Cancel</button></div></form>
    ${!Backend.on ? html`<p class="faint">In the preview, device mode lasts until this tab closes.</p>` : ""}`);
};
Forms["device-leave"] = async (d, f) => {
  const dev = thisDevice();
  if (dev?.settings?.exitPin && d.pin !== dev.settings.exitPin) return formError(f, "That's not the exit code.");
  closeSheet(true); document.body.classList.remove("device-mode");
  if (Backend.on) { DeviceSignin.clear(); await Backend.signOut(); return; }
  try { sessionStorage.removeItem(DEVICE_KEY); } catch {}
  toast("This is a normal browser again"); go("home");
};

// ----- Screens that follow the booth -----
// Presentation screens, stage displays and overlays listen for whatever the booth at their church (and location) presents.
const follow = { msg: null, at: 0 };
// A presentation in a room (m.room) is only for that room's display, never the main screens.
function followMatch(m) {
  const d = thisDevice();
  const loc = d?.locationId || (typeof screenWindowLoc === "function" ? screenWindowLoc() : "");   // a screen window the booth opened for one campus
  return m && !m.room && m.church === S.state.current && (!loc || !m.loc || m.loc === loc);
}
function followListen(draw, onRoom) {
  const on = (m) => {
    if (!followMatch(m)) return;
    if (mediaIntercept(m, draw)) return;
    if (!followFresh(m)) return;
    if (m.ended) { if (!follow.msg || follow.msg.key === m.key) follow.msg = null; }
    else {
      // A new plan or sermon: get the latest copy of it before drawing.
      if (m.key !== follow.msg?.key) { if (!Backend.on) { S.load(); S.state.current = m.church; } else if (!routeData(m.key)) { follow.msg = m; Backend.pull().then(draw); return; } }
      follow.msg = m;
    }
    follow.at = Date.now(); followKeep(); draw();
  };
  if (presChannel) presChannel.onmessage = (e) => (e.data?.room ? onRoom?.(e.data) : on(e.data));
  if (Backend.on) Backend.onBroadcast(on);
}
/** What a following screen shows with nothing presenting: the idle playlist, or the church's logo. */
function idleHtml(kind, playlistId = devicePlaylistNow(thisDevice())) {
  const pl = playlistId && S.get("signage", playlistId);
  if (kind === "overlay") return html`<div class="ov-frame"></div>`;
  if (pl) { const dev = thisDevice(), sl = signageSlides(pl); if (!sl.length) return ""; if (dev) cacheScreenMedia(dev);
    const { i } = playPosition(sl, Date.now(), dev?.control); return html`<div class="sign-player">${signFrame(pl, sl[i], { live: true })}${dev ? offlineBadge() : ""}</div>`; }
  return html`<div class="display"><div class="stage">${slideHtml({ kind: "logo" })}</div></div>`;
}
function drawFollow(kind) {
  const m = follow.msg, data = m && routeData(m.key), app = $("#app");
  applyBrand();
  if (kind !== "stage" && kind !== "overlay" && !(kind === "display" && ["lower", "green"].includes(screenLook())) && mediaDraw(app, m)) return;   // a video, website or file in place of the slides
  if (!data) {
    app.innerHTML = flat(html`${idleHtml(kind)}${deviceExitBtn()}`);
    // Between services the playlist (and its schedule) keeps moving.
    clearTimeout(drawFollow.idle); drawFollow.idle = setTimeout(() => { const m2 = follow.msg; if (!(m2 && routeData(m2.key)) && /-follow$/.test(location.hash)) drawFollow(kind); }, 5000);
    return;
  }
  const st = { ...m, index: clamp(m.index || 0, 0, data.slides.length - 1) };
  if (kind === "stage") { stageRedraw = () => drawFollow("stage"); app.innerHTML = flat(html`${stageMonitor(data, st, true)}${deviceExitBtn()}`); }
  else if (kind === "overlay") app.innerHTML = flat(html`<div class="ov-frame">${overlayHtml(liveAt(data.slides, st).cur, st)}</div>${deviceExitBtn()}`);
  else {
    const look = screenLook(), cur = liveAt(data.slides, st).cur;
    const s = st.black ? { kind: "black" } : st.logo ? { kind: "logo" } : timedSlide(cur, st.segAt);
    const out = flat(html`${look === "lower" || look === "green" ? lookHtml(look, cur, st) : lookHtml(look, s, st)}${deviceExitBtn()}`);
    // A video that's already playing keeps playing when the presenter's next message shows the same slide.
    if (out === app.dataset.shown && app.querySelector(".slide-video[data-live]")) return;
    swapWithFade(app, out, st.fade || 0);
  }
}
let followTimer = 0;
function startFollow(kind) {
  document.body.classList.add("presenting");
  document.body.classList.toggle("follow-stage", kind === "stage");
  followRestore();
  document.documentElement.classList.toggle("overlay-page", kind === "overlay");
  drawFollow(kind); followListen(() => drawFollow(kind)); screenWindowFullscreen();
  // Without the booth, keep idle signage moving.
  clearInterval(followTimer); followTimer = setInterval(() => { if (!location.hash.endsWith("-follow")) return clearInterval(followTimer); if (!follow.msg) drawFollow(kind); }, 5000);
}

// ----- The booth -----
Screens.booth = () => {
  const d = thisDevice(), loc = d?.locationId, today = isoDay(new Date());
  const plans = S.list("services").filter((p) => p.date >= today && !p._stubOnly && (!loc || !p.locationId || p.locationId === loc)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 6);
  const docs = S.list("docs").filter((x) => x.kind === "sermon" && x.date >= isoDay(new Date(Date.now() - 7 * DAY))).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
  const row = (href, ic, t, s) => html`<a class="row" href="${href}"><span class="lead-ic">${icon(ic)}</span><span class="body"><span class="t">${t}</span><span class="s">${s}</span></span>${icon("chev")}</a>`;
  return {
    present: true,
    page: html`<div class="present booth">
      <header class="present-bar">${churchMark(S.church(), 34)}<b class="present-title">${d?.name || "Booth"}${loc ? `, ${locName(loc)}` : ""}</b>${deviceExitBtn()}</header>
      <main class="booth-main"><h1>What are we presenting?</h1>
        <section class="sec"><h2 class="sec-head">Service plans</h2><div class="rows">${plans.length ? plans.map((p) => row(`#present-service-${p.id}`, "list", p.title, `${fmtDay(fromIsoDay(p.date))} at ${timeLabel(p.time, tzOf(p), p.date)}, ${plural(p.segments.length, "segment")}`)) : empty("No service plans coming up.")}</div></section>
        ${docs.length ? html`<section class="sec"><h2 class="sec-head">Sermons from the builder</h2><div class="rows">${docs.map((x) => row(`#present-doc-${x.id}`, "word", x.title, `${x.passage || ""}${x.passage ? ", " : ""}${fmtShort(fromIsoDay(x.date))}`))}</div></section>` : ""}
        <p class="faint">Presentation screens, stage displays and overlays paired to ${loc ? locName(loc) : "this church"} follow what you present here.</p>
        <div class="btns"><button class="btn" data-act="scr-open">${icon("screen")}Open my screens</button><a class="btn ghost sm" href="#booth-screens">Set up screens</a><a class="btn ghost sm" href="#booth-check">Check this booth computer</a></div></main></div>`,
  };
};
