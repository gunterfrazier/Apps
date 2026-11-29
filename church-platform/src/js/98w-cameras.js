// ---------- Cameras in Security Command: one address per camera, whatever the brand ----------
// The security team adds each camera by pasting one web address. The app works out what kind it is and shows it:
//   a picture that refreshes (a snapshot address, like Blue Iris's /image/<camera>),
//   motion JPEG (a live MJPEG address: Blue Iris, many cameras and NVRs, go2rtc's /api/stream.mjpeg),
//   HLS video (an .m3u8 address: Blue Iris, Frigate, many NVRs, go2rtc),
//   a go2rtc stream (go2rtc's stream.html page, which plays with about half a second of delay), or
//   a web page (a recorder's own live page, if it allows being shown inside another site).
// Cameras that only speak RTSP go through go2rtc (free; see the setup guide in the app). The app is served over
// HTTPS, so browsers only show cameras that are reachable over HTTPS too (a Cloudflare Tunnel is the usual way).
//
// Where: Security Command, Cameras (#security-cameras), four on the security desk, and a wall window
// (#popout-cameras) for a monitor. Supervisors (level 2 and up) add and change cameras; everyone on the security
// team watches. The addresses are records of kind securityCameras that only the security team can read.

if (typeof RECORD_KINDS !== "undefined" && !RECORD_KINDS.includes("securityCameras")) RECORD_KINDS.push("securityCameras");

const CAM_KINDS = {
  auto: "Work it out from the address",
  snapshot: "A picture that refreshes",
  mjpeg: "Live motion JPEG (MJPEG)",
  hls: "HLS video (.m3u8)",
  go2rtc: "go2rtc stream",
  page: "A web page",
};
const SUPPORT_EMAIL = "support@mail.ourfaithfulchurch.com";
/** Official setup pages, so a church can find its camera's address. */
const CAM_MAKERS = [
  ["go2rtc (for cameras that only speak RTSP)", "https://github.com/AlexxIT/go2rtc", "Download it from the releases page: https://github.com/AlexxIT/go2rtc/releases"],
  ["Blue Iris", "https://blueirissoftware.com/BlueIris.pdf", "The manual's Web Server section lists the snapshot, MJPEG and HLS addresses for each camera."],
  ["Frigate", "https://docs.frigate.video/configuration/live", "Frigate includes go2rtc; its live view and restream settings."],
  ["Reolink", "https://support.reolink.com/hc/en-us/articles/900000630706", "Each camera's RTSP address, to add to go2rtc."],
  ["Amcrest", "https://support.amcrest.com/hc/en-us/articles/360052688931-Accessing-Amcrest-Products-Using-RTSP", "RTSP addresses for Amcrest cameras and recorders."],
  ["Hikvision", "https://us-legacy.hikvision.com/sites/default/files/tb/tb_rtsp_and_http_urls_120915us.pdf", "Hikvision's RTSP and HTTP addresses."],
  ["TP-Link Tapo", "https://www.tp-link.com/support/faq/2748/", "Turning on a camera account for RTSP. Battery cameras don't stream."],
  ["Cloudflare Tunnel (to reach cameras over HTTPS)", "https://developers.cloudflare.com/tunnel/get-started/", "Free. Gives go2rtc or the recorder an https:// address without opening ports."],
];

const canSeeCameras = () => typeof isSecurityMember === "function" && isSecurityMember();
const canSetCameras = () => typeof canSuperviseSecurity === "function" && canSuperviseSecurity();
const camList = () => S.list("securityCameras").slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.name || "").localeCompare(b.name || ""));

/** What kind of address this is. */
function camKind(url, chosen = "auto") {
  if (chosen && chosen !== "auto") return chosen;
  const u = String(url || "").toLowerCase();
  if (/\/stream\.html|\/webrtc\.html|:1984\//.test(u)) return "go2rtc";
  if (/\.m3u8(\?|$)/.test(u)) return "hls";
  if (/mjpe?g|\/video\.cgi|\/mjpg\/|faststream|action=stream/.test(u)) return "mjpeg";
  if (/\.(jpe?g|png|webp)(\?|$)|snapshot|\/image\/|\/frame\.jpe?g|\/latest\.jpg|picture/.test(u)) return "snapshot";
  return "page";
}
/** Anything that will stop a browser showing it, in plain words. */
function camProblem(url) {
  const u = String(url || "").trim();
  if (!u) return "Paste the camera's address.";
  if (/^rtsps?:\/\//i.test(u)) return "Browsers can't play rtsp:// addresses. Add this camera to go2rtc, then paste go2rtc's address for it (see the setup guide).";
  if (typeof SANDBOX !== "undefined" && SANDBOX && /^demo\//.test(u)) return "";   // the demo church's sample cameras
  if (!/^https?:\/\//i.test(u)) return "The address should start with https://";
  if (/^http:\/\//i.test(u) && location.protocol === "https:") return "Browsers block http:// addresses inside this secure app. Give the recorder or go2rtc an https:// address (a Cloudflare Tunnel does this; see the setup guide).";
  return "";
}
const camSnapUrl = (url) => `${url}${url.includes("?") ? "&" : "?"}_t=${Date.now()}`;

/** One camera's picture. The live part is filled in after drawing (camHydrate), so streams survive redraws. */
function camTile(cam, { mini = false } = {}) {
  const kind = camKind(cam.url, cam.kind), problem = camProblem(cam.url);
  return html`<figure class="cam-tile ${mini ? "mini" : ""}" data-cam-tile="${cam.id}">
    <div class="cam-view">${problem ? html`<div class="cam-off">${icon("eyeoff")}<span>${problem}</span></div>`
      : html`<div class="cam-media" data-cam="${cam.id}" data-kind="${kind}" data-url="${cam.url}" data-every="${cam.every || 2}"></div>`}
      <span class="cam-dot" aria-hidden="true"></span></div>
    <figcaption><b>${cam.name || "Camera"}</b>${cam.area ? html`<span class="faint">${cam.area}</span>` : ""}
      ${mini ? "" : html`<span class="cam-tools">
        <button type="button" class="icon-btn" data-act="cam-big" data-id="${cam.id}" aria-label="Show ${cam.name} large" title="Show large">${icon("expand")}</button>
        ${canSetCameras() ? html`<button type="button" class="icon-btn" data-act="cam-edit" data-id="${cam.id}" aria-label="Change ${cam.name}" title="Change">${icon("edit")}</button>` : ""}</span>`}</figcaption>
  </figure>`;
}

/* ----- The live parts, kept across redraws ----- */
const CamLive = new Map();   // camera id + address -> the element playing it
let camSnapTimer = 0;
function camElement(box) {
  const { kind, url } = box.dataset;
  let el;
  if (kind === "snapshot") { el = document.createElement("img"); el.src = camSnapUrl(url); el.dataset.snap = url; }
  else if (kind === "mjpeg") { el = document.createElement("img"); el.src = url; }
  else if (kind === "hls") { el = document.createElement("video"); Object.assign(el, { muted: true, autoplay: true, playsInline: true }); camHls(el, url); }
  else { el = document.createElement("iframe"); el.src = url; el.allow = "autoplay; fullscreen"; el.setAttribute("referrerpolicy", "no-referrer"); }
  el.className = "cam-el"; el.alt = ""; el.setAttribute("aria-label", box.closest("[data-cam-tile]")?.querySelector("b")?.textContent || "Camera");
  el.addEventListener("error", () => camDown(el, true));
  el.addEventListener(kind === "hls" ? "playing" : "load", () => camDown(el, false));
  return el;
}
/** Whether a camera can't be reached is kept on its live element, since the tile around it is redrawn. */
function camDown(el, down) { el._down = down; el.closest(".cam-tile")?.classList.toggle("down", down); }
/** HLS plays on its own in Safari; elsewhere hls.js does it. */
async function camHls(video, url) {
  if (video.canPlayType("application/vnd.apple.mpegurl")) { video.src = url; return; }
  try {
    const { default: Hls } = await import("https://cdn.jsdelivr.net/npm/hls.js@1.5.20/dist/hls.mjs");
    if (!Hls.isSupported()) throw new Error("no MSE");
    const h = new Hls({ liveDurationInfinity: true, lowLatencyMode: true }); h.loadSource(url); h.attachMedia(video);
    h.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) camDown(video, true); });
    video._hls = h;
  } catch { camDown(video, true); }
}
function camHydrate() {
  const seen = new Set();
  $$(".cam-media[data-cam]").forEach((box) => {
    const key = `${box.dataset.cam}|${box.dataset.url}|${box.dataset.kind}`;
    seen.add(key);
    let el = CamLive.get(key);
    if (!el) { el = camElement(box); CamLive.set(key, el); }
    if (el.parentNode !== box) box.replaceChildren(el);
    box.closest(".cam-tile")?.classList.toggle("down", !!el._down);
  });
  // Anything no longer on screen stops, so it doesn't keep pulling video.
  for (const [key, el] of CamLive) if (!seen.has(key) && !el.isConnected) { el._hls?.destroy(); if (el.tagName !== "VIDEO") el.src = "about:blank"; else el.removeAttribute("src"); CamLive.delete(key); }
  clearInterval(camSnapTimer);
  if ($("img[data-snap]")) camSnapTimer = setInterval(camRefreshSnaps, 1000);
}
let camTick = 0;
function camRefreshSnaps() {
  if (document.hidden) return;
  camTick++;
  $$("img[data-snap]").forEach((img) => {
    const every = Math.max(1, +img.closest(".cam-media")?.dataset.every || 2);
    if (camTick % every || img._loading) return;
    // Loads the next picture before swapping, so the tile never flashes empty.
    const next = new Image(); img._loading = true;
    next.onload = () => { img.src = next.src; img._loading = false; camDown(img, false); };
    next.onerror = () => { img._loading = false; camDown(img, true); };
    next.src = camSnapUrl(img.dataset.snap);
  });
  if (!$("img[data-snap]")) clearInterval(camSnapTimer);
}

/* ----- The camera wall ----- */
const CAM = { cols: 0, big: "" };
function renderSecurityCameras() {
  const cams = camList(), cols = CAM.cols || (cams.length <= 1 ? 1 : cams.length <= 4 ? 2 : cams.length <= 9 ? 3 : 4);
  const big = cams.find((x) => x.id === CAM.big);
  return html`<section class="sec cam-wall-sec">
    <div class="cam-bar">
      <h2 class="sec-head" style="margin:0">Cameras <span class="faint">${cams.length}</span></h2>
      ${cams.length > 1 ? html`<span class="cam-cols" role="group" aria-label="Cameras across">${[1, 2, 3, 4].map((n) => html`<button type="button" class="chip" data-act="cam-cols" data-n="${n}" aria-pressed="${cols === n}">${n} across</button>`)}</span>` : ""}
      <span class="btns" style="margin:0">
        ${cams.length ? html`<button type="button" class="btn ghost sm" data-act="pop-open" data-route="popout-cameras" data-name="ofc-pop-cameras" title="Open the cameras in their own window for a monitor">${icon("expand")}Wall window</button>` : ""}
        <button type="button" class="btn ghost sm" data-act="cam-help">${icon("info")}Setup guide</button>
        ${canSetCameras() ? html`<button type="button" class="btn sm" data-act="cam-edit">${icon("plus")}Add a camera</button>` : ""}</span>
    </div>
    ${big ? html`<div class="cam-focus">${camTile(big)}<p class="faint" style="margin:6px 0 0">Showing ${big.name} large. <button type="button" class="linkish" data-act="cam-big" data-id="">Back to all cameras</button></p></div>` : ""}
    ${cams.length ? html`<div class="cam-grid" style="--cam-cols:${cols}">${cams.filter((x) => x.id !== CAM.big).map((x) => camTile(x))}</div>`
      : html`<div class="panel empty-state"><p style="margin-top:0"><b>No cameras yet.</b> Add each camera by pasting its web address: from Blue Iris, Frigate, your recorder, or go2rtc for cameras that only speak RTSP. Any brand works if it can give a browser a picture or video.</p>
        <div class="btns">${canSetCameras() ? html`<button type="button" class="btn" data-act="cam-edit">${icon("plus")}Add a camera</button>` : html`<p class="faint">A security supervisor adds the cameras.</p>`}<button type="button" class="btn ghost" data-act="cam-help">${icon("info")}Setup guide</button></div></div>`}
  </section>`;
}
/** The first four, on the security desk. */
function securityDeskCameras() {
  const cams = camList();
  if (!cams.length) return canSetCameras() ? html`<section class="panel sec-desk-cams"><p><b>Cameras</b></p><p class="faint">Add your cameras to watch them here.</p><div class="btns"><a class="btn ghost sm" href="#security-cameras">${icon("plus")}Add cameras</a></div></section>` : "";
  return html`<section class="panel sec-desk-cams"><p style="display:flex;justify-content:space-between;align-items:center;margin-top:0"><b>Cameras</b><a href="#security-cameras">All ${cams.length}</a></p>
    <div class="cam-grid mini" style="--cam-cols:2">${cams.slice(0, 4).map((x) => camTile(x, { mini: true }))}</div></section>`;
}

Actions["cam-cols"] = (el) => { CAM.cols = +el.dataset.n; render(); };
Actions["cam-big"] = (el) => { CAM.big = CAM.big === el.dataset.id ? "" : el.dataset.id || ""; render(); scrollTo({ top: 0 }); };

/* ----- Adding and changing a camera ----- */
function camForm(cam = {}) {
  const locs = S.locations?.() || [];
  return html`<form data-form="cam-save" class="cam-form" novalidate>
    <input type="hidden" name="id" value="${cam.id || ""}">
    <label class="field"><span>Name</span><input type="text" name="name" value="${cam.name || ""}" placeholder="Main lobby" required maxlength="60"></label>
    <label class="field"><span>Web address</span><input type="url" name="url" value="${cam.url || ""}" placeholder="https://cams.yourchurch.org/stream.html?src=lobby" required data-input="cam-url" autocomplete="off" spellcheck="false">
      <small class="faint cam-hint">${cam.url ? camHint(cam.url, cam.kind) : "From Blue Iris, Frigate, your recorder, or go2rtc. It has to start with https://"}</small></label>
    <label class="field"><span>Kind</span><select name="kind" data-change="cam-url">${Object.entries(CAM_KINDS).map(([k, l]) => html`<option value="${k}" ${attr((cam.kind || "auto") === k, "selected")}>${l}</option>`)}</select></label>
    <div class="cam-two">
      <label class="field"><span>Where</span><input type="text" name="area" value="${cam.area || ""}" placeholder="North entrance" maxlength="60"></label>
      ${locs.length > 1 ? html`<label class="field"><span>Campus</span><select name="locationId"><option value="">Any</option>${locs.map((l) => html`<option value="${l.id}" ${attr(cam.locationId === l.id, "selected")}>${l.name}</option>`)}</select></label>` : ""}
      <label class="field"><span>Picture refresh (seconds)</span><input type="number" name="every" min="1" max="60" value="${cam.every || 2}"></label>
    </div>
    <div class="cam-test" aria-live="polite">${cam.url && !camProblem(cam.url) ? camTile({ ...cam, id: `test-${cam.id || "new"}` }, { mini: true }) : ""}</div>
    <div class="btns"><button class="btn">${cam.id ? "Save" : "Add camera"}</button>
      ${cam.id ? html`<button type="button" class="btn ghost" data-act="cam-remove" data-id="${cam.id}">Remove</button>` : ""}
      <button type="button" class="btn ghost" data-act="cam-help">Setup guide</button></div>
  </form>`;
}
function camHint(url, kind) {
  const p = camProblem(url); if (p) return p;
  const k = camKind(url, kind);
  return { snapshot: "Shows as a picture that refreshes.", mjpeg: "Shows as live motion JPEG.", hls: "Shows as HLS video, a few seconds behind.", go2rtc: "Shows go2rtc's player, about half a second behind.", page: "Shows the page itself. Some recorders don't allow that; if it stays blank, use a snapshot, MJPEG or go2rtc address instead." }[k];
}
Actions["cam-edit"] = (el) => {
  if (!canSetCameras()) return toast("A security supervisor adds and changes cameras.");
  const cam = el.dataset.id ? S.get("securityCameras", el.dataset.id) : {};
  openSheet(cam?.id ? `Change ${cam.name}` : "Add a camera", camForm(cam || {}));
  setTimeout(camHydrate, 0);
};
let camTestTimer = 0;
Inputs["cam-url"] = (el) => {
  const f = el.closest("form"), url = f.url.value.trim(), kind = f.kind.value;
  $(".cam-hint", f).textContent = url ? camHint(url, kind) : "It has to start with https://";
  clearTimeout(camTestTimer);
  camTestTimer = setTimeout(() => {
    const box = $(".cam-test", f); if (!box) return;
    box.innerHTML = url && !camProblem(url) ? flat(camTile({ id: "test-form", name: f.elements.name.value || "Test", url, kind, every: +f.every.value || 2 }, { mini: true })) : "";
    camHydrate();
  }, 500);
};
Forms["cam-save"] = (d) => {
  if (!canSetCameras()) return;
  if (!d.name) return toast("Give the camera a name");
  const p = camProblem(d.url); if (p) return toast(p);
  const rec = { name: d.name.slice(0, 60), url: d.url, kind: CAM_KINDS[d.kind] ? d.kind : "auto", area: d.area || "", locationId: d.locationId || null, every: Math.min(60, Math.max(1, +d.every || 2)), by: S.me().id, updatedAt: new Date().toISOString() };
  if (d.id && S.get("securityCameras", d.id)) S.update("securityCameras", d.id, rec);
  else S.add("securityCameras", { ...rec, order: camList().length });
  closeSheet(true); render(); toast(d.id ? "Camera saved" : "Camera added");
};
Actions["cam-remove"] = (el) => {
  const cam = S.get("securityCameras", el.dataset.id); if (!cam || !canSetCameras()) return;
  S.remove("securityCameras", cam.id); if (CAM.big === cam.id) CAM.big = "";
  closeSheet(true); render(); toast(`${cam.name} removed`);
};

/* ----- The setup guide ----- */
Actions["cam-help"] = () => openSheet("Setting up cameras", html`<div class="cam-help">
  <p>Every camera is added by its web address. The app shows any address a browser can show: a snapshot picture, live MJPEG, HLS video, or a go2rtc stream. Any brand works this way.</p>
  <h3>1. Find each camera's address</h3>
  <ul>
    <li><b>Blue Iris:</b> turn on its web server. Each camera has a snapshot address (<code>/image/</code> and the camera's short name) and a live MJPEG address (<code>/mjpg/</code>, the short name, then <code>/video.mjpg</code>).</li>
    <li><b>Frigate:</b> it includes go2rtc, so use go2rtc's address for each camera.</li>
    <li><b>Cameras that only give an rtsp:// address</b> (most IP cameras and recorders): install go2rtc on a computer at church that stays on, add each camera to it, and paste go2rtc's address for it, such as <code>https://cams.yourchurch.org/stream.html?src=lobby</code>.</li>
  </ul>
  <p><a class="btn ghost sm" href="https://github.com/AlexxIT/go2rtc/releases" target="_blank" rel="noopener">${icon("download")}Download go2rtc</a></p>
  <h3>2. Make it reachable over HTTPS</h3>
  <p>This app is secure (https://), so browsers won't show a camera at an http:// address. Put go2rtc or your recorder behind a free <a href="https://developers.cloudflare.com/tunnel/get-started/" target="_blank" rel="noopener">Cloudflare Tunnel</a>, which gives it an https:// address without opening ports on your router. Protect that address with a sign-in (Cloudflare Access) so only your team can open it.</p>
  <h3>3. Setup pages from the makers</h3>
  <div class="rows">${CAM_MAKERS.map(([name, url, note]) => html`<a class="row" href="${url}" target="_blank" rel="noopener"><span class="body"><span class="t">${name}</span><span class="s">${note}</span></span>${icon("expand")}</a>`)}</div>
  <p class="faint">Don't see your camera or recorder? Check its maker's website for "RTSP", "ONVIF", "snapshot URL" or "web server" instructions for your model.</p>
  <h3>Need help?</h3>
  <p>Email us at <a href="mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Help connecting our cameras")}">${SUPPORT_EMAIL}</a> with your camera or recorder brand and model, and we'll help you find the right address.</p>
</div>`, { wide: true });

/* ----- Hooking into Security Command and the wall window ----- */
{
  const base = Screens.security;
  Screens.security = (tail = "") => {
    const v = base(tail);
    return v && !v.redirect ? { ...v, after() { v.after?.(); camHydrate(); } } : v;
  };
  const pop = Screens.popout;
  Screens.popout = (tail = "") => {
    if (tail !== "cameras") return pop(tail);
    if (!canSeeCameras()) return { redirect: "home" };
    const cams = camList(), cols = cams.length <= 1 ? 1 : cams.length <= 4 ? 2 : cams.length <= 9 ? 3 : 4;
    return {
      title: `Cameras: ${S.church().name}`,
      page: html`<div class="pop pop-cams"><header class="pop-dash-head"><b>${S.church().name} cameras</b><span class="faint">${cams.length} ${cams.length === 1 ? "camera" : "cameras"}</span>
        <button class="btn ghost sm" data-act="pop-full">${icon("expand")}Full screen</button></header>
        <div class="cam-grid wall" style="--cam-cols:${cols}">${cams.map((x) => camTile(x, { mini: true }))}</div></div>`,
      after: camHydrate,
    };
  };
}
