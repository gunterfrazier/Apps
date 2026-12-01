// ---------- Router, layout and shared UI ----------
// Screens[name](tail) returns { title, back, tab, body } or { page } for full-bleed screens.
// Every view is reachable by a plain hash such as #sermon-abc12, so links and QR codes can point straight at it.

const Screens = {};
const Actions = {};
const Forms = {};
const Inputs = {};
const AdminScreens = {}; // admin sections with their own layouts, filled in by later files
let lastRoute = null;

function tabsFor() {
  return [
    { id: "home", label: "Home", icon: "home", on: true },
    { id: "word", label: "Word", icon: "word", on: S.on("sermons") || S.on("plans") },
    { id: "events", label: "Events", icon: "calendar", on: S.on("events") },
    { id: "connect", label: "Connect", icon: "people", on: S.on("classes") || S.on("groups") || S.on("prayer") || S.on("directory") },
    { id: "give", label: "Give", icon: "give", on: S.on("giving") },
  ].filter((t) => t.on);
}

function go(hash) { if (location.hash.slice(1) === hash) render(); else location.hash = hash; }
function splitRoute() {
  const h = location.hash.slice(1);
  // A church's web address (ourfaithfulchurch.com/riverside) with nothing after it: that church's landing page.
  if (!h && CHURCH_SITE) return { route: `site-${CHURCH_SITE.handle}`, head: "site", tail: CHURCH_SITE.handle };
  // A screen whose own name has a dash (#schedule-matrix) is that screen, not "schedule" with a detail.
  if (Screens[h]) return { route: h, head: h, tail: "" };
  const i = h.indexOf("-");
  return { route: h, head: i < 0 ? h : h.slice(0, i), tail: i < 0 ? "" : h.slice(i + 1) };
}

function normHex(v, fallback = PLATFORM.color) {
  const s = String(v || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) return "#" + s.slice(1).split("").map((c) => c + c).join("").toLowerCase();
  return fallback;
}
/** The Our Faithful dove: one filled silhouette (design/dove-mark.svg), colored by the theme. */
const OFC_MARK = `<svg class="ofc-mark" viewBox="0 0 310 382" aria-hidden="true"><path class="ofc-bird" d="M95.7 368.9 C101.1 355.8 111.7 337.8 118.4 330.3 C129.2 318.4 135.4 315.5 165.1 308.5 C186.8 303.4 198.2 299.8 210.3 294.0 C248.7 275.8 269.1 245.8 274.6 199.5 C278.2 169.4 283.7 160.7 301.7 156.1 L308.0 154.5 L298.8 147.0 C280.0 131.6 272.5 128.3 258.8 129.2 C237.5 130.7 219.5 148.9 207.9 181.0 L205.5 187.5 L204.9 175.5 C203.7 153.9 198.8 140.9 186.1 126.2 C174.6 112.9 160.7 103.9 131.9 91.1 C89.1 72.2 69.4 58.4 51.6 35.2 C45.1 26.6 37.5 12.0 36.5 6.1 C35.6 0.6 34.8 0.9 31.7 7.7 C26.9 18.7 25.6 24.7 25.6 37.0 C25.7 73.0 48.8 104.7 94.8 131.9 C100.7 135.4 106.8 139.1 108.5 140.2 L111.5 142.1 L108.5 141.4 C80.6 135.3 48.9 118.0 30.3 98.8 C20.5 88.7 6.1 65.7 6.0 60.1 C5.9 56.5 4.2 61.7 3.1 68.7 C-0.7 93.7 4.5 117.1 18.7 138.7 C24.9 148.2 45.2 167.8 56.6 175.3 C68.5 183.2 87.9 192.7 101.0 197.1 C106.2 198.8 110.7 200.5 111.0 200.7 C111.9 201.7 89.8 199.9 82.6 198.5 C60.0 193.8 36.7 182.5 20.3 168.3 L14.1 162.9 L15.9 168.2 C30.9 211.8 77.7 244.0 128.5 245.7 C149.4 246.4 162.3 243.1 173.8 234.2 C182.2 227.7 181.6 229.8 172.0 240.3 C158.0 255.5 139.6 267.4 114.5 277.3 C101.9 282.3 46.6 300.2 28.3 305.3 C19.7 307.7 19.5 306.5 32.0 321.5 C51.0 344.4 89.0 381.5 91.1 379.2 C91.5 378.8 93.6 374.2 95.7 368.9 Z"/></svg>`;
const brandWord = () => html`<p class="brand-word">${raw(OFC_MARK)}<span>${PLATFORM.name}</span></p>`;
function applyBrand() {
  const c = S.church();
  // The church's look (Admin, Appearance): fonts, corners, header, page color and its default mode; then its color.
  const color = typeof applyLook === "function" ? applyLook(c) : normHex(c?.color, PLATFORM.color);
  document.documentElement.style.setProperty("--brand", color);
  document.documentElement.style.setProperty("--on-brand", onColor(color));
  const theme = document.documentElement.dataset.theme || "auto";
  const meta = $('meta[name="theme-color"]');
  // The phone's status bar matches the page.
  const dark = theme === "dark" || (theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  if (meta) meta.content = theme === "sanctuary" ? "#000000" : dark ? "#101b2d" : theme === "sepia" ? "#f1e5ce" : "#f5f7fb";
  document.title = c ? `${c.name} | ${PLATFORM.name}` : PLATFORM.name;
}

const OPEN_ROUTES = ["welcome", "churches", "start", "church", "page", "site", "tag", "delete-account", "display", "pair", "bible", "reactivate", "help", "familylinks"];
// Screens that take a church ID after the dash (#give-riverside), so a QR code opens the right church.
const CHURCH_SCOPED = ["home", "give", "checkin", "parents", "serve", "live", "events", "classes", "groups", "connect"];
/** Which church a deep link belongs to, so links and QR codes switch the app to it. */
function churchForRoute(head, tail) {
  if (!tail) return null;
  if (CHURCH_SCOPED.includes(head) && S.state.churches[tail.split("~")[0]]) return tail.split("~")[0];
  if (head === "visit") return S.state.churches[tail] ? tail : null;
  if (head === "map") return Object.values(S.state.churches).find((c) => c.locations?.some((l) => l.id === tail.split("~")[0]))?.id || null;
  if (head === "register") { const [k, ...r] = tail.split("-"); return S.get(k === "event" ? "events" : "gatherings", r.join("-"))?.churchId || null; }
  if (head === "security" && tail.startsWith("message-")) {
    const id = tail.slice(8);
    const notice = S.state.notifications.find((n) => n.userId === S.me().id && n.radioMessageId === id);
    const cid = notice?.churchId || S.get("securityRadioMessages", id)?.churchId;
    return S.state.churches[cid] ? cid : null;
  }
  if (head === "news") {
    const announcement = S.get("news", tail);
    const notice = S.state.notifications.find((n) => n.userId === S.me().id && announcementIdInNotice(n) === tail);
    const cid = announcement?.churchId || notice?.churchId;
    return S.state.churches[cid] ? cid : null;
  }
  const kind = { event: "events", gathering: "gatherings", sermon: "sermons", outline: "docs", plan: "plans" }[head];
  return kind ? S.get(kind, tail)?.churchId || null : null;
}
function render() {
  OpeningSummary.eligible = false;
  const app = $("#app");
  let { route, head, tail } = splitRoute();
  document.documentElement.classList.toggle("overlay-page", head === "overlay");
  const owner = churchForRoute(head, tail);
  if (owner && owner !== S.state.current) { S.state.current = owner; S.save(); }
  const me = S.me();
  if (Backend.failed) { SecurityRadio.sync(head); app.innerHTML = flat(html`<div class="loading" role="alert"><div style="text-align:center;max-width:320px"><p>Can't reach ${PLATFORM.name} right now. Check your connection and try again.</p><button class="btn" data-act="reload">Try again</button></div></div>`); return; }
  // Back from an email sign-in link: Supabase finishes it as it starts.
  if (/^#(access_token|error)=/.test(location.hash) && !Backend.ready) { SecurityRadio.sync(head); app.innerHTML = flat(html`<div class="loading" role="status"><span class="ai-dot"></span>Signing you in...</div>`); return; }
  // A campus map opens for anyone with its link (a visitor scanning a sign); Screens.map loads a public location itself.
  // On a church's own subdomain only its public pages open; everything else (joining, signing in) is on the app's address,
  // where sign-ins and paired devices live.
  if (CHURCH_SITE?.subdomain && !["site", "page", "visit", "map"].includes(head)) { location.replace(`${APP_HOME}#${route}`); return; }
  // Game night on a player's phone: anyone with the code, signed in or not (98o-games-play.js).
  if (head === "play") { SecurityRadio.sync(head); document.body.classList.remove("presenting", "kiosk-mode"); document.title = "Game night"; app.innerHTML = flat(Screens.play(tail).page); return; }
  const signedOutOk = head === "page" || head === "site" || head === "tag" || head === "pair" || head === "map" || (head === "visit" && !!tail) || (head === "ticket" && !!tail) || head === "thanks";
  // A church device that lost its session signs itself back in. Until then it says so, rather than asking for a code.
  if (Backend.on && !Backend.user && head !== "pair" && DeviceSignin.get()) {
    const name = DeviceSignin.get().name || "This screen";
    app.innerHTML = flat(html`<div class="loading" role="status"><div class="reconnect"><span class="ai-dot"></span><p><b>${name} is signing back in.</b></p><p class="faint">It does this by itself as soon as it can reach the internet. No code needed.</p></div></div>`);
    SecurityRadio.sync(head); Backend.resumeDevice(); return;
  }
  // Signed out of a live site: email sign-in, and nothing below applies (the welcome form is for the browser-only preview).
  const mustSignIn = Backend.on && !Backend.user && !signedOutOk;
  if (mustSignIn) { if (head !== "signin") pendingRoute = pendingRoute || route; head = "signin"; tail = ""; }
  else if (Backend.on && !Backend.ready && !signedOutOk) { SecurityRadio.sync(head); app.innerHTML = flat(html`<div class="loading" role="status"><span class="ai-dot"></span>Loading your churches...</div>`); return; }
  else {
    // A church device only goes to its own screens.
    const away = head !== "pair" && deviceGate(head, tail);
    if (away) { go(away); return; }
    if (head === "display" || head === "stage" || head === "overlay") { Screens[head](tail); SecurityRadio.sync(head); return; }
    // Signed in with a code but no password yet (or resetting it): finish the account first.
    if (needsAccountSetup()) { if (head !== "setup") { if (head !== "home") pendingRoute = pendingRoute || route; head = "setup"; tail = ""; } }
    else if (Backend.ready && S.state.current && !Backend.loaded.has(S.state.current)) { Backend.loaded.add(S.state.current); Backend.pull().then(() => { Backend.subscribe(); render(); }); }
    else if (!me.name && head !== "welcome" && !signedOutOk && !thisDevice()) { pendingRoute = pendingRoute || route; head = "welcome"; tail = ""; }
    else if (!S.church() && !OPEN_ROUTES.includes(head) && !((head === "map" || head === "visit" || head === "ticket" || head === "thanks") && Backend.on && !Backend.user)) { head = "churches"; tail = ""; }
    // A deactivated church shows its primary account holder one screen: what's happening, and the way back.
    else if (S.church() && deactStatus() === "deactivated" && head !== "help" && !DEACT_OPEN.includes(head)) { head = "deactivated"; tail = ""; }
  }
  // Someone who can approve a kind of request never waits on their own.
  if (!Backend.on || Backend.ready) try { deactTick(); datesTick(); approveOwnRequests(); } catch (err) { console.error(err); }
  applyBrand();
  let view;
  // A feature the church turned off (Admin, Features) takes its screens with it.
  const off = typeof featureOffFor === "function" && !view0OK(head) ? featureOffFor(route) : null;
  if (off) { toast(`${MODULES.find(([k]) => k === off)[1]} is turned off at ${S.church().name}`); go("home"); return; }
  if (route !== lastRoute) noteReturn(lastRoute, route);
  try { view = (Screens[head] || Screens.home)(tail); }
  catch (err) { console.error(err); view = { title: "Something went wrong", body: html`<div class="panel" style="margin-top:16px"><p>This screen couldn't load. Your data is safe.</p><a class="btn" href="#home">Go home</a></div>` }; }
  if (view.redirect) { go(view.redirect); return; }
  document.body.classList.toggle("presenting", !!view.present);
  document.body.classList.toggle("kiosk-mode", !!view.kiosk);
  app.innerHTML = view.page ? flat(view.page) : flat(html`<a class="skip" href="#main" data-act="skip">${lang() === "es" ? "Saltar al contenido" : "Skip to content"}</a>
    ${typeof sideNav === "function" ? sideNav(view, head) : ""}
    ${view.present || view.kiosk ? "" : SANDBOX ? sandboxBar() : isTrainingChurch() ? trainingChurchBar(S.church()) : ""}
    ${view.present ? "" : offlineBar()}
    ${view.band ? view.band : bar(view.title, view.back)}
    ${typeof lookDraftBar === "function" ? lookDraftBar() : ""}
    <main class="view" id="main" tabindex="-1">${view.body}${view.present || view.kiosk || view.noFooter ? "" : pageFooter()}</main>
    ${tabs(view.tab)}`);
  if (route !== lastRoute) {
    // Going back to the list you came from puts you where you were in it; anywhere new starts at the top.
    const returning = lastRoute !== null && Returns.from[lastRoute] === route && Returns.scroll[route] != null;
    window.scrollTo(0, returning ? Returns.scroll[route] : 0);
    // Move keyboard and screen reader focus to the new screen, except on the first load.
    if (lastRoute !== null && !view.page) $("#main")?.focus({ preventScroll: true });
    lastRoute = route;
  }
  if (typeof desktopClasses === "function") desktopClasses(view, head);
  view.after?.();
  if (typeof wsBar === "function") wsBar();
  if (typeof secToolbarDraw === "function") secToolbarDraw();
  if (typeof hydrateColorSuggestions === "function") hydrateColorSuggestions();
  if (typeof Player !== "undefined") Player.syncUI(head, view);
  SecurityRadio.sync(head);
  sandboxAfterRender(head);
  OpeningSummary.eligible = !view.page && !view.kiosk && !view.present &&
    !["signin", "setup", "deactivated", "security", "safety-status", "station", "register", "ticket", "thanks", ...OPEN_ROUTES].includes(head);
  OpeningSummary.show();
}
let pendingRoute = null;

/** Where each screen was opened from, and how far down each screen was scrolled, for this tab's session. A detail
 *  screen's back button returns to the list or Home it came from, at the same place, with the same filters. */
const Returns = (() => { try { return { from: {}, scroll: {}, ...JSON.parse(sessionStorage.getItem("of-returns") || "{}") }; } catch { return { from: {}, scroll: {} }; } })();
function noteReturn(from, to) {
  if (from == null || from === to) return;
  Returns.scroll[from] = window.scrollY;
  if (Returns.from[from] !== to) Returns.from[to] = from;
  try { sessionStorage.setItem("of-returns", JSON.stringify(Returns)); } catch { /* private mode */ }
}
/** The back target for a detail screen: the screen it was opened from, if that's one of `from` (route heads), else `fallback`. */
function returnTo(fallback, from) {
  const prev = Returns.from[location.hash.slice(1) || "home"];
  return prev && from.includes(prev.split("-")[0]) ? prev : fallback;
}

/** Screens a turned-off feature never hides: Admin and the device screens. */
const view0OK = (head) => ["admin", "me", "home", "settings", "display", "stage", "overlay", "pair", "signin"].includes(head) && !/^admin-(rooms|boards|visitpage|map|welcome|security|prayer|giving|campaigns|checkin)/.test(location.hash.slice(1));
/** The right side of every screen's header: Notifications with its count, and one menu (Messages, Me, Workspaces,
 *  Switch church). Safety adds its SOS button in front (98b-safety.js). */
function headerIcons() {
  if (!S.church()) return html`<a class="me-link" href="#me" aria-label="Me">${avatar(S.me())}</a>`;
  const pending = pendingAlerts(), unread = pending.news.length + pending.alerts.length;
  return html`<a class="icon-btn" href="#alerts" aria-label="Notifications${unread ? `, ${unread} unread` : ""}">${icon("bell")}${unread ? html`<span class="dot">${unread}</span>` : ""}</a>${homeMenuButton()}`;
}
function bar(title, back) {
  return html`<header class="bar"><div class="wrap">
    ${back ? html`<a class="icon-btn" href="#${back}" aria-label="Back">${icon("back")}</a>` : S.church() ? html`<a href="#home" aria-label="Home" class="me-link">${churchMark(S.church(), 34)}</a>` : ""}
    <h1>${title}</h1>${headerIcons()}
  </div></header>`;
}
function avatar(person, cls = "") { return html`<span class="avatar ${cls}" style="background:${personColor(person.id || person.name)}">${initials(person.name)}</span>`; }
/** The church's logo if it uploaded one, otherwise its initials on its color. */
function churchMark(c, size = 44) {
  if (c.logo) return html`<img class="logo-mark" src="${c.logo}" alt="" style="width:${size}px;height:${size}px">`;
  return html`<span class="monogram" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;background:${c.color};color:${onColor(c.color)}">${initials(c.name)}</span>`;
}

function tabs(active) {
  if (!S.church()) return "";
  const list = tabsFor();
  // The current tab: the one the screen names, or failing that the tab that covers this screen (a church can pick Groups as a tab).
  const head = splitRoute().head, current = list.some((t) => t.id === active) ? active : list.find((t) => t.screens?.includes(head))?.id;
  return html`<nav class="tabs" aria-label="Main"><div class="wrap" style="grid-template-columns:repeat(${list.length},1fr)">${list.map((t) => t.id === "more"
    ? html`<a href="#" role="button" data-act="tab-more">${icon(t.icon)}<span>${t.label}</span></a>`
    : html`<a href="#${t.route || t.id}" ${attr(t.id === current, 'aria-current="page"')}>${icon(t.icon)}<span>${t.label}</span></a>`)}</div></nav>`;
}

function seg(items, current, { label = "Sections", className = "" } = {}) {
  const list = items.filter((x) => x[2] !== false);
  if (list.length < 2) return "";
  return html`<nav class="seg ${list.length > 4 ? "seg-many" : ""} ${className}" aria-label="${label}">${list.map(([hash, text]) => html`<a href="#${hash}" ${attr(hash === current, 'aria-current="page"')}>${text}</a>`)}</nav>`;
}

/** Location filter chip, shown when the person can see more than one location. */
function campusChip(onDark) {
  const locs = S.visibleLocations();
  if (locs.length < 2) return "";
  const cur = S.campus();
  return html`<button class="campus-chip ${onDark ? "on-dark" : ""}" data-act="pick-campus">${icon("pin")}${cur === "all" ? "All locations" : locName(cur)}${icon("down")}</button>`;
}
Actions["pick-campus"] = () => {
  const cur = S.campus();
  openSheet("Show me", html`<div class="rows">${[{ id: "all", name: "All locations", code: "" }, ...S.visibleLocations()].map((l) => html`
    <button class="row" data-act="set-campus" data-id="${l.id}"><span class="lead-ic">${icon(l.id === "all" ? "globe" : l.visibility === "private" ? "lock" : "pin")}</span>
    <span class="body"><span class="t">${l.name}</span>${l.code ? html`<span class="s">${l.code}${l.visibility === "private" ? ", private" : ""}${l.address ? `, ${l.address}` : ""}</span>` : ""}</span>${l.id === cur ? icon("check") : ""}</button>`)}</div>`);
};
Actions["set-campus"] = (el) => { S.setCampus(el.dataset.id); closeSheet(true); render(); };

function empty(text, action) { return html`<div class="empty"><p>${text}</p>${action || ""}</div>`; }
function demoNote(text) { return html`<div class="demo-note">${icon("info")}<div>${text}</div></div>`; }
function mapLink(address) { return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`; }
function ext(href, label, cls = "btn ghost sm", ic) {
  if (String(href).startsWith("#")) return html`<a class="${cls}" href="${href}">${ic ? icon(ic) : ""}${label}</a>`;
  return html`<a class="${cls}" href="${href}" target="_blank" rel="noopener">${ic ? icon(ic) : ""}${label}</a>`;
}
function locationOptions(selected, allLabel = "All locations (church-wide)") {
  return html`<option value="">${allLabel}</option>${S.visibleLocations().map((l) => html`<option value="${l.id}" ${attr(l.id === selected, "selected")}>${l.name} (${l.code})</option>`)}`;
}

// ---------- Embeds and video ----------
/** Turns a share link from YouTube, Vimeo or Facebook into the address that can be framed. */
function embedSrc(url) {
  try {
    const u = new URL(url);
    const h = u.hostname.replace(/^www\.|^m\./, "");
    if (h === "youtu.be") return `https://www.youtube.com/embed/${u.pathname.slice(1)}`;
    if (h.endsWith("youtube.com")) {
      if (u.searchParams.get("v")) return `https://www.youtube.com/embed/${u.searchParams.get("v")}`;
      const live = u.pathname.match(/^\/live\/([\w-]+)/); if (live) return `https://www.youtube.com/embed/${live[1]}`;
      const ch = u.pathname.match(/^\/channel\/([\w-]+)/); if (ch) return `https://www.youtube.com/embed/live_stream?channel=${ch[1]}`;
      if (u.pathname.startsWith("/embed/")) return url;
    }
    if (h === "vimeo.com") { const ev = u.pathname.match(/^\/event\/(\d+)/); if (ev) return `https://vimeo.com/event/${ev[1]}/embed`; const v = u.pathname.match(/^\/(\d+)/); if (v) return `https://player.vimeo.com/video/${v[1]}`; }
    if (h.endsWith("facebook.com")) return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false`;
    return url;
  } catch { return url; }
}
const isMediaFile = (url) => /\.(mp4|webm|m3u8|mp3|m4a|ogg)(\?|$)/i.test(url || "");
/** Shows another site inside the app on your own website. The preview can't frame other sites, so it shows a link instead. */
function embedView(url, title = "", { height = 380, video = false } = {}) {
  if (!isUrl(url)) return "";
  if (IN_PREVIEW) {
    let host = url; try { host = new URL(url).hostname.replace(/^www\./, ""); } catch {}
    return html`<a class="embed-card" href="${url}" target="_blank" rel="noopener"><span class="lead-ic">${icon(video ? "play" : "link")}</span><span class="body"><span class="t">${title || host}</span><span class="s">Opens ${host}. It shows inside the app once it's on your own website.</span></span>${icon("chev")}</a>`;
  }
  if (video && isMediaFile(url)) return html`<video class="embed" src="${url}" controls playsinline style="height:auto;aspect-ratio:16/9"></video>`;
  return html`<iframe class="embed" src="${embedSrc(url)}" title="${title || "Embedded page"}" style="${video ? "aspect-ratio:16/9;height:auto" : `height:${height}px`}" loading="lazy" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-presentation"></iframe>`;
}

// ---------- Files ----------
/** Saves a generated file: through Claude's downloads in the preview, or a normal download on your own website. */
async function saveFile(filename, data) {
  if (IN_PREVIEW) {
    try {
      const d = await window.claude?.use?.("downloads");
      if (!d) throw { code: "unavailable" };
      await d.save({ filename, data }); toast("Saved");
    } catch (e) { if (e?.code !== "declined") toast("Downloads aren't available here"); }
    return;
  }
  const blob = data instanceof Blob ? data : new Blob([data]);
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- Sheet (bottom dialog) ----------
let sheetReturn = null;
function openSheet(title, body, opts = {}) {
  closeSheet(true);
  sheetReturn = document.activeElement;
  const scrim = document.createElement("div");
  // On a computer (the desktop layout), a sheet is a drawer on the right: the page stays visible and usable beside it,
  // so picking another item just changes what the drawer shows. Phones and full-screen pages keep the sheet.
  const drawer = document.body.classList.contains("has-side") && typeof isDesktop === "function" && isDesktop();
  scrim.className = `scrim${drawer ? " drawer" : ""}`; scrim.id = "scrim";
  scrim.innerHTML = flat(html`<div class="sheet ${opts.wide ? "wide" : ""}" role="dialog" aria-modal="${drawer ? "false" : "true"}" aria-labelledby="sheet-title"><div class="grip"></div>
    <div class="sheet-head"><h2 id="sheet-title">${title}</h2><button class="icon-btn" data-act="close-sheet" aria-label="Close">${icon("x")}</button></div>
    ${body}</div>`);
  scrim.addEventListener("click", (e) => { if (e.target === scrim) closeSheet(); });
  document.body.appendChild(scrim);
  document.body.classList.add(drawer ? "drawer-open" : "sheet-open");
  const first = opts.focus ? $(opts.focus, scrim) : $("input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([type=file]), textarea, select", scrim);
  (first || $(".sheet", scrim)).focus?.({ preventScroll: true });
}
function closeSheet(silent) {
  const s = $("#scrim"); if (!s) return;
  s.remove(); document.body.classList.remove("sheet-open", "drawer-open");
  if (!silent) {
    sheetReturn?.focus?.();
    queueMicrotask(() => OpeningSummary.show());
  }
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });

let toastTimer = 0;
function toast(msg) {
  const t = $("#toast"); if (!t) return;
  t.textContent = msg; t.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 2600);
}

/** Copy from a click; if the browser refuses, show the text so it can be copied by hand. */
async function copyText(text, done = "Copied") {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch {
    openSheet("Copy this", html`<textarea readonly style="min-height:160px">${text}</textarea><p class="faint">Select the text and copy it.</p>`, { focus: "textarea" });
    $("#scrim textarea")?.select();
  }
}

// ---------- Birthday picker ----------
// Month, day and year boxes. Type into them (3, 03, Mar or March; 7; 2016 or 16) or tap the arrow on each for the
// phone's own list. A hidden field carries the date as YYYY-MM-DD, so forms read it like any other date field.
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_NAMES_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const monthName = (n) => (lang() === "es" ? MONTH_NAMES_ES[n - 1].replace(/^./, (ch) => ch.toUpperCase()) : MONTH_NAMES[n - 1]);
function birthdayField(name, label, value = "", hint = "") {
  const [y, m, d] = /^\d{4}-\d{2}-\d{2}$/.test(value || "") ? value.split("-").map(Number) : [];
  const nowY = yearOf();
  const part = (key, ph, val, options, auto, mode, max) => html`<span class="bd-part">
    <input type="text" inputmode="${mode}" placeholder="${ph}" aria-label="${label}: ${ph.toLowerCase()}" value="${val}" autocomplete="${auto}" maxlength="${max}" data-bd="${key}" data-input="bd-type" data-change="bd-done">
    <select tabindex="-1" aria-label="Choose the ${ph.toLowerCase()}" data-bd-pick="${key}" data-change="bd-pick"><option value="">${ph}</option>${options}</select>${icon("down")}</span>`;
  const opt = (v, text, on) => html`<option value="${v}" ${attr(on, "selected")}>${text}</option>`;
  return html`<div class="field bd-field" role="group" aria-label="${label}"><span>${label}</span>
    <input type="hidden" name="${name}" value="${y ? value : ""}">
    <div class="bd-row">
      ${part("m", "Month", m ? monthName(m) : "", MONTH_NAMES.map((n, i) => opt(i + 1, n, i + 1 === m)), "bday-month", "text", 9)}
      ${part("d", "Day", d || "", Array.from({ length: 31 }, (_, i) => opt(i + 1, i + 1, i + 1 === d)), "bday-day", "numeric", 2)}
      ${part("y", "Year", y || "", Array.from({ length: 111 }, (_, i) => opt(nowY - i, nowY - i, nowY - i === y)), "bday-year", "numeric", 4)}</div>
    ${hint ? html`<small>${hint}</small>` : ""}<small class="bd-msg" aria-live="polite"></small></div>`;
}
/** Reads one box: a number, 0 when empty, or -1 when it can't be a date part (yet). */
function bdParse(key, raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/\.$/, "");
  if (!s) return 0;
  if (key === "m") {
    if (/^\d{1,2}$/.test(s)) return +s >= 1 && +s <= 12 ? +s : -1;
    const hits = [MONTH_NAMES, MONTH_NAMES_ES].flatMap((list) => list.map((n, i) => (n.toLowerCase().startsWith(s) ? i + 1 : 0))).filter(Boolean);
    return new Set(hits).size === 1 ? hits[0] : -1;
  }
  if (!/^\d+$/.test(s)) return -1;
  if (key === "d") return +s >= 1 && +s <= 31 ? +s : -1;
  const nowY = yearOf();
  if (s.length === 2) return 2000 + +s <= nowY ? 2000 + +s : 1900 + +s;
  return s.length === 4 && +s >= nowY - 120 && +s <= nowY ? +s : -1;
}
/** Puts the boxes together into the hidden date. Returns what's wrong, if anything ("" when it's fine or empty). */
function bdCompose(field) {
  const box = (k) => $(`[data-bd=${k}]`, field), [m, d, y] = ["m", "d", "y"].map((k) => bdParse(k, box(k).value));
  ["m", "d", "y"].forEach((k, i) => { const sel = $(`[data-bd-pick=${k}]`, field); sel.value = [m, d, y][i] > 0 ? String([m, d, y][i]) : ""; });
  const hidden = $("input[type=hidden]", field), msg = $(".bd-msg", field);
  let problem = "";
  if (!m && !d && !y) hidden.value = "";
  else if (m <= 0 || d <= 0 || y <= 0) { hidden.value = ""; problem = m < 0 ? "Choose a month from the list, or type 1 to 12." : d < 0 ? "The day is a number from 1 to 31." : y < 0 ? "Type the year with four digits, like 2016." : "Enter the month, day and year."; }
  else {
    const day = `${y}-${pad2(m)}-${pad2(d)}`;
    if (d > daysInMonth(y, m)) { hidden.value = ""; problem = `${MONTH_NAMES[m - 1]} doesn't have ${d} days.`; }
    else if (day > today()) { hidden.value = ""; problem = "That date hasn't happened yet."; }
    else hidden.value = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  const age = hidden.value ? ageFrom(hidden.value) : null;
  // Once a problem has been pointed out, keep the message current as it's fixed; otherwise show the age, or nothing.
  if (problem) msg.textContent = msg.classList.contains("bad") ? problem : "";
  else { msg.classList.remove("bad"); msg.textContent = age != null ? (age < 1 ? "Under a year old" : `Age ${age}`) : ""; }
  return problem;
}
Inputs["bd-type"] = (el) => {
  const field = el.closest(".bd-field"), key = el.dataset.bd, v = el.value.trim();
  bdCompose(field);
  // Move on once a box can't take more: two digits, or a digit no longer number starts with. Names wait for the next box.
  const next = key === "m" ? "d" : key === "d" ? "y" : null;
  if (next && /^\d+$/.test(v) && bdParse(key, v) > 0 && (v.length === 2 || (key === "m" ? +v > 1 : +v > 3))) $(`[data-bd=${next}]`, field).focus();
};
Inputs["bd-done"] = (el) => {
  const field = el.closest(".bd-field"), n = bdParse(el.dataset.bd, el.value);
  if (el.dataset.bd === "m" && n > 0) el.value = monthName(n);
  if (el.dataset.bd === "y" && n > 0) el.value = String(n);
  const problem = bdCompose(field), msg = $(".bd-msg", field);
  // Point out a problem once the last box is filled or left, not while someone is still typing.
  if (problem && (el.dataset.bd === "y" || $("[data-bd=y]", field).value)) { msg.classList.add("bad"); msg.textContent = problem; }
};
Inputs["bd-pick"] = (el) => {
  const field = el.closest(".bd-field"), key = el.dataset.bdPick, box = $(`[data-bd=${key}]`, field);
  box.value = !el.value ? "" : key === "m" ? monthName(+el.value) : el.value;
  Inputs["bd-done"](box);
};
/** For a form's submit: a birthday that's started but not finished, or not a real date. */
function birthdayProblem(form, name) {
  const field = $(`input[type=hidden][name="${name}"]`, form)?.closest(".bd-field");
  if (!field) return "";
  const problem = bdCompose(field);
  if (problem) { const msg = $(".bd-msg", field); msg.classList.add("bad"); msg.textContent = problem; $("[data-bd=m]", field).focus(); }
  return problem;
}

// ---------- Event delegation ----------
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  e.preventDefault();
  const fn = Actions[el.dataset.act];
  if (fn) fn(el, e); else console.warn("No action", el.dataset.act);
});
document.addEventListener("submit", (e) => {
  const f = e.target.closest("form[data-form]");
  if (!f) return;
  e.preventDefault();
  const fd = new FormData(f);
  const data = {};
  for (const [k, v] of fd) data[k] = typeof v === "string" ? v.trim() : v;
  const fn = Forms[f.dataset.form];
  if (fn) fn(data, f, fd);
});
document.addEventListener("input", (e) => { const el = e.target.closest("[data-input]"); if (el) Inputs[el.dataset.input]?.(el, e); });
document.addEventListener("change", (e) => { const el = e.target.closest("[data-change]"); if (el) Inputs[el.dataset.change]?.(el, e); });

Actions["close-sheet"] = () => closeSheet();
Actions["skip"] = () => $("#main")?.focus();
Actions["reload"] = () => location.reload();
Actions["go"] = (el) => { closeSheet(true); go(el.dataset.to); };
Actions["copy"] = (el) => copyText(el.dataset.text, el.dataset.done || "Copied");

/** Show an inline error on a form instead of an alert. */
function formError(form, msg) {
  let e = $(".err", form);
  if (!e) { e = document.createElement("p"); e.className = "err"; e.setAttribute("role", "alert"); form.appendChild(e); }
  e.textContent = msg;
}
/** A filter that hides rows whose text doesn't match, without re-rendering (keeps focus in the search box). */
Inputs["filter-rows"] = (el) => {
  const q = el.value.trim().toLowerCase();
  const list = $(el.dataset.target);
  let shown = 0;
  $$("[data-search]", list).forEach((r) => { const hit = r.dataset.search.toLowerCase().includes(q); r.hidden = !hit; if (hit) shown++; });
  const none = $(el.dataset.empty); if (none) none.hidden = shown > 0;
};
/** Image picker used by forms: resizes the picture and stores it in a hidden field named by data-field. */
Inputs["pick-image"] = async (el) => {
  const file = el.files?.[0]; if (!file) return;
  const form = el.closest("form");
  try {
    if (el.dataset.logo) { el.value = ""; return await logoFieldPut(form, el.dataset.field, await readImage(file, +(el.dataset.max || 512), 1, { preserveTransparency: true, type: "image/png" })); }
    imageFieldSet(form, el.dataset.field, await readImage(file, +(el.dataset.max || 1400)));
  } catch (e) { formError(form, e.message); }
};
Actions["clear-image"] = (el) => imageFieldSet(el.closest("form"), el.dataset.field, "");
/** Puts a picture (or nothing) into an image field: the hidden value, the preview and the buttons that go with it. */
function imageFieldSet(form, name, url) {
  const field = $(`input[name="${name}"]`, form); if (!field) return;
  field.value = url; field.dispatchEvent(new Event("input", { bubbles: true }));
  const prev = $(`[data-preview="${name}"]`, form); if (prev) prev.innerHTML = url ? `<img src="${esc(url)}" alt="">` : "";
  imageFieldChanged(form, name, url);
}
/** After an image field changes: its Crop button, and the colors in the new picture. */
function imageFieldChanged(form, name, url) {
  const crop = $(`[data-act="crop-image"][data-field="${name}"]`, form); if (crop) crop.hidden = !url;
  const clean = $(`[data-act="logo-clean"][data-field="${name}"]`, form); if (clean) clean.hidden = !url;
  const undo = $(`[data-act="logo-undo"][data-field="${name}"]`, form);
  if (undo) undo.hidden = !url || !LogoOriginal.has(url);
  const box = $(`[data-colors-for="${name}"]`, form);
  if (box) { box.innerHTML = url ? flat(html`<div class="cp-suggest" data-suggest-src="${url}" data-suggest-label="Colors in this picture"></div>`) : ""; hydrateColorSuggestions(box); }
}
/** A picture field. With { logo: true } the picture is kept as a PNG and a plain background is cleared automatically. */
function imageField(name, label, value, hint, max, { logo = false } = {}) {
  return html`<div class="field"><span>${label}</span><input type="hidden" name="${name}" value="${value || ""}">
    <div class="img-preview ${logo ? "logo-preview" : ""}" data-preview="${name}">${value ? html`<img src="${value}" alt="">` : ""}</div>
    <div class="btns" style="margin-top:6px"><label class="btn ghost sm">${icon("image")}Choose image<input type="file" accept="image/*" class="sr" data-change="pick-image" data-field="${name}" ${attr(max, `data-max="${max}"`)} ${attr(logo, "data-logo=\"1\"")}></label>
    ${mediaFindBtn(name, "image", max || 1400)}
    <button type="button" class="btn ghost sm" data-act="crop-image" data-field="${name}" ${attr(!value, "hidden")}>${icon("expand")}Crop</button>
    ${logo ? html`<button type="button" class="btn ghost sm" data-act="logo-clean" data-field="${name}" ${attr(!value, "hidden")}>Remove background</button>
    <button type="button" class="btn ghost sm" data-act="logo-undo" data-field="${name}" hidden>Undo background removal</button>` : ""}
    <button type="button" class="btn ghost sm" data-act="clear-image" data-field="${name}">Remove</button></div>${hint ? html`<small>${hint}</small>` : ""}
    <div class="img-colors" data-colors-for="${name}">${value ? html`<div class="cp-suggest" data-suggest-src="${value}" data-suggest-label="Colors in this picture"></div>` : ""}</div></div>`;
}
// A tab bar that scrolls sideways on a phone keeps the current tab in view.
new MutationObserver(() => {
  document.querySelectorAll('.seg [aria-current="page"], .seg [aria-pressed="true"]').forEach((t) => {
    const bar = t.closest(".seg"); if (!bar || bar.scrollWidth <= bar.clientWidth || bar.dataset.centered === t.textContent) return;
    bar.dataset.centered = t.textContent;
    const at = t.getBoundingClientRect().left - bar.getBoundingClientRect().left + bar.scrollLeft;
    bar.scrollLeft = Math.max(0, at - (bar.clientWidth - t.offsetWidth) / 2);
  });
}).observe(document.documentElement, { childList: true, subtree: true });

// ----- Someone is in the middle of something -----
// A form someone has started filling in (and not submitted) is "dirty" until the page redraws it. A redraw that nobody
// asked for, such as another tab saving, waits while a form is dirty, a sheet is open or a field has the cursor, so it
// can't throw away choices not saved yet. The page catches up at its next redraw.
const dirtyForms = new WeakSet();
const markDirty = (e) => { const f = e.target.closest?.("form"); if (f && !f.matches("[data-desk-auto]") && !e.target.matches?.("[type=search]")) dirtyForms.add(f); };
document.addEventListener("input", markDirty, true);
document.addEventListener("change", markDirty, true);
function pageBusy() {
  return !!document.getElementById("scrim") || !!document.activeElement?.matches?.("input, textarea, select, [contenteditable]")
    || [...document.querySelectorAll("#app form")].some((f) => dirtyForms.has(f));
}
