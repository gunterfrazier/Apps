// Clicks through every feature at phone size and fails on any script error.
// Run: node build.mjs && node test/smoke.mjs   (needs Playwright; set CHROME=/path/to/chrome if it can't find a browser)
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeObs } from "./fake-obs.mjs";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(process.env.PLAYWRIGHT_DIR || "/opt/npm-tools/node_modules", "playwright")); }

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "dist");
const shots = join(here, "..", ".shots");
mkdirSync(shots, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".jpg": "image/jpeg" };
const recordings = new Map();
function silentWav(seconds) {
  const audio = Buffer.alloc(44 + 8000 * 2 * seconds);
  audio.write("RIFF", 0); audio.writeUInt32LE(audio.length - 8, 4); audio.write("WAVEfmt ", 8);
  audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(8000, 24); audio.writeUInt32LE(16000, 28); audio.writeUInt16LE(2, 32);
  audio.writeUInt16LE(16, 34); audio.write("data", 36); audio.writeUInt32LE(audio.length - 44, 40);
  return audio;
}
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const recording = recordings.get(path);
  if (recording) {
    const { type, body } = recording;
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
    const start = range ? +range[1] : 0;
    const end = range?.[2] ? Math.min(+range[2], body.length - 1) : body.length - 1;
    res.writeHead(range ? 206 : 200, {
      "content-type": type, "content-length": end - start + 1, "accept-ranges": "bytes",
      ...(range ? { "content-range": `bytes ${start}-${end}/${body.length}` } : {}),
    });
    return res.end(body.subarray(start, end + 1));
  }
  // As Cloudflare serves it: a church subdomain gets the app (the church-sites Worker); an address with no file of its
  // own (a church's /riverside-marietta, a tag's /t/give) gets the website, which sends it on to the app.
  const sub = /^[a-z0-9-]+\.localhost$/.test((req.headers.host || "").split(":")[0]);
  let p = join(root, (sub ? `/app${path}` : path).replace(/\/$/, "/index.html"));
  if (!sub && /^\/(t\/)?[A-Za-z0-9-]+\/?$/.test(path) && !existsSync(p)) p = join(root, "index.html");
  // Leave out config.js so the test runs in browser-only mode with the sample churches.
  if (!p.startsWith(root) || !existsSync(p) || p.endsWith("config.js")) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p));
}).listen(0);
// The website is at the root; the app is at /app/.
const siteBase = `http://localhost:${server.address().port}/`;
const base = `${siteBase}app/`;

const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined) });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
// Device voices, simulated: headless Chrome has none. Each utterance "plays" for 250 ms and is logged in window.__spoken.
await ctx.addInitScript(() => {
  const voices = [["Fred", "en-US", true, true], ["Google US English", "en-US", false], ["Samantha", "en-US", true], ["Ava (Premium)", "en-US", true, false, "com.apple.voice.premium.en-US.Ava"], ["Paulina", "es-MX", true], ["Bubbles", "en-US", true]]
    .map(([name, lang, localService, isDefault = false, voiceURI = name]) => ({ name, lang, localService, default: isDefault, voiceURI }));
  const spoken = (window.__spoken = []), synth = new EventTarget();
  let queue = [], now = null, timer = null;
  const next = () => { now = queue.shift() || null; if (!now) return; timer = setTimeout(() => { const u = now; now = null; u.onend?.({}); next(); }, 250); };
  synth.getVoices = () => voices;
  synth.speak = (u) => { if (u.text.trim()) spoken.push({ text: u.text, voice: u.voice?.name || null, rate: u.rate }); queue.push(u); if (!now) next(); };
  synth.cancel = () => { clearTimeout(timer); const all = [now, ...queue].filter(Boolean); now = null; queue = []; all.forEach((u) => u.onerror?.({ error: "canceled" })); };
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(text) { Object.assign(this, { text, voice: null, lang: "", rate: 1, pitch: 1, volume: 1 }); } };
});
const page = await ctx.newPage();
page.setDefaultTimeout(+process.env.STEP_TIMEOUT || 8000);
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|Failed to load resource|ERR_/.test(m.text())) errors.push(`console: ${m.text()}`); });
await page.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());

let current = "";
// ONLY="part of a step's name" runs just the sign-up steps and the steps that match (for working on one step).
// Separate several with | to run the steps a later one depends on, like ONLY="household|classes and kids".
const ONLY = process.env.ONLY || "";
const tabShots = []; // pictures of the tabs a step opened, taken as they closed
const step = async (name, fn) => { if (ONLY && !["welcome", "join as basic member"].includes(name) && !ONLY.split("|").some((o) => name.includes(o))) return; current = name; tabShots.length = 0; try { await fn(); } catch (e) {
  tabShots.forEach((img, i) => writeFileSync(join(shots, `fail-${name.replace(/\W+/g, "-")}-tab${i + 1}.png`), img)); const lines = e.message.split("\n"), waiting = lines.find((l) => /waiting for/.test(l)); errors.push(`${name}: ${lines[0]}${waiting ? ` (${waiting.replace(/\x1b\[[0-9;]*m/g, "").trim()})` : ""}`); await shot(`fail-${name.replace(/\W+/g, "-")}`).catch(() => {}); } };
const shot = (name) => page.screenshot({ path: join(shots, `${name}.png`), fullPage: true });
const goTo = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(90); };
const text = () => page.textContent("#app");
const expectText = async (s) => { const t = await text(); if (!t.includes(s)) throw new Error(`expected "${s}" on #${await page.evaluate(() => location.hash.slice(1))}`); };
const sheetSubmit = () => page.click("#scrim form button.btn:not([type=button])");
const sheetGone = () => page.waitForSelector("#scrim", { state: "detached", timeout: 4000 });

await page.goto(base + "?debug#event-riverside-e1");
await step("welcome", async () => {
  await shot("01-welcome");
  await page.fill("input[name=name]", "Wes Parker");
  await page.fill("input[name=email]", "wes@example.com");
  await page.click("form[data-form=welcome] button");
  await page.waitForSelector("h1:has-text('Thanksgiving potluck')"); // the link they arrived with
  // "Are you at church?" pops up during real service times; only its own step below should see it.
  await page.evaluate(() => { __app.S.state.prefs ||= {}; __app.S.state.prefs.askPresence = false; __app.S.save(); });
});
await step("join as basic member", async () => {
  await goTo("church-riverside"); await page.click("[data-act=join-church]");
  await page.click('#scrim [data-act=join-with-status][data-status="returning"]'); await sheetGone();
  await page.waitForSelector('a[href="#welcomeback"]');
  await page.waitForSelector(".home-top"); await shot("02-home");
  await goTo("me"); await expectText("Member");
  if (await page.$('a[href="#admin"]')) throw new Error("a new member should not see Admin");
});
await step("visitor attendance milestones", async () => {
  await goTo("home");
  try {
    const visit = async (count) => page.evaluate((count) => {
      const { S } = __app;
      S.state.churchAttendeeTypes.riverside = "first";
      S.state.presence = S.state.presence.filter((r) => !r.id.startsWith("milestone-test-"));
      for (let index = 0; index < count; index++) {
        const date = `2025-01-0${index + 1}`;
        S.state.presence.push({ id: `milestone-test-${index}`, churchId: "riverside", date,
          userId: S.me().id, serviceKey: `${date}T09:00@riverside-main` });
      }
      __app.render();
    }, count);
    await visit(0);
    await page.getByRole("heading", { name: "New here?" }).waitFor();
    if (await page.$('a[href="#welcomeback"]')) throw new Error("Welcome back shown before the first visit");
    await visit(1);
    await page.getByRole("heading", { name: "New here?" }).waitFor();
    await page.locator('a[href="#welcomeback"]').waitFor();
    await visit(2);
    if (await page.getByRole("heading", { name: "New here?" }).count() || await page.locator('a[href="#visit"]').count()) throw new Error("First-visit links stayed after two visits");
    await page.click('a[href="#welcomeback"]', { timeout: 4000 })
    await page.getByRole("heading", { name: "How to become a member" }).waitFor();
  } finally {
    await page.evaluate(() => {
      const { S } = __app;
      S.state.churchAttendeeTypes.riverside = "returning";
      S.state.presence = S.state.presence.filter((r) => !r.id.startsWith("milestone-test-"));
      S.save();
    });
    await goTo("home");
  }
});
await step("geofenced arrival confirms a group and starts child intake", async () => {
  await goTo("settings");
  const start = await page.evaluate(() => {
    const { S } = __app;
    const loc = S.location("riverside-main");
    const now = new Date();
    const time = __app.hhmmOf(now);   // the church's clock, which may not be this browser's
    const original = { services: loc.services, geo: loc.geofence, prefs: S.state.prefs.geofenceCheckin, presence: S.state.presence.map((r) => r.id) };
    loc.services = [{ day: __app.zp(now).dow, time, label: "Arrival test service" }];
    loc.geofence = { enabled: true, lat: 34, lng: -85, radiusMeters: 200 };
    S.state.prefs.geofenceCheckin = false;
    sessionStorage.removeItem("our-faithful-geofence-arrived");
    S.save();
    __app.render();
    return original;
  });
  try {
    await ctx.grantPermissions(["geolocation"]);
    await ctx.setGeolocation({ latitude: 34, longitude: -85 });
    await page.check('input[data-k="geofenceCheckin"]');
    await page.waitForSelector('form[data-form="geo-confirm"]');
    const noNewPresence = (ids) => page.evaluate((ids) => __app.S.state.presence.every((r) => ids.includes(r.id)), ids);
    if (!(await noNewPresence(start.presence))) throw new Error("Arrival was counted before confirmation");
    await page.fill('#scrim input[name="headcount"]', "3");
    await page.fill('#scrim input[name="guests"]', "2");
    await page.check('#scrim input[name="newChild"]');
    await sheetSubmit();
    await page.waitForSelector('#scrim textarea[name="care-participation"]');
    const group = await page.evaluate((ids) => __app.S.state.presence.find((r) => !ids.includes(r.id)), start.presence);
    if (group?.extraHeadcount !== 2 || group?.guestHeadcount !== 2) throw new Error("Group attendance was not saved correctly");
  } finally {
    await page.evaluate((start) => {
      const { S } = __app;
      const loc = S.location("riverside-main");
      loc.services = start.services;
      loc.geofence = start.geo;
      S.state.prefs.geofenceCheckin = start.prefs;
      S.state.presence = S.state.presence.filter((r) => start.presence.includes(r.id));
      sessionStorage.removeItem("our-faithful-geofence-arrived");
      S.save();
    }, start);
    await ctx.clearPermissions();
    await goTo("home");
  }
});
await step("opening summary", async () => {
  await goTo("home");
  const before = await page.evaluate(() => {
    const { S } = __app;
    const original = structuredClone(S.state);
    const me = S.me().id, at = new Date().toISOString();
    S.add("services", { title: "Upcoming service", date: "2099-01-01", time: "09:00",
      assignments: [{ id: "summary-assignment", position: "Greeter", userId: me, status: "pending" }] });
    S.add("notifications", { id: "summary-alert", userId: me, title: "Read this update", body: "Full text of the alert", at, read: false });
    S.add("notifications", { id: "summary-read", userId: me, title: "Already opened", at, read: true });
    S.add("channels", { id: "summary-chat", members: [me, "u-dana"] });
    S.state.messages.push({ id: "summary-message", channelId: "summary-chat", by: "u-dana", text: "Hello", at });
    S.flush();
    return original;
  });
  await page.reload();
  const summary = page.getByRole("dialog", { name: "Your pending items" });
  await summary.waitFor();
  await summary.getByRole("link", { name: /Greeter/ }).waitFor();
  await summary.getByText("Unread messages", { exact: true }).waitFor();
  await summary.locator('a[href="#thread-summary-chat"]').waitFor();
  if (await summary.getByText("Already opened").count()) throw new Error("read notification appeared in pending items");
  await summary.getByRole("button", { name: "Read this update" }).click();
  await page.getByRole("dialog", { name: "Read this update" }).getByText("Full text of the alert").waitFor();
  await page.keyboard.press("Escape");
  await sheetGone();
  await goTo("me");
  if (await summary.count()) throw new Error("opening summary repeated during a visit");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await summary.waitFor();
  if (await summary.getByText("Read this update").count()) throw new Error("opened notification reappeared on return");
  await summary.locator('a[href="#thread-summary-chat"]').click();
  await page.waitForURL(/#thread-summary-chat$/);
  await sheetGone();
  await page.evaluate((initial) => { __app.S.state = initial; __app.S.flush(); }, before);
  await goTo("home");
});
await step("foreground alerts", async () => {
  await goTo("home");
  await page.evaluate(() => {
    const original = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      window.alertChimes = (window.alertChimes || 0) + 1;
      return original.call(this);
    };
  });
  await page.keyboard.press("Shift");
  const receive = (id, mine = true, eventType = "INSERT") => page.evaluate(({ id, mine, eventType }) => {
    const { S, Backend } = __app;
    const user = Backend.user;
    Backend.user = { id: S.me().id };
    Backend.applyChange({
      eventType,
      new: {
        id, kind: "notifications", owner: mine ? S.me().id : "another-member", church_id: S.state.current, location_id: null,
        data: { kind: "targeted", title: "Test Chatgpt", body: "Targeted test alert", read: false, at: new Date().toISOString(), link: "#settings", userId: S.me().id },
      },
    });
    clearTimeout(Backend.refetch);
    Backend.user = user;
  }, { id, mine, eventType });
  const banner = page.locator('#foreground-alert [data-act="notes-open"]');
  await receive("other", false);
  await receive("updated", true, "UPDATE");
  if (await banner.isVisible()) throw new Error("an unrelated notification showed a banner");
  await receive("new");
  await banner.waitFor();
  if (!(await banner.textContent()).includes("Test Chatgpt")) throw new Error("foreground banner missed the alert");
  await page.waitForFunction(() => window.alertChimes === 1);
  await receive("new");
  if (await page.evaluate(() => window.alertChimes) !== 1) throw new Error("duplicate notification played a chime");
  await receive("still-unread");
  await receive("open-from-banner");
  await banner.click();
  await page.waitForSelector('#scrim h2:has-text("Test Chatgpt")');
  await page.waitForSelector('#scrim p:has-text("Targeted test alert")');
  if (await banner.isVisible()) throw new Error("the notification banner stayed open after tapping");
  if (await page.getAttribute('#scrim a', 'href') !== '#settings') throw new Error("related page link was lost");
  await page.click('#scrim [data-act="close-sheet"]');
  await sheetGone();
  await goTo("alerts");
  const unread = (id) => page.locator(`.inbox-row.unread[data-key="note:${id}"]`);
  if (await unread("open-from-banner").count()) throw new Error("opening the banner did not mark it read");
  if (!await unread("still-unread").count()) throw new Error("opening the inbox cleared a different alert");
  await unread("still-unread").locator(".inbox-open").click();
  await page.waitForSelector('#scrim p:has-text("Targeted test alert")');
  await page.click('#scrim [data-act="close-sheet"]');
  await sheetGone();
  if (await unread("still-unread").count()) throw new Error("opening the inbox item did not mark it read");
  // Read ones move to Earlier notifications.
  await goTo("alerts-earlier"); await page.locator('.inbox-row[data-key="note:still-unread"]').waitFor();
  await page.evaluate(() => {
    const { S, Backend } = __app;
    for (const id of ["new", "still-unread", "open-from-banner"]) {
      S.remove("notifications", id);
      Backend.snap.delete(`records:notifications|${id}`);
    }
  });
  await goTo("home");
});
await step("reading announcements clears only the matching badges", async () => {
  const before = await page.evaluate(() => {
    const { S } = __app;
    const original = structuredClone(S.state);
    S.state.notifications = S.state.notifications.filter((n) => n.churchId !== S.state.current);
    S.state.seen = S.list("news").map((n) => n.id);
    const at = new Date().toISOString();
    const body = "This is the full announcement. ".repeat(6) + "Full details at the end.";
    const first = S.add("news", { id: "read-announcement", title: "Important announcement", urgent: true, body, at });
    const second = S.add("news", { id: "next-announcement", title: "Lunch announcement", body, at });
    S.add("news", { id: "last-announcement", title: "Class announcement", body, at });
    S.add("news", { id: "private-announcement", title: "Private campus update", body: "Private campus details", locationId: "riverside-office", at });
    S.add("notifications", { id: "legacy-announcement-notice", kind: "news", userId: S.me().id, title: first.title, body: body.slice(0, 140), link: "#alerts", at, read: false });
    S.add("notifications", { id: "linked-announcement-notice", kind: "news", userId: S.me().id, title: second.title, body: body.slice(0, 140),
      announcementId: second.id, link: "#news-next-announcement", at, read: false });
    S.add("notifications", { id: "board-notice", kind: "news", userId: S.me().id, title: first.title, body: body.slice(0, 140), link: "#board", at, read: false });
    return original;
  });
  const bell = (count) => page.getByRole("link", { name: `Notifications, ${count} unread`, exact: true });
  const notice = (id) => page.locator(`.inbox-row[data-key="note:${id}"]`);
  const row = (id) => page.locator(`.inbox-row[data-key="news:${id}"]`);
  const isNew = (loc) => loc.evaluate((el) => el.classList.contains("unread"));
  try {
    await goTo("alerts");
    await bell(4).waitFor();
    if (!await isNew(row("read-announcement"))) throw new Error("the announcement wasn't new");
    if (await notice("legacy-announcement-notice").count() || await notice("linked-announcement-notice").count()) throw new Error("a notification about an announcement was listed twice");
    await goTo("home");
    await page.locator('a.alert[href="#news-read-announcement"]').click();
    await page.getByText(/Full details at the end/).waitFor();
    await bell(3).waitFor();
    await page.getByRole("link", { name: "Back", exact: true }).click();
    if (await page.evaluate(() => !__app.S.state.notifications.find((n) => n.id === "legacy-announcement-notice")?.read)) throw new Error("old announcement notification stayed unread");
    if (await row("read-announcement").count()) throw new Error("a read announcement stayed in New");
    if (!await isNew(notice("board-notice"))) throw new Error("the board notification should still be new");
    await row("next-announcement").locator(".inbox-open").click();
    await page.getByRole("heading", { name: "Lunch announcement" }).waitFor();
    await bell(2).waitFor();
    await page.getByRole("link", { name: "Back", exact: true }).click();
    await row("last-announcement").locator(".inbox-open").click();
    await page.getByRole("heading", { name: "Class announcement" }).waitFor();
    await bell(1).waitFor();
    await page.reload();
    const summary = page.getByRole("dialog", { name: "Your pending items" });
    if (await summary.isVisible()) { await summary.getByRole("button", { name: "Dismiss" }).click(); await sheetGone(); }
    await goTo("alerts");
    await bell(1).waitFor();
    if (await page.locator('.inbox-row.unread[data-key^="news:"]').count()) throw new Error("opened announcements reverted to new on reload");
    await goTo("news-private-announcement");
    await page.getByRole("heading", { name: "Announcement unavailable" }).waitFor();
    if (await page.getByText("Private campus details").count()) throw new Error("the announcement ignored campus access");
    await page.evaluate(() => __app.S.setCurrent("cornerstone"));
    await goTo("news-last-announcement");
    await page.getByRole("heading", { name: "Class announcement" }).waitFor();
    if (await page.evaluate(() => __app.S.state.current) !== "riverside") throw new Error("the announcement deep link stayed in another church");
  } finally {
    await page.evaluate((original) => { __app.S.state = original; __app.S.flush(); }, before);
    await goTo("home");
  }
});
await step("targeted recipient picker", async () => {
  await goTo("me");
  await page.click("[data-act=demo-role]");
  await page.click('#scrim [data-act=demo-role-set][data-id="admin"]');
  await sheetGone();
  await goTo("admin-push");
  const search = page.locator('[data-input="push-group-search"]');
  const category = page.locator('[data-change="push-group-category"]');
  const combine = page.locator('[data-change="push-combine"]');
  const send = page.locator("#push-send");
  const count = page.locator("#push-recipient-count");
  const draft = page.locator('[data-form="push-targeted-send"] input[name="title"]');
  if (!(await send.isDisabled())) throw new Error("sending was enabled before selecting a group");
  await draft.fill("Rehearsal reminder");
  await search.focus();
  await page.keyboard.type("worship");
  if (await search.inputValue() !== "worship") throw new Error("group search lost focus while typing");
  await category.selectOption("Volunteer & Ministry Teams");
  const worship = page.locator('#push-group-results [data-key="team:Worship"]');
  await worship.click();
  await count.click();
  const names = page.locator("#push-recipient-list li");
  const teamCount = await names.count();
  if (!teamCount || await send.isDisabled()) throw new Error("Worship recipients did not appear");
  await category.selectOption("General");
  await search.fill("everyone");
  await page.locator('#push-group-results [data-key="all"]').click();
  if (await names.count() < teamCount) throw new Error("any-group matching lost team members");
  await combine.selectOption("all");
  if (await names.count() !== teamCount) throw new Error("every-group matching did not match the Worship team");
  await page.getByRole("button", { name: "Remove Team: Worship" }).click();
  await page.getByRole("button", { name: "Clear selection" }).click();
  if (!(await send.isDisabled()) || await draft.inputValue() !== "Rehearsal reminder") throw new Error("clearing the audience changed the draft or left send enabled");
  await goTo("me");
  await page.click("[data-act=demo-role]");
  await page.click('#scrim [data-act=demo-role-set][data-id="member"]');
  await sheetGone();
});
await step("security command navigation on older browsers", async () => {
  await goTo("me");
  await page.click("[data-act=demo-role]");
  await page.click('#scrim [data-act=demo-role-set][data-id="admin"]');
  await sheetGone();
  const before = await page.evaluate(() => {
    const { S } = __app;
    const snapshot = structuredClone(S.state);
    S.add("securityAccessAssignments", { userId: S.me().id, role: "head" });
    const at = new Date().toISOString();
    S.add("securityIncidents", { id: "nav-test", category: "Test incident", at, details: "Test", status: "open" });
    for (const [minutes, id] of [[5, "first"], [12, "second"]]) {
      S.add("securityIncidentEvents", { incidentId: "nav-test", type: "arrive", by: S.me().id, actorName: id,
        at: new Date(Date.parse(at) + minutes * 60000).toISOString() });
    }
    return snapshot;
  });
  try {
    await goTo("home");
    await page.locator('[data-act="sos-open"]').first().click();
    await page.getByRole("link", { name: "Open Security Command Center" }).click();
    await page.waitForURL(/#security$/);
    await sheetGone();
    await page.evaluate(() => {
      window.originalBrowserMethods = { findLast: Array.prototype.findLast, hasOwn: Object.hasOwn };
      Array.prototype.findLast = undefined;
      Object.hasOwn = undefined;
      __app.render();
    });
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(250);   // crossing the desktop width redraws the page
      const nav = page.getByRole("navigation", { name: "Security Command sections" });
      for (const [route, title] of [["incidents", "Incident triage"], ["doors", "Doors & Entryways"],
        ["rollcall", "Classroom & Ministry Area Headcount Checklist"], ["reunify", "Guardian Pickup Code & Identity Verification Gate"],
        ["medical", /Campus AED & Trauma Kit Locations/], ["protocols", "5-Level Security Protocol Sequence Chart"],
        ["drill", "Safety Drill Planner & Random Scenario Simulator"], ["access", "Protocol approval requests"]]) {
        const link = nav.locator(`a[href="#security-${route}"]`);
        const bounds = await link.boundingBox();
        if (!bounds || bounds.x < 0 || bounds.x + bounds.width > width) throw new Error(`${route} is outside the viewport at ${width}px`);
        await link.click();
        await page.waitForFunction((hash) => location.hash === hash, `#security-${route}`).catch(async () => {
          throw new Error(`Clicking ${route} at ${width}px left the page at ${page.url()}`);
        });
        await page.waitForFunction((hash) => Array.from(document.links).some((a) => a.hash === hash && a.getAttribute("aria-current") === "page"), `#security-${route}`);
        await page.getByRole("heading", { name: title }).waitFor();
      }
      await nav.getByRole("link", { name: "Tactical Comms" }).click();
      await page.getByRole("heading", { name: "Security channel" }).waitFor();
    }
    await page.getByRole("link", { name: /^Incidents/ }).click();
    const incidentNav = page.getByRole("navigation", { name: "Incident sections" });
    for (const [link, title] of [["Dashboard", "Incident dashboard"], ["Report queue", "Incident report queue"], ["Report forms", "Incident report forms"]]) {
      await incidentNav.getByRole("link", { name: link }).click();
      await page.getByRole("heading", { name: title }).waitFor();
      if (link === "Dashboard") {
        await page.getByRole("combobox", { name: "Period" }).selectOption("day");
        await page.getByRole("heading", { name: "Reported by hour" }).waitFor();
      }
    }
    await goTo("security-incidents-nav-test");
    const firstArrival = await page.evaluate(() => new Date(__app.S.list("securityIncidentEvents").find((event) => event.actorName === "first").at).toLocaleString());
    await page.locator(".sec-report-context").getByText(firstArrival, { exact: true }).waitFor();
  } finally {
    await page.evaluate((state) => {
      if (window.originalBrowserMethods) {
        Array.prototype.findLast = window.originalBrowserMethods.findLast;
        Object.hasOwn = window.originalBrowserMethods.hasOwn;
        delete window.originalBrowserMethods;
      }
      __app.S.state = state; __app.S.flush();
    }, before);
    await page.setViewportSize({ width: 390, height: 844 });
    await goTo("me");
    await page.click("[data-act=demo-role]");
    await page.click('#scrim [data-act=demo-role-set][data-id="member"]');
    await sheetGone();
  }
});
await step("security door setup and active checks", async () => {
  const before = await page.evaluate(() => {
    const { S } = __app;
    const snapshot = structuredClone(S.state);
    S.add("securityAccessAssignments", { userId: S.me().id, role: "head" });
    return snapshot;
  });
  const row = (name) => page.locator(".sec-entryway").filter({ hasText: name });
  const testDoor = "West classroom courtyard entryway";
  try {
    await page.setViewportSize({ width: 320, height: 844 });
    await goTo("security-doors");
    await page.getByRole("heading", { name: "Doors & Entryways" }).waitFor();
    if (await page.getByRole("button", { name: "Confirm locked" }).count()) throw new Error("Verification appeared during normal operation");
    if (await page.getByText("Pending check", { exact: true }).count()) throw new Error("Old verification status appeared in setup");
    await page.getByRole("button", { name: "Add entryway" }).click();
    await page.getByLabel("Entryway name").fill(testDoor);
    await page.getByLabel("Building or zone").fill("Education building");
    await page.getByRole("button", { name: "Save entryway" }).click();
    await sheetGone();
    await row(testDoor).getByText("Unassigned", { exact: true }).waitFor();
    await row(testDoor).getByRole("button", { name: /^Assign/ }).click();
    const sheet = page.locator("#scrim");
    await sheet.getByRole("searchbox", { name: "Search church members" }).fill(before.me.name);
    await sheet.getByRole("button", { name: before.me.name, exact: true }).click();
    await sheet.getByRole("button", { name: "Save assignment" }).click();
    await sheetGone();
    await row(testDoor).getByText(before.me.name, { exact: true }).waitFor();
    await row(testDoor).getByRole("button", { name: /^Edit/ }).click();
    await page.getByRole("checkbox", { name: "Requires lock check" }).uncheck();
    await page.getByRole("button", { name: "Save entryway" }).click();
    await sheetGone();
    await row(testDoor).getByText("No lock check", { exact: true }).waitFor();

    await page.evaluate((name) => {
      const { S, render } = __app;
      const church = S.church();
      const door = church.securityDoors.find((d) => d.name === name);
      church.securityDoors.push({ ...door, id: "active-door", name: "Assigned test door", requiresCheck: true });
      church.activeAlert = { active: true, requireDoorCheck: true, startedAt: new Date().toISOString(), level: 3, code: "Test", name: "Test protocol" };
      render();
    }, testDoor);
    await page.getByRole("heading", { name: "Door Check Progress" }).waitFor();
    if (await row(testDoor).count()) throw new Error("An entryway without required checks appeared in progress");
    await page.evaluate(() => {
      const { S, render } = __app;
      S.state.securityAccessAssignments = S.state.securityAccessAssignments.filter((a) => a.userId !== S.me().id);
      render();
    });
    await page.getByRole("heading", { name: "My Door Checks" }).waitFor();
    if (await page.locator(".sec-entryway").count() !== 1) throw new Error("An assignee saw someone else's door");
    await row("Assigned test door").getByRole("button", { name: "Report an issue" }).click();
    await page.getByLabel("What’s the issue?").fill("Latch sticks");
    await page.getByRole("button", { name: "Send to security" }).click();
    await sheetGone();
    await row("Assigned test door").getByText("Issue reported", { exact: true }).waitFor();
    await row("Assigned test door").getByRole("button", { name: "Confirm locked" }).click();
    await row("Assigned test door").getByText("Locked", { exact: true }).waitFor();
    await page.evaluate(() => {
      const { S, render } = __app;
      S.church().activeAlert.startedAt = new Date(Date.now() + 1000).toISOString();
      render();
    });
    await row("Assigned test door").getByText("Pending check", { exact: true }).waitFor();
  } finally {
    await page.evaluate((state) => { __app.S.state = state; __app.S.flush(); }, before);
    await page.setViewportSize({ width: 390, height: 844 });
    await goTo("home");
  }
});
await step("security communications dock", async () => {
  await goTo("me");
  await page.click("[data-act=demo-role]");
  await page.click('#scrim [data-act=demo-role-set][data-id="admin"]');
  await sheetGone();
  await page.evaluate(() => {
    const { S } = __app;
    S.add("securityAccessAssignments", { id: "test-comms-access", userId: S.me().id, role: "volunteer" });
  });
  await goTo("security");
  const dock = page.locator(".sec-chat-form");
  const protocol = page.locator(".sec-protocol-options");
  const initial = await dock.boundingBox();
  if (!initial || initial.y + initial.height > 844) throw new Error("communication controls are below the fold");
  if (await protocol.getAttribute("open") !== null) throw new Error("protocol escalation started expanded");
  await protocol.locator("summary").click();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const scrolled = await dock.boundingBox();
  if (!scrolled || Math.abs(scrolled.y - initial.y) > 2) throw new Error("communications dock moved during scrolling");

  // Use a real MediaRecorder with an in-browser audio stream in place of a physical mic.
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = new AudioContext();
      await audio.resume();
      const destination = audio.createMediaStreamDestination();
      const oscillator = audio.createOscillator();
      oscillator.connect(destination);
      oscillator.start();
      return destination.stream;
    };
  });
  await dock.getByRole("textbox", { name: "Security message" }).fill("Check the lobby");
  await dock.getByRole("button", { name: "Record voice", exact: true }).click();
  const stop = dock.getByRole("button", { name: "Stop recording", exact: true });
  await stop.waitFor();
  await page.evaluate(() => __app.render());
  if (await dock.getByRole("textbox", { name: "Security message" }).inputValue() !== "Check the lobby") throw new Error("redraw erased the message draft");
  if (!(await dock.getByRole("button", { name: "Send", exact: true }).isDisabled())) throw new Error("Send was enabled during recording");
  await page.waitForTimeout(250);
  await stop.click();
  await dock.locator("audio").waitFor();
  await dock.getByRole("button", { name: "Send", exact: true }).click();
  await page.locator("#sec-chat-feed .sec-msg").filter({ hasText: "Check the lobby" }).locator("audio").waitFor();
  if (await dock.locator("audio").count()) throw new Error("voice attachment remained after sending");
  await page.evaluate(() => {
    const { S } = __app;
    const sent = S.list("securityRadioMessages").find((m) => m.by === S.me().id && m.text === "Check the lobby");
    if (sent) S.remove("securityRadioMessages", sent.id);
    S.remove("securityAccessAssignments", "test-comms-access");
  });
  await goTo("me");
  await page.click("[data-act=demo-role]");
  await page.click('#scrim [data-act=demo-role-set][data-id="member"]');
  await sheetGone();
});
await step("live security radio and message popup", async () => {
  const before = await page.evaluate(() => structuredClone(__app.S.state));
  const radio = page.getByRole("complementary", { name: "Security radio" });
  const held = radio.getByRole("button", { name: "Hold to talk" });
  const recipient = radio.getByRole("combobox", { name: "Radio recipient" });
  await goTo("home");
  if (await radio.isVisible()) throw new Error("radio appeared without permission");
  try {
    await page.setViewportSize({ width: 320, height: 680 });
    await page.evaluate(() => {
      const { S } = __app;
      S.add("securityAccessAssignments", { id: "radio-self", userId: S.me().id, role: "volunteer" });
      S.add("securityAccessAssignments", { id: "radio-peer", userId: "u-marcus", role: "staff" });
      window.radioPackets = [];
      window.radioTestChannel = new BroadcastChannel("our-faithful-security-radio-demo");
      window.radioTestChannel.onmessage = (event) => window.radioPackets.push(event.data);
      window.originalGetUserMedia = navigator.mediaDevices.getUserMedia;
      navigator.mediaDevices.getUserMedia = async () => {
        const audio = new AudioContext();
        await audio.resume();
        const oscillator = audio.createOscillator();
        const output = audio.createMediaStreamDestination();
        oscillator.connect(output);
        oscillator.start();
        const [track] = output.stream.getTracks();
        const stop = track.stop.bind(track);
        track.stop = () => { stop(); audio.close(); window.radioMicStopped = true; };
        return output.stream;
      };
      __app.render();
    });
    await recipient.selectOption("u-marcus");
    await radio.getByRole("button", { name: "Enable radio" }).click();
    const initial = await radio.boundingBox();
    await goTo("me");
    const moved = await radio.boundingBox();
    if (!initial || !moved || moved.y !== initial.y || moved.y + moved.height > 680 || moved.x < 0 || moved.x + moved.width > 320) throw new Error("radio did not stay within phone layout");
    if (await recipient.inputValue() !== "u-marcus") throw new Error("navigation lost the selected recipient");

    const button = await held.boundingBox();
    await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
    await page.mouse.down();
    await radio.getByText("You’re broadcasting").waitFor();
    await page.waitForFunction(() => {
      const p = window.radioPackets.find((p) => !p.ended);
      return p?.direct && p.target === "u-marcus" && atob(p.audio).length === 1600;
    });
    await page.mouse.up();
    await page.waitForFunction(() => window.radioPackets.some((p) => p.ended) && window.radioMicStopped);

    const inbound = (target, ended = false) => page.evaluate(({ target, ended }) => {
      const { S } = __app;
      window.radioTestChannel.postMessage({
        c: S.state.current, by: "u-marcus", name: "Marcus Bell", target, direct: !!target,
        id: "test-incoming-radio", seq: 0, audio: btoa(String.fromCharCode(...new Array(1600).fill(128))), ended,
      });
    }, { target, ended });
    await inbound("u-dana");
    await page.waitForTimeout(180);
    if (await radio.getByText(/is broadcasting/).count()) throw new Error("someone else's transmission was received");
    await inbound("");
    await radio.getByText("Marcus Bell is broadcasting", { exact: true }).waitFor();
    await inbound("", true);
    await radio.getByText("Radio ready", { exact: true }).waitFor();

    await page.evaluate(() => {
      const { S, Backend } = __app;
      const me = S.me().id, c = S.state.current, at = new Date().toISOString();
      S.add("securityRadioMessages", { id: "radio-message-test", by: "u-marcus", senderName: "Marcus Bell", recipientId: me, text: "Meet by the main door.", at });
      const user = Backend.user;
      Backend.user = { id: me };
      Backend.applyChange({ eventType: "INSERT", new: { id: "radio-notice-test", kind: "notifications", church_id: c, owner: me, location_id: null,
        data: { kind: "security-radio", title: "Security message · Marcus Bell", body: "Meet by the main door.", read: false,
          at, userId: me, link: "#security-message-radio-message-test", radioMessageId: "radio-message-test", senderId: "u-marcus" } } });
      clearTimeout(Backend.refetch);
      Backend.user = user;
    });
    const popup = page.locator("#foreground-alert");
    await popup.getByRole("button", { name: "Reply", exact: true }).click();
    await page.locator("#scrim").getByText("To Marcus Bell").waitFor();
    await page.click('#scrim [data-act="close-sheet"]');
    await sheetGone();
    await goTo("alerts");
    const banner = page.locator('.inbox-row.unread[data-key="note:radio-notice-test"] .inbox-open');
    await banner.click();
    await page.locator("#app").getByText("Meet by the main door.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Reply privately" }).click();
    await page.locator("#scrim").getByRole("textbox", { name: "Message" }).fill("On my way.");
    await page.locator("#scrim").getByRole("button", { name: "Send message" }).click();
    await sheetGone();
    await page.waitForFunction(() => {
      const { S } = __app;
      const reply = S.list("securityRadioMessages").find((m) => m.replyTo === "radio-message-test");
      return reply?.recipientId === "u-marcus" && reply.text === "On my way." &&
        S.state.notifications.find((n) => n.id === "radio-notice-test")?.read;
    });
  } finally {
    await page.mouse.up();
    await page.evaluate((state) => {
      window.radioTestChannel?.close();
      if (window.originalGetUserMedia) navigator.mediaDevices.getUserMedia = window.originalGetUserMedia;
      __app.S.state = state;
      __app.S.flush();
      __app.render();
    }, before);
    await page.setViewportSize({ width: 390, height: 844 });
  }
});
await step("security roles and approvals", async () => {
  await goTo("me");
  await page.click("[data-act=demo-role]");
  await page.click('#scrim [data-act=demo-role-set][data-id="admin"]');
  await sheetGone();
  const original = await page.evaluate(() => structuredClone(__app.S.state));
  const accessNav = page.getByRole("navigation", { name: "Security access sections" });
  const openTab = (name) => accessNav.getByRole("link", { name, exact: true }).click();
  const person = (name) => page.locator("#security-people").getByRole("button", { name: new RegExp(name) });
  const dialog = page.locator("#scrim");
  const hideDialog = async () => { await dialog.getByRole("button", { name: "Close", exact: true }).click(); await sheetGone(); };

  const switchUser = (id) => page.evaluate((id) => {
    const { S } = __app;
    S.state.me = { ...S.me(), id, name: S.userName(id) };
    __app.render();
  }, id);
  const declare = async (level) => {
    await goTo("security");
    await page.locator(".sec-protocol-options summary").click();
    await page.click(`.sec-protocol-options [data-act="sec-activate-level"][data-level="${level}"]`);
    await page.click('#scrim [data-act="security-confirm-level"]');
    await sheetGone();
  };
  const assign = async (name, role, limit = "default") => {
    await person(name).click();
    await dialog.locator('select[name="role"]').selectOption(role);
    await dialog.locator('select[name="maxLevel"]').selectOption(limit);
    await sheetSubmit();
    await sheetGone();
  };
  try {
    await goTo("security");
    await page.waitForURL(/#security-access$/);
    if (await page.locator('[data-act="sec-trigger-modal"]').count()) throw new Error("a church administrator received operational access by default");
    await page.evaluate(() => {
      const { S } = __app;
      S.add("teamMembers", { userId: "u-marcus", team: "Security ushers", status: "approved" });
      S.role(S.state.current, "u-marcus").perms["security.team"] = true;
    });
    await switchUser("u-marcus");
    await goTo("security");
    await page.waitForURL(/#home$/);
    await page.evaluate((m) => { __app.S.state.me = m; __app.render(); }, original.me);
    await goTo("security-access");
    await expectText("No protocol approval requests.");
    await openTab("Roles");
    for (const [role, level] of [["Volunteer", 1], ["Security staff", 2], ["Supervisor", 4], ["Head of security", 5]]) {
      await page.getByRole("button", { name: new RegExp(`^${role}.*Default · Level ${level}$`) }).waitFor();
    }
    await page.getByRole("button", { name: /^Supervisor.*Default/ }).click();
    await dialog.getByText(/Higher levels require approval/).waitFor();
    await hideDialog();
    await openTab("Assign access");
    const search = page.getByRole("searchbox", { name: "Search church members" });
    await search.fill("no matching name");
    await page.getByText("No matching names.").waitFor();
    await search.fill("Daniel");
    await person("Daniel Kim.*No access granted").click();
    if (await dialog.locator('select[name="role"]').inputValue() !== "") throw new Error("unassigned member had a default security role");
    await hideDialog();
    await assign("Daniel Kim", "staff");
    await assign("Mark Reed", "volunteer");
    await assign("Marcus Bell", "supervisor", "2");
    await assign("Linda Park", "head");
    await openTab("Roles");
    await page.getByRole("button", { name: /^Security staff.*Default/ }).click();
    await dialog.locator('select[name="level"]').selectOption("3");
    await sheetSubmit();
    await sheetGone();
    await openTab("Roster");
    await person("Daniel Kim.*Direct limit: Level 3").waitFor();
    await person("Mark Reed.*Direct limit: Level 1").waitFor();
    await person("Linda Park.*Direct limit: Level 5").waitFor();
    await person("Marcus Bell.*Direct limit: Level 2").click();
    if (await dialog.locator('select[name="maxLevel"]').inputValue() !== "2") throw new Error("saved declaration limit was not in the roster editor");
    await hideDialog();
    await openTab("Approvals");
    await page.getByRole("heading", { name: "Protocol approval requests" }).waitFor();

    await switchUser("u-mark");
    await declare(1);
    if (await page.evaluate(() => __app.S.church().activeAlert?.level) !== 1) throw new Error("a volunteer's default Level 1 did not activate");
    await switchUser("u-marcus");
    await goTo("security-access-assign");
    await page.waitForURL(/#security-access-roster$/);
    if (await accessNav.getByRole("link", { name: "Assign access" }).count()) throw new Error("supervisor could see the assignment tab");
    await person("Marcus Bell").click();
    await dialog.getByText("Direct limit", { exact: true }).waitFor();
    if (await dialog.locator('form[data-form="security-save-access"]').count()) throw new Error("supervisor could edit their own access");
    await hideDialog();
    await goTo("security-drill");
    await page.waitForURL(/#security$/);
    await declare(4);
    if (await page.evaluate(() => __app.S.church().activeAlert?.level) !== 1) throw new Error("a declaration above the limit activated before review");
    await goTo("security-access");
    await expectText("Awaiting review");
    await page.getByRole("button", { name: /Level 4 · Marcus Bell/ }).click();
    if (await dialog.locator('[data-act="security-decide-request"]').count()) throw new Error("a supervisor could review their own request");
    await hideDialog();
    await declare(2);
    if (await page.evaluate(() => __app.S.church().activeAlert?.level) !== 2) throw new Error("a declaration within the limit did not activate");
    await switchUser("u-linda");
    await goTo("security-access-roster");
    await person("Marcus Bell").click();
    if (await dialog.locator('form[data-form="security-save-access"]').count()) throw new Error("head of security could edit another member's access");
    await hideDialog();
    await goTo("security-access");
    await page.getByRole("button", { name: /Level 4 · Marcus Bell/ }).click();
    await page.click('#scrim [data-choice="approve"]');
    await sheetGone();
    if (await page.evaluate(() => __app.S.church().activeAlert?.level) !== 4) throw new Error("approval did not activate the requested level");
    await expectText("Approved");
    await page.click('[data-act="sec-all-clear"]');
    if (await page.evaluate(() => !!__app.S.church().activeAlert)) throw new Error("head of security could not issue all clear");
  } finally {
    await page.evaluate((state) => { __app.S.state = state; __app.S.flush(); }, original);
    await goTo("me");
    await page.click("[data-act=demo-role]");
    await page.click('#scrim [data-act=demo-role-set][data-id="member"]');
    await sheetGone();
  }
});
await step("incident response queue", async () => {
  await goTo("me");
  await page.click("[data-act=demo-role]");
  await page.click('#scrim [data-act=demo-role-set][data-id="admin"]');
  await sheetGone();
  const before = await page.evaluate(() => {
    const { S } = __app;
    const snapshot = structuredClone(S.state);
    S.add("securityAccessAssignments", { userId: S.me().id, role: "head" });
    S.add("securityAccessAssignments", { userId: "u-dana", role: "staff" });
    const at = new Date().toISOString();
    S.add("securityIncidents", { id: "test-incident", category: "Lobby medical report", room: "Lobby", at,
      reporterName: "Test reporter", details: "Staff requested at the lobby", status: "open", severity: "low" });
    return snapshot;
  });
  const incident = page.locator('[data-incident="test-incident"]');
  const button = (name) => incident.getByRole("button", { name, exact: true });
  const submit = async (mode, value, note) => {
    await button(mode).click();
    const form = page.locator('#scrim form[data-form="sec-incident-update"]');
    await form.locator('select').selectOption(value);
    if (note) await form.locator('textarea').fill(note);
    await form.getByRole("button", { name: "Save update" }).click();
    await sheetGone();
  };
  try {
    await goTo("security-incidents");
    await submit("Set priority", "critical");
    if (await incident.getAttribute("data-priority") !== "critical") throw new Error("incident priority did not update");
    await submit("Assign responder", "u-dana");
    await incident.getByText("Assigned:", { exact: true }).waitFor();
    await button("I’m responding").click();
    await button("I’ve arrived").click();
    await incident.getByText("You’re on site", { exact: true }).waitFor();
    await submit("Add update", "dispatched", "Dispatcher confirmed.");
    await incident.locator(".sec-incident-tags").getByText("Emergency services dispatched", { exact: true }).waitFor();
    await goTo("security-incidents-test-incident");
    if (await page.locator(".sec-incident").count() !== 1) throw new Error("incident link did not open the requested incident");
    await submit("Add update", "clear", "Staff completed the handoff.");
    await button("Confirm clear").click();
    await incident.waitFor({ state: "detached" });
    await goTo("security-incidents-history");
    await incident.getByText("You confirmed clear", { exact: true }).waitFor();
    await incident.getByText("Response timeline", { exact: true }).click();
    await incident.getByText("Staff completed the handoff.", { exact: true }).waitFor();
    await incident.getByText("Dispatcher confirmed.", { exact: true }).waitFor();
  } finally {
    await page.evaluate((state) => { __app.S.state = state; __app.S.flush(); }, before);
    await goTo("me");
    await page.click("[data-act=demo-role]");
    await page.click('#scrim [data-act=demo-role-set][data-id="member"]');
    await sheetGone();
  }
});
await step("custom incident report workflow", async () => {
  await goTo("me");
  await page.click("[data-act=demo-role]");
  await page.click('#scrim [data-act=demo-role-set][data-id="admin"]');
  await sheetGone();
  const before = await page.evaluate(() => {
    const { S } = __app;
    const snapshot = structuredClone(S.state);
    S.add("securityAccessAssignments", { userId: S.me().id, role: "head" });
    S.add("securityAccessAssignments", { userId: "u-dana", role: "head" });
    S.add("securityIncidents", { id: "report-test-incident", category: "Fellowship hall accident", room: "Fellowship hall",
      at: new Date().toISOString(), reporterName: "Test reporter", details: "A guest slipped near the entrance", status: "open", severity: "medium" });
    S.add("securityAccessAssignments", { userId: "u-marcus", role: "supervisor", maxLevel: 2 });
    return snapshot;
  });
  const switchUser = (id) => page.evaluate((id) => {
    const { S } = __app;
    S.state.me = { ...S.me(), id, name: S.userName(id) };
    __app.render();
  }, id);
  try {
    await goTo("security-incidents-forms");
    await page.getByRole("button", { name: "Customize", exact: true }).click();
    const template = page.locator('#scrim form[data-form="sec-report-template"]');
    await template.locator('input[name="name"]').fill("Safety follow-up report");
    await template.locator('input[name="customLabel"]').fill("Was camera footage preserved?");
    await template.getByRole("button", { name: "Save form" }).click();
    await sheetGone();
    await expectText("Safety follow-up report");

    await goTo("security-incidents-report-test-incident");
    const incident = page.locator('[data-incident="report-test-incident"]');
    await incident.getByRole("button", { name: "Create incident report" }).click();
    const create = page.locator('#scrim form[data-form="sec-report-create"]');
    await create.locator('select[name="assignedTo"]').selectOption("u-dana");
    await create.getByRole("button", { name: "Create report" }).click();
    let report = page.locator('#scrim form[data-form="sec-report-save"]');
    await report.getByRole("button", { name: "Save draft" }).click();
    await sheetGone();
    await incident.getByText("Draft", { exact: true }).waitFor();
    await incident.getByRole("button", { name: /Safety follow-up report/ }).click();
    await report.getByRole("button", { name: "Reassign draft" }).click();
    await page.locator('#scrim select[name="assignedTo"]').selectOption("u-marcus");
    await page.getByRole("button", { name: "Save assignment" }).click();
    await sheetGone();
    await switchUser("u-marcus");
    await goTo("security-incidents-reports");
    await page.getByRole("button", { name: /Safety follow-up report.*Fellowship hall/ }).click();
    report = page.locator('#scrim form[data-form="sec-report-save"]');
    await report.getByRole("button", { name: "Submit report" }).click();
    await report.getByRole("alert").getByText(/before submitting/).waitFor();
    await report.locator('[name="field_summary"]').fill("Guest slipped on water near the entrance.");
    await report.locator('[name="field_people"]').fill("Guest and two responding ushers.");
    await report.locator('[name="field_actions"]').fill("Area isolated, assessed, and cleaned.");
    await report.locator('[name^="field_custom-"]').fill("Yes, footage was preserved.");
    await report.getByRole("button", { name: "Submit report" }).click();
    await sheetGone();
    await switchUser("u-dana");
    await goTo("security-incidents-report-test-incident");
    await incident.getByText("Submitted", { exact: true }).waitFor();
    await incident.getByRole("button", { name: /Safety follow-up report/ }).click();
    await page.locator('#scrim').getByRole("button", { name: "Mark reviewed" }).click();
    await sheetGone();
    await incident.getByText("Reviewed", { exact: true }).waitFor();
    await page.evaluate(() => {
      const { S } = __app;
      const incident = S.get("securityIncidents", "report-test-incident");
      const at = __app.fromIsoDay(__app.isoDay(incident.at), "09:00");
      S.update("securityIncidents", incident.id, { at: at.toISOString() });
      const later = (minutes) => new Date(+at + minutes * 60000).toISOString();
      S.add("securityIncidentEvents", { incidentId: incident.id, type: "arrive", actorName: "Marcus Bell", by: "u-marcus", at: later(5) });
      S.add("securityIncidentEvents", { incidentId: incident.id, type: "clear", actorName: "Dana Whitfield", by: "u-dana", at: later(20), note: "Floor dried and inspected." });
      S.add("securityIncidents", { category: "Training drill", kind: "DRILL_INJECT", room: "Lobby", at: at.toISOString() });
      S.add("securityIncidents", { category: "Parking concern", room: "Parking lot", at: later(180) });
    });
    await goTo("security-incidents-dashboard");
    await expectText("Incident dashboard");
    const period = page.getByRole("combobox", { name: "Period", exact: true });
    for (const mode of ["month", "year", "week", "day"]) {
      await period.selectOption(mode);
      await page.getByRole("link", { name: /Fellowship hall accident/ }).waitFor();
    }
    if (await page.getByText("Training drill", { exact: true }).count()) throw new Error("drill was counted in incident reporting");
    const stats = page.locator(".stat-tiles");
    await stats.getByText("5 min", { exact: true }).waitFor();
    await stats.getByText("20 min", { exact: true }).waitFor();
    await page.locator('[data-kind="time"]').last().click();
    await page.getByRole("link", { name: /Parking concern/ }).waitFor();
    if (await page.getByRole("link", { name: /Fellowship hall accident/ }).count()) throw new Error("time drill-down did not filter the incident list");
    await page.locator('[data-kind="category"][data-key="Fellowship hall accident"]').click();
    await page.getByRole("link", { name: /Fellowship hall accident/ }).click();
    await page.getByText("Floor dried and inspected.", { exact: true }).waitFor();
    await page.getByText("Total time", { exact: true }).waitFor();
    await page.getByText("Reviewed", { exact: true }).waitFor();
  } finally {
    await page.evaluate((state) => { __app.S.state = state; __app.S.flush(); }, before);
    await goTo("me");
    await page.click("[data-act=demo-role]");
    await page.click('#scrim [data-act=demo-role-set][data-id="member"]');
    await sheetGone();
  }
});
await step("campus filter", async () => {
  await goTo("home"); await page.click(".home-top [data-act=pick-campus]");
  await page.click('#scrim [data-id="riverside-east"]');
  await expectText("East campus");
  const t = await text(); if (t.includes("Staff offices")) throw new Error("private location shown to a member");
  await page.click(".home-top [data-act=pick-campus]"); await page.click('#scrim [data-id="all"]');
});
await step("household", async () => {
  for (const [name, birth, notes] of [["Ellie", "2019-04-02", "Peanut allergy"], ["Sam", "2022-02-10", ""]]) {
    await goTo("household"); await page.click("[data-act=person-edit]:not([data-id])");
    const [y, m, dd] = birth.split("-");
    await page.fill("#scrim input[name=name]", name); await page.fill("#scrim [data-bd=m]", String(+m)); await page.fill("#scrim [data-bd=d]", String(+dd)); await page.fill("#scrim [data-bd=y]", y);
    await page.fill("#scrim input[name=notes]", notes);
    if ((await page.inputValue("#scrim input[name=birth]")) !== birth) throw new Error(`birthday boxes made ${await page.inputValue("#scrim input[name=birth]")}, not ${birth}`);
    await sheetSubmit(); await sheetGone();
  }
});
await step("classes and kids registration", async () => {
  await goTo("classes"); await shot("03-classes");
  await goTo("gathering-riverside-pre9"); await page.click("[data-act=g-register]");
  await sheetSubmit(); await sheetGone(); await expectText("Registered");
  await goTo("gathering-riverside-couples"); await page.click("[data-act=g-register]");
  await sheetSubmit(); await sheetGone(); await expectText("Waiting for approval");
  await goTo("gathering-riverside-eastside"); await page.click("[data-act=g-register]"); await sheetSubmit(); await sheetGone();
  await goTo("gathering-riverside-staffprayer"); if ((await page.evaluate(() => location.hash)) !== "#connect") throw new Error("private-location group reachable by a member");
});
await step("event with kids", async () => {
  await goTo("event-riverside-e4"); await page.click("[data-act=event-register]");
  await page.check('#scrim input[name=kids] >> nth=0'); await sheetSubmit(); await sheetGone(); await expectText("You're going");
});
await step("parent portal", async () => {
  await goTo("parents"); await expectText("Preschool, 9:00"); await expectText("Advent family night");
  await page.click("[data-act=parent-checkin] >> nth=1");
  await page.waitForSelector("form[data-form=checkin]");
  await page.click("form[data-form=checkin] button.btn"); await page.waitForSelector(".kidtag .code");
  await goTo("parents"); await expectText("Checked in"); await shot("04-parents");
  await page.click("[data-act=parent-checkout]"); await page.click("[data-act=parent-checkout-yes]"); await sheetGone();
});
await step("chat", async () => {
  await goTo("chat"); await expectText("Eastside young adults"); await expectText("Preschool, 9:00: parents");
  await goTo("thread-g-riverside-eastside"); await page.fill("#msg", "See you Tuesday!"); await page.press("#msg", "Enter");
  await page.waitForSelector(".msg.mine"); await shot("05-chat");
  await goTo("directory"); await page.click("#dir-list a.row >> nth=0"); await page.click("[data-act=dm-start]"); await page.waitForSelector("form[data-form=chat-send]");
});
await step("prayer and giving", async () => {
  await goTo("connect"); await page.click("[data-act=prayer-new]");
  await page.fill("#scrim textarea[name=text]", "<b>Pray</b> for our <script>alert(1)</script> trip"); await sheetSubmit(); await sheetGone();
  if (!(await page.textContent("#main .prayer >> nth=0")).includes("<script>")) throw new Error("user text was not escaped");
  await goTo("give"); await page.click("[data-act=give-preset][data-n='100']"); await page.click("#give-btn");
  await page.click("#scrim [data-act=pay-test]"); await page.waitForSelector("#scrim [data-to=history]");
  await page.click("[data-act=close-sheet]");
});
await step("become primary and search child reunification", async () => {
  await goTo("me"); await page.click("[data-act=demo-primary]"); await page.waitForSelector("text=Account details"); await shot("06-admin");
  await goTo("security-reunify");
  const originalIds = await page.evaluate(() => __app.S.list("checkins").map((k) => k.id));
  await page.click("[data-act=reunify-sim-seed]");
  const search = page.locator('[data-input="reunify-search"]');
  const results = page.locator("#reunify-list");
  await search.focus();
  await page.keyboard.type("Liam Carter");
  if (await search.inputValue() !== "Liam Carter" || !await search.evaluate((el) => document.activeElement === el)) {
    throw new Error("reunification search lost focus while typing");
  }
  if (await results.locator(".row").count() !== 1) throw new Error("expected one matching child");
  await page.keyboard.press("Backspace");
  if (await search.inputValue() !== "Liam Carte") throw new Error("reunification search did not accept backspace");
  await search.fill("4829");
  if (await results.locator(".row").count() !== 2) throw new Error("expected both children with the pickup code");
  await search.fill("Chloe Davis");
  await results.locator('[data-act="reunify-verify-modal"]').click();
  await page.waitForSelector('#scrim form[data-form="reunify-complete"]');
  await page.keyboard.press("Escape");
  await sheetGone();
  await page.evaluate((originalIds) => {
    const S = __app.S;
    for (const k of S.list("checkins")) {
      if (!originalIds.includes(k.id)) S.remove("checkins", k.id);
    }
    S.save();
  }, originalIds);
  await goTo("admin");

});
await step("roles", async () => {
  await goTo("admin-roles"); await shot("07-roles");
  await goTo("role-media"); await page.check('input[name=p][value="manage.content"]'); await page.click("form[data-form=role-save] button.btn");
  await page.waitForSelector("text=Roles run from most to least");
  await page.click("[data-act=role-new]"); await page.fill("#scrim input[name=name]", "Campus pastor"); await page.selectOption("#scrim select[name=from]", "pastor"); await sheetSubmit();
  await page.waitForSelector("form[data-form=role-save]"); await page.check('input[name=p][value="checkin.station"]'); await page.click("form[data-form=role-save] button.btn");
  await goTo("admin-people"); await page.click('[data-act=member-edit][data-user="u-teresa"]');
  const opt = await page.$$eval("#scrim select[name=roleId] option", (os) => os.find((o) => o.textContent === "Campus pastor").value);
  await page.selectOption("#scrim select[name=roleId]", opt); await page.check('#scrim input[name=access][value=some]'); await page.check('#scrim input[name=locs][value="riverside-office"]');
  await sheetSubmit(); await sheetGone(); await expectText("Campus pastor");
});
await step("locations", async () => {
  await goTo("admin-locations"); await page.click("[data-act=loc-edit]:not([data-id])");
  await page.fill("#scrim input[name=name]", "North campus"); await page.fill("#scrim input[name=code]", "east"); await sheetSubmit();
  await page.waitForSelector("#scrim .err"); await page.fill("#scrim input[name=code]", "NORTH");
  await page.check('#scrim input[name=visibility][value=private]', { force: true }); await page.fill("#scrim input[name=time0]", "10:30");
  await page.fill("#scrim textarea[name=rooms]", "Room A\nRoom B"); await sheetSubmit(); await sheetGone(); await expectText("NORTH");
});
await step("features and defaults", async () => {
  await goTo("admin-features"); await page.uncheck("input[name=m_giving]"); await page.click("form[data-form=admin-features] button.btn");
  if (await page.$('.tabs a[href="#give"]')) throw new Error("Give tab still shown with giving off");
  await page.check("input[name=m_giving]"); await page.selectOption("select[name=roleId]", "member"); await page.click("form[data-form=admin-features] button.btn");
});
await step("account and landing page", async () => {
  await goTo("admin-account"); await page.setInputFiles('input[data-field="logo"]', join(root, "icons", "icon-192.png"));
  await page.waitForSelector('[data-preview="logo"] img'); await page.fill('input[name="s_instagram"]', "https://instagram.com/example"); await page.click("form[data-form=admin-account] button.btn:not([type=button])");
  await goTo("admin-page"); await page.click("[data-act=block-add]"); await page.click('[data-act=block-new][data-type="hero"]');
  await page.setInputFiles('#scrim input[data-field="image"]', join(root, "icons", "icon-512.png")); await page.waitForSelector('#scrim [data-preview="image"] img');
  await page.fill("#scrim input[name=title]", "Welcome home"); await page.fill("#scrim input[name=buttonLabel]", "Plan a visit"); await page.fill("#scrim input[name=buttonUrl]", "not a link");
  await sheetSubmit(); await page.waitForSelector("#scrim .err"); await page.fill("#scrim input[name=buttonUrl]", "#events"); await sheetSubmit(); await sheetGone();
  await page.click('[data-act=block-move][data-dir="-1"] >> nth=-1');
  await goTo("page-riverside"); await expectText("Welcome home"); await shot("08-landing");
});
await step("banner designer", async () => {
  await goTo("admin-banner"); await page.waitForSelector("#banner-preview .banner");
  const section = (name) => page.getByRole("navigation", { name: "Banner settings" }).getByRole("button", { name, exact: true }).click();
  const jsClick = (sel) => page.$eval(sel, (el) => el.click());
  await jsClick('input[name=preset][value=dusk]');
  await section("Text");
  await page.fill("input[name=headline]", "Come home"); await page.fill("input[name=sub]", "Sundays at 9 and 11");
  await jsClick('input[name=style][value=script]');
  if (!(await page.textContent("#banner-preview .bn-head")).includes("Come home")) throw new Error("preview didn't update");
  await section("Graphics");
  await page.click('[data-act=banner-graphic-add][data-builtin="cross"]'); await page.waitForSelector('input[name="g2_size"]');
  if ((await page.inputValue("input[name=headline]")) !== "Come home") throw new Error("unsaved edits were lost when adding a graphic");
  await page.fill('input[name="g2_size"]', "40"); await page.dispatchEvent('input[name="g2_size"]', "input");
  await page.setInputFiles("input[data-change=banner-graphic-upload]", join(root, "icons", "icon-192.png")); await page.waitForSelector('input[name="g3_size"]');
  await section("Background");
  await jsClick('input[name=bgType][value=image]');
  if (await page.$('[data-act=clear-image][data-field="bgImage"]')) await jsClick('[data-act=clear-image][data-field="bgImage"]');   // the sample church already has a photo
  await page.click("form[data-form=banner-save] button.btn:not([type=button])");
  await page.waitForSelector("form[data-form=banner-save] .err");
  await page.setInputFiles('input[data-field="bgImage"]', join(root, "icons", "icon-512.png")); await page.waitForFunction(() => document.querySelector("#banner-preview .banner").style.background.includes("url"));
  await shot("22-banner-designer");
  await page.click("form[data-form=banner-save] button.btn:not([type=button])"); await page.waitForSelector(".home-banner .banner");
  if (!(await page.textContent(".home-banner .bn-head")).includes("Come home")) throw new Error("banner not saved");
  await shot("23-home-new-banner");
});
await step("banner logo library and transparency", async () => {
  const before = await page.evaluate(() => {
    const church = __app.S.church(), membership = __app.S.membership();
    const original = structuredClone({ banner: church.banner, logo: church.logo, role: membership.roleId });
    church.logo = "";
    if (church.banner) {
      delete church.banner.logos;
      delete church.banner.logo.assetId;
    }
    membership.roleId = "admin";
    return original;
  });
  const samples = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#244c64";
    ctx.fillRect(14, 14, 36, 36);
    const transparent = canvas.toDataURL();
    ctx.fillStyle = "#fff";
    ctx.fillRect(26, 26, 12, 12);
    ctx.fillStyle = "#b9c3cd";
    ctx.fillRect(39, 39, 10, 10);
    ctx.fillRect(0, 49, 15, 15);
    ctx.fillStyle = "#fff";
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillRect(0, 0, 64, 64);
    return [transparent, canvas.toDataURL()];
  });
  const files = samples.map((sample, i) => ({
    name: i ? "White background.png" : "Transparent logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(sample.split(",")[1], "base64"),
  }));
  const library = page.getByRole("group", { name: "Logo library" });
  const logo = page.locator("#banner-preview img.bn-logo");
  const section = (name) => page.getByRole("navigation", { name: "Banner settings" }).getByRole("button", { name, exact: true }).click();
  const pixelAlpha = async (locator) => locator.evaluate(async (img) => {
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, 64, 64);
    return [[0, 0], [32, 32], [19, 19], [44, 44], [7, 56]].map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3]);
  });
  try {
    await page.setViewportSize({ width: 320, height: 844 });
    await goTo("admin-page");
    await page.getByRole("link", { name: "Edit shared banner" }).click();
    await section("Logo");
    await library.getByRole("radio", { name: "Church initials" }).waitFor();
    await page.locator("[data-change=banner-logo-upload]").setInputFiles(files);
    await library.getByRole("radio", { name: "White background", exact: true }).waitFor();
    await logo.waitFor();
    if ((await pixelAlpha(logo)).join() !== "0,255,255,255,0") throw new Error("Upload flattened the transparent logo");
    if (!(await logo.getAttribute("class")).includes("bare")) throw new Error("New logo should be frameless");
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    if (width > 320) throw new Error("Banner editor overflows a narrow phone");
    const openCleanup = () => page.getByRole("button", { name: "Remove background", exact: true }).click();
    await openCleanup();
    const sheet = page.locator("#scrim");
    await sheet.getByText("Sample a background color from the original, or pick a color and add it.").waitFor();
    if (await sheet.getByRole("button", { name: "Save transparent copy" }).isEnabled()) throw new Error("A cleanup without a background color can be saved");
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await library.getByText("White background", { exact: true }).click();
    await openCleanup();
    const result = sheet.getByRole("img", { name: "Transparent logo", exact: true });
    await result.waitFor();
    if ((await pixelAlpha(result)).join() !== "0,0,255,255,255") throw new Error("The initial preview did not clear the backdrop inside closed letters");
    const holes = sheet.getByRole("checkbox", { name: "Clear inside closed letters" });
    await holes.uncheck();
    if ((await pixelAlpha(result)).join() !== "0,255,255,255,255") throw new Error("Edge-only mode did not restore enclosed artwork");
    await holes.check();
    const original = sheet.getByRole("img", { name: "Original logo", exact: true });
    await original.scrollIntoViewIfNeeded();
    const bounds = await original.boundingBox();
    await page.mouse.click(bounds.x + bounds.width * 44.5 / 64, bounds.y + bounds.height * 44.5 / 64);
    if ((await pixelAlpha(result)).join() !== "0,0,255,0,0") throw new Error("Sampling a second color left part of the backdrop");
    const colors = sheet.locator("[data-logo-colors]").getByRole("button", { name: /^Remove color/ });
    if (await colors.count() !== 2) throw new Error("The sample did not add a second color");
    await colors.last().click();
    if ((await pixelAlpha(result)).join() !== "0,0,255,255,255") throw new Error("Removing the second sample did not restore its pixels");
    await sheet.locator('input[name="backgroundColor"]').fill("#b9c3cd");
    await sheet.getByRole("button", { name: "Add color", exact: true }).click();
    await sheet.getByRole("button", { name: "Save transparent copy" }).click();
    await sheetGone();
    await library.getByRole("radio", { name: "White background (transparent)", exact: true }).waitFor();
    if ((await library.getByRole("radio").count()) !== 4) throw new Error("The original logo was lost");
    await page.getByRole("button", { name: "Save banner", exact: true }).click();
    await page.waitForURL(/#admin-page$/);
    await page.getByRole("link", { name: "Preview public page" }).click();
    const publicLogo = page.locator(".public-page img.bn-logo");
    await publicLogo.waitFor();
    if ((await pixelAlpha(publicLogo)).join() !== "0,0,255,0,0") throw new Error("The published page did not use the transparent copy");
    await goTo("home");
    await page.locator(".home-banner img.bn-logo.bare").waitFor();
    await goTo("admin-banner");
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.getByRole("button", { name: "Phone", exact: true }).click();
    if ((await page.locator("#banner-preview").boundingBox()).width > 360) throw new Error("Phone preview did not narrow");
    await section("Logo");
    await page.getByRole("button", { name: "Remove from library", exact: true }).click();
    await page.getByRole("button", { name: "Discard changes" }).click();
    await section("Logo");
    await library.getByRole("radio", { name: "White background (transparent)", exact: true }).waitFor();
  } finally {
    const sheet = page.locator('#scrim [data-act="close-sheet"]').first();
    if (await sheet.isVisible()) await sheet.click();
    await page.evaluate(({ banner, logo, role }) => {
      Object.assign(__app.S.church(), { banner, logo });
      __app.S.membership().roleId = role;
      __app.S.save();
    }, before);
    if (await page.getByRole("button", { name: "Discard changes" }).isVisible()) await page.getByRole("button", { name: "Discard changes" }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await goTo("admin");
  }
});
await step("sepia and the dove logo", async () => {
  await goTo("settings"); await page.check('input[name=theme][value="sepia"]', { force: true });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "sepia");
  const look = await page.evaluate(() => ({ bg: getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim(), meta: document.querySelector('meta[name="theme-color"]').content }));
  if (look.bg !== "#f1e5ce" || look.meta !== "#f1e5ce") throw new Error(`sepia didn't apply: ${JSON.stringify(look)}`);
  await page.check('input[name=theme][value="auto"]', { force: true });
  // A church's light or dark choice is for its own screens: a member's phone keeps following the phone's setting.
  const wasMode = await page.evaluate(() => { const c = __app.S.church(), was = c.theme.mode; c.theme.mode = "dark"; delete __app.S.state.prefs.themeChosen; __app.S.save(); return was; });
  await goTo("events"); await goTo("home");
  const kept = await page.evaluate(() => document.documentElement.dataset.theme || "");
  await page.evaluate((was) => { __app.S.church().theme.mode = was; __app.S.save(); }, wasMode);
  if (kept) throw new Error(`the church's mode changed a member's phone to ${kept}`);
  const icons = await page.evaluate(async () => { const m = await (await fetch("manifest.webmanifest")).json(); return [m.icons.map((i) => i.purpose).join(","), document.querySelector('link[rel="apple-touch-icon"]').getAttribute("href"), typeof __app === "object"]; });
  if (!icons[0].includes("maskable") || !icons[1].includes("apple-touch-icon")) throw new Error(`app icons not set up: ${icons}`);
});
await step("theme switch, features, colors, fonts, crop and screen footer", async () => {
  // Device, Light, Dark and Sepia at the bottom of every page. Device follows the phone's setting.
  await goTo("events"); await page.click('.page-foot [data-act=quick-theme][data-v="sepia"]');
  await page.waitForFunction(() => document.documentElement.dataset.theme === "sepia");
  await page.click('.page-foot [data-act=quick-theme][data-v="auto"]');
  await page.waitForFunction(() => !document.documentElement.dataset.theme);
  if (!(await page.$(".page-foot .pf-sign .ofc-mark"))) throw new Error("the Our Faithful sign-off should be at the bottom of the page");
  // Turning a feature off hides its screens and links.
  await goTo("admin-features"); await page.uncheck('input[name="m_rooms"]', { force: true }); await page.click('form[data-form="admin-features"] button.btn.block');
  await goTo("ministry"); if (await page.$('a.row[href="#rooms"]')) throw new Error("Rooms should be hidden when the feature is off");
  await goTo("rooms"); await page.waitForFunction(() => location.hash === "#home");
  await goTo("admin-features"); await page.check('input[name="m_rooms"]', { force: true }); await page.click('form[data-form="admin-features"] button.btn.block');
  // Colors from a picture become the church color in the same form.
  await goTo("admin-account");
  await page.setInputFiles('input[data-field="logo"]', join(root, "icons", "icon-512.png"));
  await page.waitForSelector('[data-colors-for="logo"] .cp-swatch');
  const picked = await page.getAttribute('[data-colors-for="logo"] .cp-swatch', "data-color");
  await page.click('[data-colors-for="logo"] .cp-swatch');
  if ((await page.inputValue('input[name="customColor"]')) !== picked) throw new Error("a color from the logo should fill the church color");
  // Crop to a square.
  await page.click('[data-act=crop-image][data-field="logo"]'); await page.waitForSelector("#crop-box");
  await page.click('[data-act=crop-shape][data-k="1:1"]'); await page.click("[data-act=crop-apply]");
  await page.waitForFunction(() => document.querySelector('input[name="logo"]').value.startsWith("data:image/png"));
  await page.click('form[data-form="admin-account"] button.btn:not([type=button])');
  // A font from the library on the banner.
  await goTo("admin-banner"); await page.click("[data-act=banner-section][data-section=text]");
  await page.click('.fp-card:has(input[value="playfair"])');
  await page.waitForFunction(() => /Playfair/.test(document.querySelector("#banner-preview .bn-head")?.getAttribute("style") || ""));
  // Drag the headline, lock it, and it stays put. Positions are measured against the banner, since the page scrolls.
  const rel = () => page.evaluate(() => { const b = document.querySelector("#banner-preview .banner").getBoundingClientRect(), t = document.querySelector("#banner-preview [data-move=text]").getBoundingClientRect(); return t.left - b.left; });
  const drag = async (dx, dy) => { await page.evaluate(() => document.querySelector("#banner-preview .banner").scrollIntoView({ block: "center" })); const t = await page.locator("#banner-preview [data-move=text]").boundingBox();
    const x = t.x + t.width / 2, y = t.y + t.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 5 }); await page.mouse.up(); };
  const x0 = await rel(); await drag(60, -20); const x1 = await rel();
  await page.click("[data-act=banner-section][data-section=layout]"); await page.click("#banner-arrange [data-act=banner-lock][data-key=text]");
  await drag(80, 30); const x2 = await rel();
  if (Math.abs(x1 - x0) < 20 || Math.abs(x2 - x1) > 1) throw new Error(`the headline should move when dragged and stay put once locked: ${x0}, ${x1}, ${x2}`);
  await page.click("[data-act=banner-discard]");
  // The logo and information footer on slides.
  await goTo("admin-screenfooter"); await page.check("input[name=slides]", { force: true }); await page.click("label.pos-cell.top-right");
  await page.fill("input[name=text]", "Welcome home"); await page.click('form[data-form="screen-footer"] button.btn');
  await goTo("present-service-riverside-svc-1"); await page.waitForSelector(".stage .sfoot.top-right");
  await goTo("admin-screenfooter"); await page.uncheck("input[name=slides]", { force: true }); await page.click('form[data-form="screen-footer"] button.btn');
});
await step("appearance, Home layout and tabs", async () => {
  await goTo("admin"); await page.click('a.row[href="#admin-appearance"]'); await page.waitForSelector(".ap-preview");
  const before = await page.evaluate(() => __app.S.church().color);
  // A change is a draft: only the editor sees it, until it's published.
  await page.click('.cpick [data-act=cp-pick][data-color="#be185d"]'); await page.check('input[name=font][value=classic]', { force: true });
  await page.waitForSelector(".draft-bar");
  if ((await page.evaluate(() => [document.documentElement.dataset.font, __app.S.church().color])).join() !== `classic,${before}`) throw new Error("the draft should preview without publishing");
  await goTo("home"); await page.waitForSelector(".draft-bar");
  await page.click(".draft-bar [data-act=look-publish]");
  const pub = await page.evaluate(() => [__app.S.church().color, __app.S.church().theme.font, !!__app.S.church().themeDraft]);
  if (pub.join() !== "#be185d,classic,false") throw new Error(`publish didn't save the look: ${pub}`);
  if (await page.$(".draft-bar")) throw new Error("the draft bar should go away after publishing");
  // Home sections: hide Announcements, move Shortcuts to the top.
  await goTo("admin-homelayout"); await page.waitForSelector("#home-build");
  await page.uncheck('[data-change=home-toggle][data-id="news"]');
  while (!(await page.isDisabled('[data-act=home-move][data-id="quick"][data-dir="-1"]'))) await page.click('[data-act=home-move][data-id="quick"][data-dir="-1"]');
  if ((await page.evaluate(() => [...document.querySelectorAll("#home-build [data-id]")].map((x) => x.dataset.id)[0])) !== "quick") throw new Error("Shortcuts didn't move to the top");
  await goTo("home"); await page.waitForSelector(".quick");
  if (await page.$('.sec-head:has-text("Announcements")')) throw new Error("hidden Announcements still on Home");
  // Tabs: swap Give for Prayer, rename it, and a More tab lists the rest.
  await goTo("admin-tabs"); await page.click('[data-act=tab-remove][data-id="give"]'); await page.click('[data-act=tab-add][data-id="prayer"]');
  await page.fill('[data-change=tab-rename][data-id="prayer"]', "Pray"); await page.press('[data-change=tab-rename][data-id="prayer"]', "Tab");
  await page.waitForSelector('.tabs a[href="#connect"]:has-text("Pray")');
  await page.click('[data-act=tab-remove][data-id="connect"]'); await page.click('[data-act=tab-add][data-id="more"]');
  await page.click(".tabs [data-act=tab-more]"); await page.waitForSelector('#scrim a.row[href="#give"]'); await shot("21-tabs-more"); await page.click('#scrim a.row[href="#give"]');
  await page.waitForFunction(() => location.hash === "#give");
  await goTo("admin-tabs"); await page.click("[data-act=tabs-reset]"); await goTo("admin-homelayout"); await page.click("[data-act=home-reset]");
  await page.evaluate((c) => { __app.S.updateChurch({ color: c, theme: null }); __app.render(); }, before);
});
await step("webhooks and embeds", async () => {
  await goTo("admin-integrations"); await page.click("[data-act=hook-edit]:not([data-id])");
  await page.click('#scrim [data-act=hook-edit][data-dest="custom"]');   // first, where it goes
  await page.fill("#scrim input[name=url]", "https://example.com/hooks/church"); await sheetSubmit(); await sheetGone();
  await page.click("[data-act=hook-edit][data-id]"); await page.click("#scrim [data-act=hook-test]"); await page.waitForSelector("[data-act=hook-log]");
  await page.click("[data-act=embed-edit]:not([data-id])"); await page.fill("#scrim input[name=title]", "Church store"); await page.fill("#scrim input[name=url]", "https://example.com/store"); await sheetSubmit(); await sheetGone();
  await goTo("connect"); await page.click("[data-act=prayer-new]"); await page.fill("#scrim textarea[name=text]", "Webhook check"); await sheetSubmit(); await sheetGone();
  await goTo("admin-integrations"); await expectText("prayer.created"); await page.click("[data-act=hook-log] >> nth=0"); await page.waitForSelector("#scrim pre.code"); await shot("09-webhook");
});
await step("sermon builder", async () => {
  await goTo("docs-sermon"); await page.click('a[href="#build-riverside-doc-vine"]'); await shot("10-builder");
  await page.click('[data-act=dblock-new][data-type="point"]'); await page.fill("#scrim textarea[name=text]", "Stay connected this week"); await page.fill("#scrim textarea[name=notes]", "Pause here"); await sheetSubmit(); await sheetGone();
  await page.click("[data-act=block-vis] >> nth=0");
  await page.click('[data-act=dblock-new][data-type="scripture"]'); await page.fill("#scrim input[name=ref]", "Ps 23"); await page.click("#scrim [data-act=fill-bible]");
  await page.waitForFunction(() => document.querySelector("#scrim textarea[name=text]").value.includes("shepherd"));
  await sheetSubmit(); await sheetGone();
  await goTo("resource-riverside-doc-vine"); await expectText("Private"); await shot("11-presenter-page");
  await goTo("outline-riverside-doc-vine"); await expectText("You can't manufacture fruit");
});
await step("present a sermon", async () => {
  await goTo("present-doc-riverside-doc-vine"); await page.waitForSelector("#stage"); await shot("12-present");
  for (let i = 0; i < 40 && await page.$('[data-act="pres-go"][data-d="1"]:not([disabled])'); i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("b"); await page.keyboard.press("l");
  await page.click('[data-act=pres-mode][data-mode="scroll"]'); await page.waitForSelector(".scroll-slides"); await page.click('[data-act=pres-mode][data-mode="slideshow"]');
});
await step("service plan and songs", async () => {
  await goTo("services"); await page.click('a[href="#service-riverside-svc-1"]'); await shot("13-service-plan");
  await page.click("[data-act=seg-edit] >> nth=0"); await page.click("#scrim [data-act=item-save]"); await sheetSubmit(); await sheetGone();
  await page.click("[data-act=seg-add]"); await page.click('[data-act=seg-new][data-type="creed"]'); await page.fill("#scrim textarea[name=text]", "We believe in God the Father\n\nAnd in Jesus Christ"); await sheetSubmit(); await sheetGone();
  await goTo("present-service-riverside-svc-1"); await page.waitForSelector("#stage");
  let n = 0; for (; n < 120 && await page.$('[data-act="pres-go"][data-d="1"]:not([disabled])'); n++) await page.click('[data-act="pres-go"][data-d="1"]');
  if (n < 15) throw new Error(`only ${n} slides in the service`);
  await page.click('[data-act=pres-jump][data-i="3"]'); await shot("14-present-service");
  await goTo("songs"); await page.click("[data-act=song-edit]:not([data-id])"); await page.fill("#scrim input[name=title]", "New song"); await page.fill("#scrim textarea[name=pasteText]", "[Verse]\nLine one\nLine two"); await sheetSubmit();
  await page.waitForSelector("#scrim .err"); await page.fill("#scrim input[name=copyright]", "© 2024 Example Music"); await sheetSubmit(); await sheetGone();
  // Verse of the Day on Home: with no answer from the service it shows a verse from the app's own list, from the BSB.
  await goTo("home"); await page.waitForSelector(".votd .votd-text", { timeout: 8000 }); await expectText("Verse of the Day");
  const votdHref = await page.getAttribute(".votd .votd-ref a", "href"); if (!/^#bible-/.test(votdHref || "")) throw new Error("verse of the day link: " + votdHref);
  // Hymn library: search, open a hymn, add it to the church's songs, and see it listed there.
  await goTo("hymns"); await page.waitForSelector("#hymn-list");
  await page.fill("input[data-target='#hymn-list']", "It Is Well"); await page.click("#hymn-list [data-act=hymn-open]:not([hidden])");
  await page.waitForSelector("#scrim [data-act=hymn-add]"); await shot("14b-hymn"); await page.click("#scrim [data-act=hymn-add]"); await sheetGone();
  await goTo("songs"); await expectText("It Is Well With My Soul");
  // Song files: an OpenLP (OpenLyrics) file and an OpenSong file with a chord line, then export one back out.
  const olx = `<?xml version="1.0" encoding="UTF-8"?><song xmlns="http://openlyrics.info/namespace/2009/song" version="0.9"><properties><titles><title>Test Import Hymn</title></titles><authors><author>Isaac Watts</author></authors><copyright>Public domain</copyright><verseOrder>v1 c1 v2 c1</verseOrder></properties><lyrics><verse name="v1"><lines><chord name="G"/>First verse line one<br/>first verse line two</lines></verse><verse name="c1"><lines>Chorus line</lines></verse><verse name="v2"><lines>Second verse</lines></verse></lyrics></song>`;
  const osx = `<?xml version="1.0" encoding="UTF-8"?><song><title>Test OpenSong Song</title><author>Fanny Crosby</author><copyright>Public domain</copyright><presentation>V1 C V1</presentation><lyrics>[V1]\n.G       D\n Hello there world\n[C]\n Sing it now</lyrics></song>`;
  await page.setInputFiles("input[data-change=songs-import]", [{ name: "test.xml", mimeType: "application/xml", buffer: Buffer.from(olx) }, { name: "Test OpenSong Song", mimeType: "", buffer: Buffer.from(osx) }]);
  await page.waitForTimeout(300); await expectText("Test Import Hymn"); await expectText("Test OpenSong Song");
  const imported = await page.evaluate(() => __app.S.list("songs").filter((s) => s.imported).map((s) => ({ t: s.title, order: s.order, parts: s.parts.map((p) => `${p.label}:${p.lyrics}`) })));
  const os = imported.find((x) => x.t === "Test OpenSong Song"), ol = imported.find((x) => x.t === "Test Import Hymn");
  if (!ol || ol.parts.length !== 3 || !ol.parts[0].includes("[G]First verse") || ol.order.join() !== "Verse 1,Chorus 1,Verse 2,Chorus 1") throw new Error("OpenLyrics import: " + JSON.stringify(ol));
  if (!os || !os.parts[0].includes("[G]Hello th[D]ere world")) throw new Error("OpenSong import: " + JSON.stringify(os));
  await page.click("#song-list [data-act=song-edit]:has-text('Test Import Hymn')"); await page.waitForSelector("#scrim [data-act=song-export]");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#scrim [data-act=song-export]")]);
  const xml = readFileSync(await dl.path(), "utf8");
  if (!xml.includes('<chord name="G"/>First verse') || !xml.includes("<verseOrder>v1 c1 v2 c1</verseOrder>")) throw new Error("export: " + xml.slice(0, 400));
  await page.click("#scrim [data-act=close-sheet], #scrim .sheet-close").catch(() => {}); await page.keyboard.press("Escape").catch(() => {});
  await goTo("services"); await page.click("[data-act=plan-new]"); await page.selectOption("#scrim select[name=from]", "library"); await sheetSubmit(); await page.waitForSelector("text=Order of service");
});
const titles = (sel = "#sort-list > [data-index] .block-top b") => page.$$eval(sel, (bs) => bs.map((b) => b.textContent.trim()));
async function drag(fromIndex, toIndex) {
  const h = await page.$(`#sort-list > [data-index="${fromIndex}"] [data-drag]`), target = await page.$(`#sort-list > [data-index="${toIndex}"]`);
  await h.evaluate((el) => el.scrollIntoView({ block: "center" })); const a = await h.boundingBox(); const b = await target.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  const y = toIndex > fromIndex ? b.y + b.height * 0.8 : b.y + b.height * 0.2;
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + a.width / 2, a.y + (y - a.y) * i / 8);
  await page.mouse.up(); await page.waitForTimeout(120);
}
await step("reorder, sections and layouts in a service plan", async () => {
  await goTo("service-riverside-svc-1");
  const before = await titles();
  await drag(1, 3);
  const after = await titles();
  if (after[3] !== before[1]) throw new Error(`drag didn't move the segment: ${after.slice(0, 5).join(" | ")}`);
  await page.click('[data-act=seg-edit][data-i="3"]'); await page.selectOption("#scrim select[name=_pos]", "1"); await sheetSubmit(); await sheetGone();
  if ((await titles())[1] !== before[1]) throw new Error("position picker didn't move the segment back");
  const iAmazing = (await titles()).indexOf("Amazing Grace");
  await page.click(`[data-act=seg-edit][data-i="${iAmazing}"]`); await page.uncheck('#scrim input[name=sections][value="Verse 2"]'); await sheetSubmit(); await sheetGone();
  await expectText("Verse 1, Verse 3");
  const iRead = (await titles()).indexOf("Scripture reading");
  await page.click(`[data-act=seg-edit][data-i="${iRead}"]`); await page.click("#scrim [data-act=item-save]");
  await page.fill("#scrim input[name=name]", "Vine reading, short"); await page.check('#scrim input[name=p_mode][value=some]', { force: true });
  for (const v of ["5", "6", "7", "8"]) await page.uncheck(`#scrim input[name=p_keys][value="${v}"]`);
  await sheetSubmit(); await sheetGone();
  await goTo("library"); await expectText("Vine reading, short"); await expectText("John 15:1-4");
  await goTo("service-riverside-svc-1"); await page.click("[data-act=layout-save]");
  await page.fill("#scrim input[name=name]", "Test layout");
  await page.check('#scrim input[name=i0_mode][value=empty]', { force: true }); await page.check('#scrim input[name=i1_mode][value=skip]', { force: true });
  await page.check('#scrim input[name=i5_mode][value=some]', { force: true }); await page.uncheck('#scrim input[name=i5_keys][value="1"]');
  await sheetSubmit(); await sheetGone();
  await goTo("layouts-service"); await expectText("Test layout"); await expectText("Standard Sunday"); await shot("19-layouts");
  await page.click("[data-act=layout-open] >> text=Test layout"); await page.fill("#scrim input[name=name]", "Test layout renamed"); await page.click("#scrim form[data-form=layout-rename] button"); await sheetGone();
  await page.click("[data-act=layout-open] >> text=Test layout renamed"); await page.click('#scrim [data-act=plan-new]');
  await page.fill("#scrim input[name=date]", "2026-12-20"); await sheetSubmit(); await page.waitForSelector("#sort-list");
  const n = (await titles()).length; if (n !== 12) throw new Error(`plan from layout has ${n} segments, expected 12`);
  await page.click("[data-act=layout-insert]"); await page.click('#scrim [data-act=layout-insert-go] >> nth=0'); await sheetGone();
  await shot("20-plan-from-layout");
  await goTo("present-service-riverside-svc-1"); await page.waitForSelector("#stage");
  for (let i = 0; i < 80 && await page.$('[data-act="pres-go"][data-d="1"]:not([disabled])'); i++) await page.keyboard.press("ArrowRight");
});
await step("reorder and layouts in the sermon builder", async () => {
  await goTo("build-riverside-doc-vine");
  const before = await titles(); await drag(0, 2);
  if ((await titles())[2] !== before[0]) throw new Error("builder drag didn't move the item");
  await page.focus('#sort-list > [data-index="2"] [data-drag]'); await page.keyboard.press("ArrowUp");
  if ((await titles())[1] !== before[0]) throw new Error("keyboard reorder didn't move the item");
  await page.click('[data-act=dblock-edit][data-i="1"]'); await page.click("#scrim [data-act=item-save]"); await page.fill("#scrim input[name=name]", "Opening keynote"); await sheetSubmit(); await sheetGone();
  await page.click("[data-act=layout-save]"); await page.fill("#scrim input[name=name]", "Vine outline");
  await page.check('#scrim input[name=i0_mode][value=empty]', { force: true }); await sheetSubmit(); await sheetGone();
  await goTo("docs-sermon"); await page.click("[data-act=new-doc]");
  await page.fill("#scrim input[name=title]", "From a layout"); await page.fill("#scrim input[name=passage]", "Romans 12:1-2");
  await page.fill("#scrim input[name=sfq]", "three-point"); await page.click('#scrim .sf-opt[data-title="Three-point sermon"]'); await sheetSubmit();
  await page.waitForFunction(() => document.body.textContent.includes("living sacrifice"));
  const n = (await titles()).length; if (n !== 7) throw new Error(`doc from layout has ${n} items, expected 7`);
  await page.click("[data-act=saved-blocks]"); await page.click("#scrim [data-act=saved-block-add] >> text=Opening keynote"); await sheetGone();
  await shot("21-doc-from-layout");
});
await step("volunteer scheduling", async () => {
  await goTo("serving"); await page.click('[data-act=team-join][data-team="Media"]'); await page.waitForSelector('[data-act=team-leave][data-team="Media"]');
  await page.click("[data-act=away-add]"); await page.fill("#scrim input[name=from]", "2027-01-10"); await page.fill("#scrim input[name=to]", "2027-01-12"); await sheetSubmit(); await sheetGone();
  await expectText("Jan 10"); await shot("21-serving");
  await goTo("teams"); await expectText("Upcoming services"); await page.click('a[href="#crew-riverside-svc-1"]'); await page.waitForSelector(".crew-row");
  await page.click("[data-act=crew-fill]"); await page.waitForTimeout(150);
  if (await page.$("#scrim")) await page.click("#scrim button[data-act=close-sheet].btn");
  await expectText("Wes Parker"); // nobody else on Media is free, so the scheduler (on the team now) gets a spot
  await page.click('[data-act=crew-add][data-position="Keys"]'); await page.click("#cand-list [data-act=crew-assign]:not([disabled]) >> nth=0"); await sheetGone();
  await page.click(".crew-person.pending >> nth=0"); await page.click('#scrim [data-act=crew-set][data-status="accepted"]'); await sheetGone();
  await shot("22-crew");
  await goTo("serving"); await page.click('.ask-card [data-act=ask-no] >> nth=0'); await page.fill("#scrim input[name=note]", "Sick that week"); await sheetSubmit(); await sheetGone();
  await expectText("Can't serve"); await page.click('.ask-card [data-act=ask-yes] >> nth=0'); await expectText("Confirmed");
  await goTo("team-0"); await page.click("[data-act=team-edit]"); await page.fill("#scrim textarea[name=positions]", "Worship leader\nVocals\nKeys\nGuitar\nBass\nDrums"); await sheetSubmit(); await sheetGone(); await expectText("Bass");
  await goTo("teams"); await page.click("[data-act=team-new]"); await page.fill("#scrim input[name=name]", "Hospitality"); await page.fill("#scrim textarea[name=positions]", "Welcome table"); await sheetSubmit(); await sheetGone(); await page.waitForSelector("text=Welcome table");
  await goTo("alerts"); await expectText("Earlier notifications");
});
await step("presenter shortcut and long stage lyrics", async () => {
  await goTo("home");
  const original = await page.evaluate(() => {
    const { S } = __app;
    const m = S.membership();
    const church = S.church();
    const song = S.get("songs", "riverside-song-amazing");
    return { role: m.roleId, owner: church.ownerId, lyrics: song.lyrics, order: song.order };
  });
  const viewport = page.viewportSize();
  try {
    await page.evaluate(() => {
      const { S } = __app;
      S.church().ownerId = "u-dana";
      S.membership().roleId = "member";
      __app.render();
    });
    if (await page.$('a[href="#presenter"]')) throw new Error("Presenter shortcut shown to a member");
    await goTo("presenter"); await page.waitForFunction(() => location.hash === "#home");
    await page.evaluate(() => {
      const { S } = __app;
      S.membership().roleId = "admin";
      const song = S.get("songs", "riverside-song-amazing");
      song.lyrics += "\n\n[Verse 4]\n" + Array(12).fill("This is a very long next line for the stage display preview").join("\n");
      song.order += ", Verse 4";
      // An earlier step may have picked sections for this song in the plan; play the whole song here.
      for (const seg of S.get("services", "riverside-svc-1")?.segments || []) if (seg.content?.songId === song.id) delete seg.content.sections;
      S.save(); __app.render();
    });
    if (!(await page.$('.quick a[href="#presenter"]'))) await page.click(".quick [data-act=quick-more]");
    await page.click('.quick a[href="#presenter"]');
    await page.waitForSelector('a[href="#present-doc-riverside-doc-vine"]');
    await goTo("present-service-riverside-svc-1");
    await page.click('[data-act=pres-mode][data-mode="stage"]');
    await page.locator('.slide-pick').filter({ hasText: "Verse 3: Through many dangers" }).click();
    await page.waitForSelector('.sm-now:has-text("Through many dangers")');
    await page.waitForSelector('.sm-next:has-text("very long next line")');
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const [width, height] of [[390, 667], [667, 390], [1280, 720]]) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(250);   // crossing the desktop width redraws the page
      const controls = await page.locator('.present-controls').boundingBox();
      if (!controls || controls.y < 0 || controls.y + controls.height > height) throw new Error(`Stage controls out of view at ${width} × ${height}`);
    }
  } finally {
    await page.setViewportSize(viewport);
    await page.evaluate((was) => {
      const { S, pres } = __app;
      S.church().ownerId = was.owner;
      S.membership().roleId = was.role;
      Object.assign(S.get("songs", "riverside-song-amazing"), { lyrics: was.lyrics, order: was.order });
      pres.mode = "slideshow";
      S.save();
    }, original);
    await goTo("home");
  }
});
await step("stage display, countdown and overlay", async () => {
  await goTo("service-riverside-svc-1"); await page.click("[data-act=seg-add]"); await page.click('[data-act=seg-new][data-type="countdown"]');
  await page.selectOption("#scrim select[name=_pos]", "0"); await sheetSubmit(); await sheetGone(); await expectText("Before");
  await goTo("present-service-riverside-svc-1"); await page.click('[data-act=pres-jump][data-i="1"]'); await page.waitForSelector("#stage .slide-countdown");
  await page.click('[data-act=pres-mode][data-mode="stage"]'); await page.waitForSelector(".stage-mon");
  await page.fill("#stage-msg-in", "Repeat the chorus"); await page.click("form[data-form=stage-msg] button"); await page.waitForSelector(".sm-msg");
  await page.click('[data-act=pres-jump][data-i="4"]'); await page.waitForTimeout(1100);
  if (!/left|over/.test(await page.textContent(".sm-timer"))) throw new Error("segment timer missing");
  await shot("23-stage");
  await page.click("[data-act=pres-overlay]"); await page.waitForSelector("#scrim .ov-frame .ov-lt"); await shot("24-overlay"); await page.click("#scrim [data-act=close-sheet]");
  await page.click("[data-act=pres-captions]"); await page.waitForTimeout(300);
  await page.click('[data-act=pres-mode][data-mode="slideshow"]');
  await goTo("stage-service-riverside-svc-1"); await page.waitForSelector(".stage-mon.full"); await shot("25-stage-window");
  await goTo("overlay-service-riverside-svc-1"); await page.waitForSelector(".ov-frame");
  await goTo("home"); await page.waitForSelector(".home-top");
  if (await page.evaluate(() => document.documentElement.classList.contains("overlay-page") || document.body.classList.contains("presenting"))) throw new Error("overlay or presenting styles stuck after leaving");
});
await step("check-in kiosk", async () => {
  await goTo("kiosk"); await page.click("form[data-form=kiosk-start] button"); await page.waitForSelector(".keypad");
  for (const k of "0142") await page.click(`.keypad [data-k="${k}"]`);
  await page.click(".kiosk-fam >> nth=0"); await page.waitForSelector(".kid-tile"); await expectText("Peanuts"); await shot("26-kiosk-kids");
  await page.click("[data-act=kiosk-checkin]"); await page.waitForSelector(".kiosk-done");
  const n = await page.$$eval(".label-sheet .label", (x) => x.length); if (n !== 3) throw new Error(`expected 3 tags, got ${n}`);
  await shot("27-kiosk-tags");
  await page.click(".kiosk-done [data-act=kiosk-reset]"); await page.fill("#kq", "alva"); await page.waitForSelector(".kiosk-fam"); await page.fill("#kq", "");
  await page.click("[data-act=kiosk-guest]"); await page.fill("input[name=name]", "Rosa Diaz"); await page.fill("input[name=phone]", "(770) 555-0199");
  await page.fill("input[name=kid0]", "Ava"); await page.fill("input[name=allergy0]", "Eggs");
  await page.fill("[data-row='0'] [data-bd=m]", "Mar"); await page.fill("[data-row='0'] [data-bd=d]", "14"); await page.fill("[data-row='0'] [data-bd=y]", "2020");
  if ((await page.inputValue("input[name=birth0]")) !== "2020-03-14") throw new Error("kiosk birthday boxes didn't make a date"); await shot("26b-kiosk-guest"); await page.click("[data-act=kiosk-more]"); await page.fill("input[name=kid1]", "Leo");
  await page.click("form[data-form=kiosk-guest] button.btn:not([type=button])"); await page.waitForSelector(".kiosk-done"); await expectText("Allergy: Eggs");
  await page.click("[data-act=kiosk-exit]"); await page.click("#scrim [data-act=kiosk-leave]"); await page.waitForSelector("form[data-form=checkout]");
});
await step("release at pickup", async () => {
  await expectText("Allergy alerts");
  const code = await page.$eval(".row:has-text('Nora Bell') .code", (e) => e.textContent.trim());
  await page.fill("form[data-form=checkout] input[name=code]", code); await page.click("form[data-form=checkout] button");
  await page.waitForSelector('#scrim [data-act=release][data-name="Sue Bell"]'); await page.waitForTimeout(300); await shot("28-release");
  await page.click('#scrim [data-act=release][data-name="Sue Bell"]'); await sheetGone(); await expectText("Picked up by Sue");
});
await step("song sections", async () => {
  await goTo("songs"); await page.click("[data-act=song-edit][data-id=riverside-song-assurance]"); await page.waitForSelector("#sp-list");
  if ((await page.$$("#sp-list > .sp")).length !== 6) throw new Error("Blessed Assurance should open with 6 sections");
  const iCh = (await page.$$eval("#sp-list [data-sp=label]", (xs) => xs.map((x) => x.value))).indexOf("Chorus");
  await page.fill(`#sp-list [data-sp=label][data-i="${iCh}"]`, "Refrain");
  await page.click("#scrim [data-act=sp-custom]"); await page.fill("#sp-custom-name", "Tag"); await page.press("#sp-custom-name", "Enter");
  await page.waitForSelector("#sp-list > .sp.pt-custom"); await page.fill("#sp-list > .sp.pt-custom textarea", "Praising my Savior all the day long");
  await page.click('#sp-order [data-act=sp-order-add] >> text=Tag');
  const order = await page.$$eval("#sp-order .sp-order li", (xs) => xs.map((x) => x.textContent.trim()));
  if (order.filter((x) => x === "Refrain").length !== 3 || order.at(-1) !== "Tag") throw new Error(`order: ${order.join(", ")}`);
  await page.selectOption('#sp-list [data-sp=type][data-i="0"]', "verse"); // the intro becomes a verse and follows its kind
  if ((await page.inputValue('#sp-list [data-sp=label][data-i="0"]')) !== "Verse 4") throw new Error("changing the kind didn't relabel");
  await page.selectOption('#sp-list [data-sp=type][data-i="0"]', "intro");
  await shot("50-song-sections"); await sheetSubmit(); await sheetGone();
  // Pasted lyrics with plain headings split into sections.
  await page.click("[data-act=song-edit]:not([data-id])"); await page.fill("#scrim input[name=title]", "Split test");
  await page.fill("#scrim textarea[name=pasteText]", "Verse 1\nOne\nTwo\n\nPre-Chorus\nThree\n\nChorus\nFour\nFive\n\nBridge\nSix\n\nOutro"); await page.click("#scrim [data-act=song-split]");
  const kinds = await page.$$eval("#sp-list > .sp", (xs) => xs.map((x) => [...x.classList].find((c) => c.startsWith("pt-"))));
  if (kinds.join() !== "pt-verse,pt-prechorus,pt-chorus,pt-bridge,pt-outro") throw new Error(`split kinds: ${kinds.join()}`);
  await page.check("#scrim input[name=publicDomain]"); await sheetSubmit(); await sheetGone();
  // The presenter: section buttons, skipping ahead, and playing a section again.
  const tv = await ctx.newPage(); await tv.setViewportSize({ width: 1280, height: 720 }); tv.on("pageerror", (e) => errors.push(`display: ${e.message}`));
  await tv.goto(base + "#display-service-riverside-svc-1"); await tv.waitForSelector(".display .stage");
  await page.setViewportSize({ width: 1280, height: 900 });
  await goTo("present-service-riverside-svc-1"); await page.click(".slide-pick >> text=Intro: Blessed Assurance"); await page.waitForSelector(".song-bar .sec-chip.on");
  await page.keyboard.press("3"); // Refrain: next one in the plan
  if ((await page.textContent(".song-bar .sec-chip.on")).trim().replace(/^\d/, "") !== "Refrain") throw new Error("key 3 didn't go to the refrain");
  await page.click(".song-bar .sec-chip >> text=Verse 1"); await page.waitForSelector(".live-tag");
  await tv.waitForFunction(() => document.querySelector(".display .slide-lyrics")?.textContent.startsWith("Blessed assurance"));
  await shot("51-present-sections");
  await page.click('[data-act="pres-go"][data-d="1"]'); // Verse 1 is one slide, so the plan carries on after the refrain
  if (await page.$(".live-tag")) throw new Error("still on the added section");
  if (!(await page.textContent("#stage")).includes("Perfect submission, perfect delight")) throw new Error("didn't carry on with Verse 2");
  await tv.close(); await page.setViewportSize({ width: 390, height: 844 });
});
await step("individual slide backgrounds and welcome logo", async () => {
  await goTo("home");
  const imagePath = join(root, "icons", "icon-192.png");
  const original = await page.evaluate(() => {
    const { S } = __app, c = S.church();
    const plan = S.get("services", "riverside-svc-1"), playlist = S.get("signage", "sign-lobby");
    const doc = S.get("docs", "riverside-doc-vine");
    const was = { owner: c.ownerId, logo: c.logo, banner: c.banner, plan: plan.slideDesign, slides: structuredClone(playlist.slides), docDesign: doc.slideDesign, updated: doc.updated };
    c.ownerId = S.me().id;
    c.logo = location.origin + "/icons/icon-192.png";
    c.banner = { ...c.banner, bg: { type: "image", image: c.logo } };
    S.flush();
    return was;
  });
  const upload = async () => {
    await page.locator('#scrim input[type=file][data-field="bg"]').setInputFiles(imagePath);
    await page.waitForSelector('#scrim [data-preview="bg"] img[src^="data:image/"]');
  };
  try {
    await goTo("signedit-sign-lobby");
    await page.locator(".sign-preview .sg-welcome").waitFor();
    if (await page.locator(".sign-preview .sg-welcome .sg-mark").count()) throw new Error("The welcome slide duplicated its background logo");
    await page.locator('[data-act="sign-slide"][data-i="0"]').click();
    await upload();
    await page.locator('#scrim input[name="showLogo"]').uncheck();
    await sheetSubmit(); await sheetGone();
    await page.locator('.sign-preview .k-welcome > img.sg-bg').waitFor();
    await page.locator('[data-act="sign-slide"][data-i="0"]').click();
    await page.fill('#scrim input[name="title"]', "Glad you’re here");
    await page.fill('#scrim input[name="body"]', "");
    await page.fill('#scrim input[name="churchLabel"]', "Sunday Gathering");
    await page.selectOption('#scrim select[name="welcomePosition"]', "top-left");
    await page.selectOption('#scrim select[name="namePosition"]', "bottom-right");
    await sheetSubmit(); await sheetGone();
    await page.locator('.sign-preview [data-position="top-left"] .sg-big').filter({ hasText: "Glad you’re here" }).waitFor();
    const churchName = page.locator('.sign-preview [data-position="bottom-right"] .sg-church');
    if (await churchName.textContent() !== "Sunday Gathering") throw new Error("Welcome slide name did not update");
    if (await page.locator(".sign-preview .sg-sub").count()) throw new Error("Cleared subtitle fell back to the banner");
    if (await churchName.locator("..").evaluate((el) => getComputedStyle(el).alignItems) !== "flex-end") throw new Error("Selected position did not move the name right");
    await page.locator('[data-act="sign-slide"][data-i="1"]').click();
    await upload();
    await sheetSubmit(); await sheetGone();
    await page.locator('[data-act="sign-pick"]').click();
    await page.locator('.sign-preview .k-services > img.sg-bg').waitFor();
    await goTo("service-riverside-svc-1");
    await page.getByRole("link", { name: "Edit slides" }).click();
    const first = page.locator('[data-act="slide-design"][data-key="before"]');
    await first.click();
    await upload();
    await page.fill('#scrim input[name="churchLabel"]', "");
    await page.locator('#scrim input[name="showLogo"]').uncheck();
    await sheetSubmit(); await sheetGone();
    await goTo("present-service-riverside-svc-1");
    await page.locator('[data-act="pres-jump"][data-i="0"]').click();
    await page.locator('#stage .k-logo > img.slide-bg').waitFor();
    if (await page.locator("#stage .slide-logo, #stage .slide-church").count()) throw new Error("Logo and church name were not hidden");
    await page.getByRole("button", { name: "Next slide" }).click();
    if (await page.locator("#stage img.slide-bg").count()) throw new Error("Custom background spread to the next slide");
    await goTo("slides-doc-riverside-doc-vine");
    await page.locator('[data-act="slide-design"][data-key="title"]').click();
    await upload();
    await sheetSubmit(); await sheetGone();
    await goTo("present-doc-riverside-doc-vine");
    await page.locator("#stage .k-title > img.slide-bg").waitFor();
  } finally {
    await page.evaluate((was) => {
      const { S, pres } = __app, c = S.church();
      Object.assign(c, { ownerId: was.owner, logo: was.logo, banner: was.banner });
      S.get("services", "riverside-svc-1").slideDesign = was.plan;
      S.get("signage", "sign-lobby").slides = was.slides;
      Object.assign(S.get("docs", "riverside-doc-vine"), { slideDesign: was.docDesign, updated: was.updated });
      pres.index = 0; pres.key = "";
      S.flush();
    }, original);
    await goTo("home");
  }
});
await step("digital signage", async () => {
  await goTo("signs"); await page.waitForSelector(".sign-card"); await shot("40-signs");
  await page.click(".sign-card >> nth=0"); await page.waitForSelector(".sign-preview .sg-stage");
  await page.click("[data-act=sign-add]"); await page.click('#scrim [data-act=sign-new-slide][data-type="text"]');
  await page.fill("#scrim input[name=title]", "Coffee is on us"); await page.fill("#scrim textarea[name=body]", "Grab a cup in the cafe before the service."); await sheetSubmit(); await sheetGone();
  await expectText("Coffee is on us"); await shot("41-sign-edit");
  await goTo("signs"); await page.click("[data-act=sign-new]"); await page.fill("#scrim input[name=name]", "Kids hallway");
  await page.check("#scrim input[name=orientation][value=portrait]", { force: true }); await page.uncheck("#scrim input[name=starter]", { force: true }); await sheetSubmit();
  await page.waitForSelector(".sign-preview .sg-stage.portrait");
  await page.click("[data-act=sign-add]"); await page.click('#scrim [data-act=sign-new-slide][data-type="verse"]'); await page.fill("#scrim input[name=ref]", "isaiah 40:31"); await sheetSubmit(); await sheetGone();
  await page.click("[data-act=sign-add]"); await page.click('#scrim [data-act=sign-new-slide][data-type="qr"]'); await page.fill("#scrim input[name=title]", "New here?"); await sheetSubmit(); await sheetGone();
  await expectText("Isaiah 40:31"); await shot("42-sign-portrait");
  await goTo("signage-sign-lobby"); await page.waitForSelector(".sign-player .sg-stage");
  if (!(await page.evaluate(() => document.body.classList.contains("presenting")))) throw new Error("player isn't full screen");
});
// Screens and kiosks open in other tabs, like separate devices would.
// A tab opened straight after the main tab saves can start from the copy before it (browsers pass changes between tabs
// a moment late; the merge then brings it in). Open a page that needs the new data again if it isn't there yet.
const openWhenThere = async (p, url, sel) => { for (let n = 0; n < 3; n++) { await p.goto(url); if (await p.waitForSelector(sel, { timeout: 4000 }).catch(() => null)) return; } throw new Error(`${sel} never appeared at ${url}`); };
const tab = async (w, h) => {
  const p = await ctx.newPage(); await p.setViewportSize({ width: w, height: h }); p.on("pageerror", (e) => errors.push(`device tab: ${e.message} ${(e.stack || "").split("\n")[1] || ""}`));
  // Keep a picture of the tab as it closes: if the step then fails, the runner saves it (the main page alone rarely shows why).
  const close = p.close.bind(p);
  p.close = async (...a) => { const img = await p.screenshot({ timeout: 3000 }).catch(() => null); if (img) tabShots.push(img); return close(...a); };
  return p;
};
const pairNew = async (type, fill = async () => {}) => {
  await goTo("devices"); await page.click("[data-act=device-new]"); await page.locator(`#scrim input[name=type][value=${type}]`).evaluate((el) => el.click());
  await fill(); await sheetSubmit(); await page.waitForSelector("#scrim .pair-code"); return (await page.textContent("#scrim .pair-code")).trim();
};
await step("signage player slides", async () => {
  const tv = await tab(1280, 720);
  await tv.goto(base + "?debug#signage-sign-lobby"); await tv.waitForSelector(".sign-player .sg-stage"); await tv.waitForTimeout(800);
  const n = await tv.evaluate(() => __app.signPlay.slides.length);
  if (n < 6) throw new Error(`lobby playlist has only ${n} slides`);
  for (let i = 0; i < n; i++) { await tv.evaluate((x) => { __app.signPlay.i = x; __app.render(); }, i); await tv.waitForTimeout(800); await tv.screenshot({ path: join(shots, `43-sign-${i}-${await tv.evaluate(() => __app.signPlay.slides[__app.signPlay.i].kind)}.png`) }); }
  await tv.close();
});
await step("pair a kiosk", async () => {
  const code = await pairNew("kiosk", () => page.fill("#scrim input[name=exitPin]", "2468")); await shot("44-pair-sheet");
  // With no server behind it, the code is for practice in this browser only, and the sheet says so instead of offering a QR code.
  if (!/practice code/.test(await page.textContent("#scrim")) || await page.$("#scrim .pair-qr")) throw new Error("the pairing sheet doesn't say the code is practice-only here");
  const k = await tab(1024, 768); await k.goto(base + "#pair");
  if (!/only practice codes made in this browser/.test(await k.textContent("form[data-form=pair]"))) throw new Error("the pairing screen doesn't say it only takes practice codes here");
  // A code that isn't known says what to check, including where the code was made.
  await k.fill("input[name=code]", "ZZZZZZ"); await k.click("form[data-form=pair] button.btn"); await k.waitForSelector("form[data-form=pair] .pair-help");
  if (!/demo, in training or in a preview/.test(await k.textContent(".pair-help"))) throw new Error("a failed code doesn't explain practice codes");
  await k.screenshot({ path: join(shots, "44b-pair-failed.png") });
  await k.fill("input[name=code]", code.toLowerCase()); await k.click("form[data-form=pair] button.btn");
  await k.waitForSelector(".keypad"); await k.screenshot({ path: join(shots, "45-kiosk-device.png") });
  await page.waitForSelector("#scrim", { state: "detached" }); // the admin's pairing sheet closes by itself
  await k.evaluate(() => { location.hash = "home"; }); await k.waitForTimeout(150);
  if ((await k.evaluate(() => location.hash)) !== "#kiosk") throw new Error("kiosk device left its screen");
  await k.click("[data-act=device-exit]"); await k.fill("#scrim input[name=pin]", "1111"); await k.click("#scrim form button.btn.danger"); await k.waitForSelector("#scrim .form-error, #scrim [role=alert]");
  await k.fill("#scrim input[name=pin]", "2468"); await k.click("#scrim form button.btn.danger"); await k.waitForSelector(".home-top");
  await k.close();
  await goTo("devices"); await expectText("Check-in kiosk"); await expectText("Online");
});
await step("screens follow the booth", async () => {
  const code = await pairNew("display"); await page.click("#scrim [data-act=close-sheet]");
  const scr = await tab(1280, 720); await scr.goto(base + `#pair-${code}`); await scr.click("form[data-form=pair] button");
  await scr.waitForSelector(".display .slide.k-logo");
  const code2 = await pairNew("stage"); await page.click("#scrim [data-act=close-sheet]");
  const mon = await tab(1280, 720); await mon.goto(base + `#pair-${code2}`); await mon.click("form[data-form=pair] button"); await mon.waitForSelector(".display, .sign-player");
  await goTo("present-service-riverside-svc-1"); await page.waitForSelector("#stage .slide");
  await page.click('[data-act=pres-jump][data-i="1"]');   // past the "before the service" logo slide, whatever slide it last stopped on
  await scr.waitForSelector(".display .slide:not(.k-logo)"); await mon.waitForSelector(".stage-mon.full");
  await page.click('[data-act=pres-jump][data-i="3"]'); await page.waitForTimeout(250);
  await scr.screenshot({ path: join(shots, "46-display-follows.png") }); await mon.screenshot({ path: join(shots, "47-stage-follows.png") });
  await goTo("home"); await scr.waitForSelector(".display .slide.k-logo"); await mon.waitForSelector(".display .slide.k-logo");
  await scr.close(); await mon.close();
});
await step("phone remote", async () => {
  if (!(await page.evaluate(() => __app.S.can("present")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await goTo("present-service-riverside-svc-1"); await page.waitForSelector("#stage .slide"); await page.click('[data-act=pres-jump][data-i="1"]');
  const count = () => page.textContent(".present-count");
  const r = await tab(390, 844); await r.goto(base + "#remote"); await r.waitForSelector(".remote-now .slide");
  await r.click("[data-act=remote-cmd][data-do=next]"); await page.waitForFunction(() => document.querySelector(".present-count")?.textContent.startsWith("3 /"));
  await r.waitForFunction(() => document.querySelector(".remote-title")?.textContent.includes("3 /"));
  await r.click("[data-act=remote-cmd][data-do=prev]"); await page.waitForFunction(() => document.querySelector(".present-count")?.textContent.startsWith("2 /"));
  await r.click("[data-act=remote-cmd][data-do=black]"); await page.waitForSelector("[data-act=pres-black][aria-pressed=true]"); await r.waitForSelector("[data-do=black][aria-pressed=true]");
  await r.click("[data-act=remote-cmd][data-do=clear]"); await page.waitForSelector("[data-act=pres-black]:not([aria-pressed=true])");
  await r.fill("#remote-msg-in", "Repeat the chorus"); await r.click("form[data-form=remote-msg] button"); await page.waitForSelector("text=Clear \"Repeat the chorus\"");
  await r.click("[data-act=remote-cmd][data-do=message]"); await page.waitForSelector("text=Clear \"Repeat the chorus\"", { state: "detached" });
  await r.click(".remote-list summary"); await r.click('.remote-list [data-do=go][data-i="4"]'); await page.waitForFunction(() => document.querySelector(".present-count")?.textContent.startsWith("5 /"));
  await r.screenshot({ path: join(shots, "47b-remote.png"), fullPage: true });
  if (!(await count()).startsWith("5 /")) throw new Error("remote jump");
  // A Stream Deck button names only a section; a command for another campus is ignored.
  await r.evaluate(() => { const ch = new BroadcastChannel("our-faithful-control"); ch.postMessage({ do: "next", church: "riverside", loc: "nowhere" }); ch.postMessage({ do: "section", label: "verse 2", church: "riverside" }); ch.close(); });
  await page.waitForSelector(".sec-chip.on >> text=Verse 2");
  if ((await page.textContent(".present-count")).startsWith("6 /")) throw new Error("a command for another campus moved the slides");
  await page.click("[data-act=pres-remote]"); await page.waitForSelector("#scrim .qr-art svg"); await page.click("#scrim [data-act=close-sheet]");
  await goTo("home"); await r.waitForSelector("text=Waiting for the booth");
  await r.close();
});
await step("screens on the booth computer", async () => {
  if (!(await page.evaluate(() => __app.S.can("present")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  const t = await tab(1280, 800);
  await t.addInitScript(() => {
    const mk = (label, left, w, h, extra = {}) => ({ label, left, top: 0, width: w, height: h, availLeft: left, availTop: 0, availWidth: w, availHeight: h, isPrimary: !left, ...extra });
    const screens = [mk("Built-in", 0, 1440, 900), mk("Projector", 1440, 1920, 1080), mk("Stage TV", 3360, 1920, 1080)];
    window.getScreenDetails = async () => ({ screens, currentScreen: screens[0] });
    const q = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (d) => d?.name === "window-management" ? Promise.resolve({ state: "granted" }) : q(d);
  });
  await t.goto(base + "#booth-screens"); await t.waitForSelector(".scr-form select");
  if ((await t.$$(".scr-form select[data-key]")).length !== 3) throw new Error("three displays expected");
  const jobs = await t.$$eval(".scr-form select[data-key]", (ss) => ss.map((x) => x.value));
  if (jobs.join() !== "operator,display,stage") throw new Error("default jobs: " + jobs);
  if (!(await t.$("select[data-look]:not([hidden])"))) throw new Error("an audience display should offer a look");
  // The stage TV becomes a second audience screen with a green lower third, for a chroma key.
  await t.selectOption("#scr-2", "display"); await t.selectOption("select[name=look-2]", "green");
  // Another tab saving redraws this one; choices not saved yet have to survive it.
  await page.evaluate(() => { __app.S.save(); __app.S.flush?.(); }); await t.waitForTimeout(400);
  if ((await t.inputValue("#scr-2")) !== "display" || (await t.inputValue("select[name=look-2]")) !== "green") throw new Error("a redraw undid the screen choices");
  await t.screenshot({ path: join(shots, "49d-booth-screens.png"), fullPage: true });
  const pops = []; t.context().on("page", (p) => pops.push(p));
  await t.click("[data-act=scr-open]"); await t.waitForFunction(() => document.body.innerText.includes("Close 2 screens"));
  await new Promise((r) => setTimeout(r, 1200));
  const names = (await Promise.all(pops.map((p) => p.evaluate(() => location.hash + " " + window.name)))).sort();
  if (!names[0].startsWith("#display-follow ofc-screen-display-0~~") || !names[1].startsWith("#display-follow ofc-screen-display-1~green~")) throw new Error("windows: " + names);
  await pops[0].waitForSelector(".fs-ask");   // headless Chrome won't go full screen without a click, so it asks
  // With a lyric slide live, the full screen shows the slide and the keyed one only the words.
  const full = pops.find((p) => p.url().endsWith("#display-follow") && !p.isClosed()) && (await Promise.all(pops.map(async (p) => [p, await p.evaluate(() => window.name)]))).find(([, n]) => n.includes("~~"))[0];
  const keyed = (await Promise.all(pops.map(async (p) => [p, await p.evaluate(() => window.name)]))).find(([, n]) => n.includes("~green~"))[0];
  const op = await tab(1280, 800); await op.goto(base + "#present-service-riverside-svc-1"); await op.waitForSelector(".slide-list");
  const verse = await op.$$eval(".slide-list .slide-pick", (bs) => bs.find((b) => /Verse 1:/.test(b.textContent))?.dataset.i);
  await op.click(`.slide-list .slide-pick[data-i="${verse}"]`);
  await full.waitForSelector(".display .slide.k-lyrics"); await keyed.waitForSelector(".look-key.look-green .ov-lt");
  if (await keyed.$(".display .slide")) throw new Error("the keyed screen should show only the words");
  await keyed.screenshot({ path: join(shots, "49e-look-green.png") });
  await op.click("[data-act=pres-logo]"); await keyed.waitForSelector(".look-key .ov-lt", { state: "detached" });   // a logo isn't words: the key goes clear
  await op.close();
  await t.click("[data-act=scr-close]"); for (const p of pops) await p.waitForEvent("close", { timeout: 3000 }).catch(() => {});
  if (pops.some((p) => !p.isClosed())) throw new Error("Close should close the screens");
  await t.selectOption("#scr-2", ""); await t.click("form[data-form=scr-save] button");
  await t.reload(); await t.waitForSelector(".scr-form select");
  if ((await t.$eval("#scr-2", (x) => x.value)) !== "") throw new Error("jobs should be remembered");
  await t.close();
});
await step("booth mode operator view", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.church")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await goTo("admin-features"); await page.check("input[name=lab_booth]"); await page.click("form[data-form=admin-features] button.block");
  await page.waitForFunction(() => __app.S.church().labs?.booth === true);
  const b = await tab(1400, 900), d = await tab(960, 540);
  const live = (n, what) => b.waitForFunction((n) => new RegExp(`(^|\\D)${n} /`).test(document.querySelector(".booth-pane.program header")?.textContent || ""), n, { timeout: 8000 })
    .catch(async () => { throw new Error(`${what}: Program shows "${await b.textContent(".booth-pane.program header").catch(() => "nothing")}"`); });
  try {
    await b.goto(base + "#present-service-riverside-svc-1"); await b.waitForSelector(".booth-op");
    if (!(await b.$("[data-mode=booth][aria-current=page]"))) throw new Error("Booth view should open by default");
    const preview = await b.textContent(".booth-pane.preview header");
    if (!preview.includes("Slide 2, next")) throw new Error("preview should show the next slide: " + preview);
    await b.click("[data-act=booth-take]"); await live(2, "Take with nothing cued");
    await b.click('[data-act=booth-cue][data-i="5"]'); await b.waitForSelector('.slide-pick.cued[data-i="5"]');
    if (!/(^|\D)2 \//.test(await b.textContent(".booth-pane.program header"))) throw new Error("cueing must not change what's live");
    await d.goto(base + "#display-follow"); await d.waitForSelector(".display .stage");
    await b.selectOption("[data-change=booth-fade]", "700");
    await b.focus(".booth-list"); await b.keyboard.press("Enter"); await live(6, "Enter takes the cued slide");
    await d.waitForSelector(".xfade-old", { state: "attached", timeout: 3000 }).catch(() => { throw new Error("the audience screen should fade"); });
    await b.$eval(".booth-list", (l) => { l.style.maxHeight = "200px"; l.scrollTop = 0; });   // a long list that scrolls
    await b.dblclick('[data-act=booth-cue][data-i="1"]'); await live(2, "double-click takes a slide");
    await b.screenshot({ path: join(shots, "47c-booth-operator.png") });
    await b.click("[data-act=pres-mode][data-mode=slideshow]"); await b.waitForSelector("#stage"); if (await b.$(".booth-op")) throw new Error("slideshow view");
  } finally {
    await d.close(); await b.close();
    await page.evaluate(() => { const c = __app.S.church(); c.labs = { ...c.labs, booth: false }; __app.S.save(); });
  }
});
await step("obs in the booth view", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.church")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await page.evaluate(() => { const c = __app.S.church(); c.labs = { ...c.labs, booth: true }; __app.S.save(); });
  const obs = await fakeObs({ password: "hymn" }), wrong = await fakeObs({ password: "other" });
  const b = await tab(1400, 900), r = await tab(400, 300);
  const until = async (fn, what) => { for (let i = 0; i < 60; i++) { if (fn()) return; await new Promise((ok) => setTimeout(ok, 100)); } throw new Error(what); };
  try {
    await b.goto(base + "?debug#present-service-riverside-svc-1"); await b.waitForSelector(".booth-op");
    await b.click("[data-act=obs-setup]"); await b.fill("#scrim input[name=port]", String(wrong.port)); await b.fill("#scrim input[name=password]", "hymn");
    await b.click("#scrim form[data-form=obs-setup] button.btn:not([type=button])"); await b.waitForSelector("#scrim .obs-sheet-state.error >> text=refused the password");
    await b.fill("#scrim input[name=port]", String(obs.port)); await b.fill("#scrim input[name=password]", "hymn"); await b.check("#scrim input[name=remember]"); await b.check("#scrim input[name=auto]");
    await b.click("#scrim form[data-form=obs-setup] button.btn:not([type=button])"); await b.waitForSelector("#scrim .obs-sheet-state.on"); await b.click("#scrim [data-act=obs-done]");
    await b.waitForSelector(".obs-strip .obs-state.on");
    const chips = await b.$$eval(".obs-scenes .chip", (cs) => cs.map((c) => c.textContent + (c.classList.contains("on") ? "*" : "")));
    if (chips.join() !== "Pre-service*,Worship,Sermon") throw new Error("scenes: " + chips);
    await b.click(".obs-scenes [data-name=Sermon]"); await b.waitForSelector(".obs-scenes .chip.on[data-name=Sermon]"); if (obs.state.scene !== "Sermon") throw new Error("scene not switched");
    await b.click("[data-act=obs-stream]"); await b.waitForSelector("[data-act=obs-stream][aria-pressed=true]"); if (!obs.state.streaming) throw new Error("stream not started");
    await b.click("[data-act=obs-stream]"); await b.click("#scrim [data-act=obs-stream-stop]"); await b.waitForSelector("[data-act=obs-stream]:not([aria-pressed=true])"); if (obs.state.streaming) throw new Error("stream not stopped");
    await b.click("[data-act=obs-record]"); await until(() => obs.state.recording, "record not started");
    // A booth command (a phone remote or a Stream Deck button) switches the scene; an unknown scene does nothing.
    await r.goto(base + "#home");
    await r.evaluate(() => { const ch = new BroadcastChannel("our-faithful-control"); ch.postMessage({ do: "scene", name: "worship", church: "riverside" }); ch.postMessage({ do: "scene", name: "nope", church: "riverside" }); ch.postMessage({ do: "stream", church: "riverside" }); ch.close(); });
    await until(() => obs.state.scene === "Worship", "a booth command should switch the scene"); if (obs.state.streaming) throw new Error("stream needs on or off");
    await b.screenshot({ path: join(shots, "47d-booth-obs.png") });
    // OBS restarts: the booth reconnects by itself, with the saved password.
    obs.drop(); await b.waitForSelector(".obs-strip .obs-state.connecting"); await b.waitForSelector(".obs-strip .obs-state.on", { timeout: 9000 });
    // Next time the Booth view opens, it connects by itself.
    await b.reload(); await b.waitForSelector(".obs-strip .obs-state.on", { timeout: 9000 });
  } finally {
    await b.evaluate(() => localStorage.removeItem("ofc-obs")).catch(() => {}); await b.close(); await r.close(); await obs.close(); await wrong.close();
    await page.evaluate(() => { const c = __app.S.church(); c.labs = { ...c.labs, booth: false }; __app.S.save(); });
  }
});
await step("cues on service parts", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.church")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await page.evaluate(() => { const c = __app.S.church(); c.labs = { ...c.labs, booth: true }; __app.S.save(); });
  const obs = await fakeObs();
  const b = await tab(1400, 900);
  const toastHas = (t) => b.waitForFunction((t) => [...document.querySelectorAll(".toast, #toast, [role=status]")].some((x) => x.textContent.includes(t)), t, { timeout: 5000 });
  try {
    await b.goto(base + "?debug#home");
    await b.evaluate((port) => { localStorage.setItem("ofc-obs", JSON.stringify({ host: "127.0.0.1", port: String(port), auto: true })); localStorage.removeItem("ofc-booth-cues"); }, obs.port);
    await b.goto(base + "?debug#present-service-riverside-svc-1"); await b.waitForSelector(".obs-strip .obs-state.on", { timeout: 9000 });
    if (!(await b.$(".cue-mode .chip.on.rehearse"))) throw new Error("cues should start in Rehearse");
    // Slide 3 starts "Call to worship": give that part two cues.
    // The slide just before "Call to worship" starts (earlier steps may have added slides to this plan).
    const before = await b.$eval(".booth-list", (l) => { const h = [...l.querySelectorAll(".slide-sec")].find((p) => p.textContent.includes("Call to worship")); let n = h?.nextElementSibling; while (n && !n.matches(".slide-pick")) n = n.nextElementSibling; return n ? +n.dataset.i - 1 : -1; });
    if (before < 0) throw new Error("no Call to worship part");
    const cueBefore = `[data-act=booth-cue][data-i="${before}"]`;
    await b.click(".booth-list .slide-sec:has-text('Call to worship') [data-act=cue-edit]");
    await b.selectOption("#scrim select[name=name]", "Sermon"); await b.click("#scrim form[data-form=cue-add] button.btn:not([type=button])");
    await b.selectOption("#scrim select[name=t]", "message"); await b.fill("#scrim input[name=text]", "Psalm next"); await b.click("#scrim form[data-form=cue-add] button.btn:not([type=button])");
    await b.waitForSelector("#scrim .rows >> text=Stage message \"Psalm next\""); await b.click("#scrim [data-act=close-sheet]");
    await b.waitForSelector(".booth-list .slide-sec:has-text('Call to worship') .cue-badge.has");
    // Rehearse: going into the part only says what would happen.
    await b.click(cueBefore); await b.click("[data-act=booth-take]");
    await b.waitForSelector(".cue-ahead.rehearse");   // Preview is now the first Call to worship slide
    await b.click("[data-act=booth-take]"); await toastHas("Rehearsal. Call to worship");
    if (obs.state.scene !== "Pre-service") throw new Error("rehearsal must not switch OBS");
    // Armed: the same move switches the scene and sends the stage message.
    await b.click("[data-act=cue-mode][data-mode=armed]");
    await b.click(cueBefore);
    await b.click("[data-act=booth-take]");
    await b.waitForSelector(".cue-ahead.armed"); await b.click("[data-act=booth-take]");
    await b.waitForSelector(".obs-scenes .chip.on[data-name=Sermon]"); await b.waitForSelector("text=Clear \"Psalm next\"");
    await b.screenshot({ path: join(shots, "47e-booth-cues.png") });
    // Opening a presentation doesn't fire the cues of the slide it opens on; Off runs nothing.
    await b.click("[data-act=cue-mode][data-mode=off]"); await b.click(cueBefore); await b.click("[data-act=booth-take]");
    await b.click(".obs-scenes [data-name=Worship]"); await b.waitForSelector(".obs-scenes .chip.on[data-name=Worship]");
    await b.click("[data-act=booth-take]"); await b.waitForTimeout(500); if (obs.state.scene !== "Worship") throw new Error("Off must not run cues");
  } finally {
    await page.evaluate(() => { const p = __app.S.get("services", "riverside-svc-1"); p.segments.forEach((s) => delete s.cues); const c = __app.S.church(); c.labs = { ...c.labs, booth: false }; __app.S.save(); });
    await b.evaluate(() => { localStorage.removeItem("ofc-obs"); localStorage.removeItem("ofc-booth-cues"); }).catch(() => {});
    await b.close(); await obs.close();
  }
});
await step("set list mode", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.church")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await page.evaluate(() => { const c = __app.S.church(); c.labs = { ...c.labs, booth: true }; __app.S.save(); localStorage.removeItem("ofc-setlist"); });
  await goTo("service-riverside-svc-1"); await page.waitForSelector("a[href='#setlist-riverside-svc-1']");
  const m = await tab(390, 844), b = await tab(1400, 900);
  try {
    await m.goto(base + "#setlist-riverside-svc-1"); await m.waitForSelector(".sl-song");
    await m.waitForSelector("text=Waiting for the booth");
    await m.waitForSelector(".sl-song.open .cp-chord");                       // Chords is the starting part); }
    await m.click("[data-act=sl-part][data-part=vocals]"); await m.waitForSelector(".sl-song.open .sl-words >> text=Blessed assurance");
    await m.click("[data-act=sl-part][data-part=rhythm]"); await m.waitForSelector(".sl-song.open .sl-beat");
    await m.click("[data-act=sl-part][data-part=chords]");
    // The booth puts the first song's first verse up: the musician's page follows.
    await b.goto(base + "?debug#present-service-riverside-svc-1"); await b.waitForSelector(".booth-op");
    const verse = await b.$$eval(".booth-list .slide-pick", (bs) => bs.find((x) => /Verse 1:/.test(x.textContent))?.dataset.i);
    await b.dblclick(`.booth-list .slide-pick[data-i="${verse}"]`);
    await m.waitForSelector(".sl-state.live >> text=Following the room");
    await m.waitForSelector(".sl-song.live.open .sl-sec.on h3 >> text=Verse 1", { timeout: 8000 }).catch(async () => {
      throw new Error("following: " + await m.evaluate(() => [document.querySelector(".sl-state")?.textContent, document.querySelector(".sl-song.live .sl-t")?.textContent, document.querySelector(".sl-song.open .sl-t")?.textContent, [...document.querySelectorAll(".sl-sec.on h3")].map((h) => h.textContent).join("/")].join(" | ")) + " | booth: " + await b.evaluate((v) => JSON.stringify({ hash: location.hash, verse: v, i: __app.pres.index, live: !!__app.pres.live, mode: __app.pres.mode, cue: __app.pres.cue, prog: document.querySelector(".booth-pane.program header")?.textContent, pick: document.querySelector(`.slide-pick[data-i="${v}"]`)?.textContent }), verse));
    });
    // A pedal moves only the musician's copy.
    const program = await b.textContent(".booth-pane.program header");
    await m.keyboard.press("ArrowRight"); await m.waitForSelector("text=On your own");
    if (await m.$(".sl-song.open .sl-sec.on h3 >> text=Verse 1")) throw new Error("the pedal should move to the next section");
    if ((await b.textContent(".booth-pane.program header")) !== program) throw new Error("a pedal must not move the slides");
    await m.click("[data-act=sl-live]"); await m.waitForSelector(".sl-song.open .sl-sec.on h3 >> text=Verse 1");
    // The leader asks for the chorus: it comes up in the booth's Preview, not live.
    const ask = await m.$$eval(".sl-song.live [data-act=sl-send]", (bs) => bs.map((x) => x.dataset.label).find((l) => !/^(intro|verse 1)$/i.test(l)));   // the chorus (some steps rename it)
    await m.click(`.sl-song.live [data-act=sl-send][data-label="${ask}"]`);
    await b.waitForSelector(".booth-pane.preview header >> text=cued");
    if ((await b.textContent(".booth-pane.program header")) !== program) throw new Error("a leader's section should wait in Preview");
    // A quick cue reaches the band.
    await m.click("[data-act=sl-cue][data-text=Repeat]"); await m.waitForSelector(".sl-msg >> text=Repeat");
    await m.screenshot({ path: join(shots, "47f-setlist.png"), fullPage: true });
    await m.click("[data-act=sl-cue][data-text='']"); await m.waitForSelector(".sl-msg", { state: "detached" });
  } finally {
    await m.close(); await b.close();
    await page.evaluate(() => { const c = __app.S.church(); c.labs = { ...c.labs, booth: false }; __app.S.save(); localStorage.removeItem("ofc-setlist"); });
  }
});
await step("workstations with name and pin", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.church") && __app.S.can("manage.people")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  // The admin sets their own PIN; an easy one is refused.
  await goTo("me"); await page.click("a[href='#computers']"); await page.waitForSelector("form[data-form=my-pin]");
  await page.fill("form[data-form=my-pin] [name=pin]", "123456"); await page.fill("form[data-form=my-pin] [name=again]", "123456"); await page.click("form[data-form=my-pin] button.btn:not([type=button])");
  await page.waitForSelector("form[data-form=my-pin] .err >> text=too easy");
  await page.fill("form[data-form=my-pin] [name=pin]", "482915"); await page.fill("form[data-form=my-pin] [name=again]", "482915"); await page.click("form[data-form=my-pin] button.btn:not([type=button])");
  await page.waitForSelector("text=Your PIN is set");
  // A second person has a PIN too.
  const ben = await page.evaluate(() => { const S = __app.S, m = S.members().find((x) => x.userId !== S.me().id && S.user(x.userId)?.name); ((S.state.wsPins ||= {})[S.state.current] ||= {})[m.userId] = { pin: "730594", enabled: true, at: new Date().toISOString() }; S.save(); return { id: m.userId, name: S.userName(m.userId) }; });
  // The church locks after 30 minutes; the member role after 15.
  await goTo("admin-signin"); await page.selectOption("form[data-form=admin-locks] [name=master]", "30");
  const roleId = await page.evaluate((id) => __app.S.membership(undefined, id).roleId, ben.id);
  await page.selectOption(`form[data-form=admin-locks] [name=role-min-${roleId}]`, "15"); await page.click("form[data-form=admin-locks] button.btn");
  await page.waitForFunction((r) => __app.S.church().timeouts?.master === 30 && __app.S.church().timeouts?.roles?.[r]?.minutes === 15, roleId);
  const code = await pairNew("workstation"); await page.click("#scrim [data-act=close-sheet]");
  const w = await tab(1280, 800);
  try {
    await w.goto(base + `?debug#pair-${code}`); await w.click("form[data-form=pair] button"); await w.waitForSelector(".ws-lock");
    const names = await w.$$eval(".ws-form select[name=who] option", (os) => os.map((o) => o.textContent));
    if (!names.some((n) => n.startsWith(ben.name)) || names.length < 3) throw new Error("lock screen names: " + names);
    await w.selectOption(".ws-form select[name=who]", ben.id); await w.fill(".ws-form [name=pin]", "000000"); await w.click(".ws-form button");
    await w.waitForSelector(".ws-form .err >> text=didn't match");
    await w.selectOption(".ws-form select[name=who]", ben.id); await w.fill(".ws-form [name=pin]", "730594"); await w.click(".ws-form button");
    await w.waitForSelector(`#ws-bar >> text=${ben.name}`); await w.waitForSelector("#ws-bar >> text=locks after 15 minutes idle");
    if ((await w.evaluate(() => __app.S.me().id)) !== ben.id) throw new Error("the workstation should act as the person");
    await w.evaluate(() => { location.hash = "#me"; });
    await w.waitForSelector("a[href='#computers']");   // not held to the lock screen
    await w.screenshot({ path: join(shots, "49f-workstation-signed-in.png") });
    await w.click("#ws-bar [data-act=ws-lock]"); await w.waitForSelector(".ws-lock"); if (await w.$("#ws-bar")) throw new Error("the bar should go with the lock");
    // Sign in again, then go quiet: a warning a minute before, Stay signed in, and then the lock.
    await w.selectOption(".ws-form select[name=who]", ben.id); await w.fill(".ws-form [name=pin]", "730594"); await w.click(".ws-form button"); await w.waitForSelector("#ws-bar");
    await w.evaluate(() => { const r = JSON.parse(localStorage.getItem("ofc-ws")); r.active = Date.now() - 14.5 * 60e3; localStorage.setItem("ofc-ws", JSON.stringify(r)); __app.Workstation.person().active = r.active; });
    await w.waitForSelector("#ws-warn >> text=Still there?"); await w.click("#ws-warn [data-act=ws-stay]"); await w.waitForSelector("#ws-warn", { state: "detached" });
    await w.evaluate(() => { const r = JSON.parse(localStorage.getItem("ofc-ws")); r.active = Date.now() - 16 * 60e3; localStorage.setItem("ofc-ws", JSON.stringify(r)); });
    await w.waitForSelector(".ws-lock .err >> text=without activity", { timeout: 5000 });
    await w.screenshot({ path: join(shots, "49g-workstation-lock.png") });
  } finally {
    await w.close();
  }
  await goTo("admin-signin"); await page.waitForSelector(`.rows >> text=${ben.name}`); await page.waitForSelector("text=Recent sign-ins"); await shot("49h-admin-signin");
  const signins = await page.$$eval("h2:has-text('Recent sign-ins') + .rows .row", (rs) => rs.length); if (signins < 2) throw new Error("both sign-ins should be logged, saw " + signins);
  await page.evaluate(() => { const S = __app.S; S.state.devices = S.state.devices.filter((d) => d.type !== "workstation"); delete S.state.wsPins; delete S.state.wsSignins; delete S.church().timeouts; localStorage.removeItem("ofc-ws"); S.save(); });
});
await step("desktop layout", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.church")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  const d = await tab(1440, 900);
  try {
    await d.goto(base + "?debug#home"); await d.waitForSelector(".side");
    if (await d.isVisible(".tabs")) throw new Error("the bottom tabs should give way to the sidebar");
    const labels = await d.$$eval(".side .side-link span", (s) => s.map((x) => x.textContent));
    for (const want of ["Home", "Dashboard", "Reports", "Finance", "Admin", "Screens and devices", "Sermon builder"]) if (!labels.includes(want)) throw new Error(`sidebar is missing ${want}: ${labels}`);
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 2500 }).catch(() => null)) { await d.click("#scrim [data-act=close-sheet]"); await d.waitForSelector("#scrim", { state: "detached" }).catch(() => {}); }
    await d.screenshot({ path: join(shots, "50a-desktop-home.png") });
    await d.click(".side a[href='#dashboard']"); await d.waitForSelector(".side a[href='#dashboard'][aria-current=page]");
    if (!(await d.evaluate(() => document.body.classList.contains("page-wide")))) throw new Error("the dashboard should use the full width");
    await d.screenshot({ path: join(shots, "50b-desktop-dashboard.png") });
    await d.click("[data-act=side-fold]"); await d.waitForFunction(() => document.body.classList.contains("side-folded"));
    await d.click("[data-act=side-fold]"); await d.waitForFunction(() => !document.body.classList.contains("side-folded"));
    // A narrow window goes back to the phone layout.
    await d.setViewportSize({ width: 800, height: 900 }); await d.waitForSelector(".side", { state: "detached" }); await d.waitForSelector(".tabs");
    // Someone with the most basic role sees the main tabs and no office workspaces. (In this tab only, not saved:
    // the test person is the church's primary account holder, whose role can't be switched.)
    await d.setViewportSize({ width: 1440, height: 900 }); await d.waitForSelector(".side");
    const memberLabels = await d.evaluate(async () => {
      const S = __app.S, c = S.church(), m = S.membership(), was = { owner: c.ownerId, role: m.roleId };
      c.ownerId = "someone-else"; m.roleId = [...c.roles].sort((a, b) => Object.values(a.perms).filter(Boolean).length - Object.values(b.perms).filter(Boolean).length)[0].id; __app.render();
      await new Promise((ok) => setTimeout(ok, 300));
      const labels = [...document.querySelectorAll(".side .side-link span")].map((x) => x.textContent);
      c.ownerId = was.owner; m.roleId = was.role; __app.render();
      return labels;
    });
    if (memberLabels.some((l) => ["Dashboard", "Finance", "Admin", "Screens and devices"].includes(l)) || !memberLabels.includes("Home")) throw new Error("a basic role shouldn't see office workspaces: " + memberLabels);
  } finally {
    await d.close();
  }
});
await step("security desk and floating toolbar", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.church")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await page.evaluate(() => { const { S } = __app; window.__secSnap = structuredClone(S.state); if (!S.list("securityAccessAssignments").some((a) => a.userId === S.me().id)) S.add("securityAccessAssignments", { userId: S.me().id, role: "head" }); S.church().activeAlert = null; S.save(); });
  const sd = await tab(1440, 900);
  await sd.addInitScript(() => { try { delete window.documentPictureInPicture; } catch {} });   // the small-window fallback: same code, testable here
  const pops = []; sd.context().on("page", (p) => pops.push(p));
  try {
    await sd.goto(base + "?debug#security"); await sd.waitForSelector(".sec-desk");
    await sd.waitForSelector(".sec-desk-status >> text=Normal operations"); await sd.waitForSelector(".sec-desk-main .sec-chat-feed");
    await sd.screenshot({ path: join(shots, "50e-security-desk.png") });
    await sd.click("[data-act=sec-toolbar]"); await sd.waitForTimeout(800);
    const tb = pops.find((p) => !p.isClosed()); if (!tb) throw new Error("the toolbar window didn't open");
    await tb.waitForSelector("#sec-tb .sec-tb-level >> text=Normal");
    // Report from the toolbar: the incident reaches the desk.
    const before = await sd.evaluate(() => __app.S.list("securityIncidents").length);
    await tb.click("[data-tb=mode][data-mode=report]"); await tb.waitForSelector("[data-tb-form=report]");
    await tb.selectOption("[data-tb-form=report] select[name=category]", "suspicious"); await tb.fill("[data-tb-form=report] [name=room]", "Camera 4, north lot"); await tb.fill("[data-tb-form=report] [name=details]", "Person trying car doors");
    await tb.click("[data-tb-form=report] button");
    await sd.waitForFunction((n) => __app.S.list("securityIncidents").length > n, before);
    await sd.waitForSelector(".sec-desk >> text=Camera 4, north lot");
    // The channel from the toolbar.
    await tb.click(".sec-tb-msg"); await tb.waitForSelector("[data-tb-form=radio]");
    await tb.fill("[data-tb-form=radio] [name=text]", "Unit 2 heading to the north lot"); await tb.click("[data-tb-form=radio] button");
    await sd.waitForSelector(".sec-chat-feed >> text=Unit 2 heading to the north lot");
    // Declare Level 1 from the toolbar, then the all clear.
    await tb.click("[data-tb=mode][data-mode=levels]"); await tb.click("[data-tb=level][data-level='1']"); await tb.click("[data-tb=activate]");
    await tb.waitForSelector(".sec-tb-level.live >> text=L1"); await sd.waitForSelector(".sec-desk-status.live >> text=Level 1");
    await tb.screenshot({ path: join(shots, "50f-security-toolbar.png") });
    await tb.click("[data-tb=mode][data-mode=clear]"); await tb.click("[data-tb=allclear]");
    await tb.waitForSelector(".sec-tb-level:not(.live) >> text=Normal");
  } finally {
    for (const p of pops) await p.close().catch(() => {});
    await sd.close();
    await page.evaluate(() => { const { S } = __app; if (window.__secSnap) { S.state = window.__secSnap; delete window.__secSnap; S.save(); } });
  }
});
await step("security cameras: any brand by its address, on the wall, the desk and a wall window", async () => {
  await page.evaluate(() => { const { S } = __app; window.__camSnap = structuredClone(S.state); if (!S.list("securityAccessAssignments").some((a) => a.userId === S.me().id)) S.add("securityAccessAssignments", { userId: S.me().id, role: "head" });
    S.state.securityCameras = (S.state.securityCameras || []).filter((x) => x.churchId !== S.state.current); S.save(); S.flush?.(); });
  const t = await tab(1440, 900);
  try {
    await t.goto(base + "?debug#security-cameras"); await t.waitForSelector(".cam-wall-sec .empty-state");
    // The guide: go2rtc, the makers' pages, and who to ask.
    await t.click(".cam-wall-sec [data-act=cam-help] >> nth=0"); await t.waitForSelector('#scrim a[href="https://github.com/AlexxIT/go2rtc/releases"]');
    await t.waitForSelector('#scrim a[href^="mailto:support@mail.ourfaithfulchurch.com"]'); await t.waitForSelector('#scrim a[href*="support.reolink.com"]');
    if (!(await t.evaluate(() => document.querySelector("#scrim").textContent.includes("Check its maker's website")))) throw new Error("the guide should say what to do for other brands");
    await t.screenshot({ path: join(shots, "cameras-guide.png") }); await t.keyboard.press("Escape"); await t.waitForFunction(() => !document.querySelector("#scrim"));
    // Addresses a browser can't show are explained before saving.
    await t.click(".cam-wall-sec [data-act=cam-edit]"); await t.fill("#scrim [name=name]", "Lobby");
    await t.fill("#scrim [name=url]", "rtsp://admin:pw@192.168.1.20:554/stream1");
    await t.waitForFunction(() => /go2rtc/.test(document.querySelector("#scrim .cam-hint").textContent));
    await t.click("#scrim [data-form=cam-save] button.btn:not([type=button])");
    if (await t.evaluate(() => __app.S.list("securityCameras").length)) throw new Error("an rtsp:// address shouldn't be saved");
    // A snapshot address: shows as a picture, tested in the form before it's saved.
    const snap = `${base}demo/chapel.jpg`;
    await t.fill("#scrim [name=url]", snap); await t.waitForFunction(() => /picture that refreshes/.test(document.querySelector("#scrim .cam-hint").textContent));
    await t.waitForFunction(() => document.querySelector("#scrim .cam-test img")?.naturalWidth > 0);
    await t.fill("#scrim [name=area]", "North doors"); await t.click("#scrim [data-form=cam-save] button.btn:not([type=button])");
    await t.waitForFunction(() => document.querySelector(".cam-grid .cam-tile img")?.naturalWidth > 0);
    // More: MJPEG that can't be reached, a go2rtc stream, and an HLS one.
    const add = async (name, url) => { await t.click(".cam-bar [data-act=cam-edit]"); await t.fill("#scrim [name=name]", name); await t.fill("#scrim [name=url]", url); await t.click("#scrim [data-form=cam-save] button.btn:not([type=button])"); await t.waitForFunction(() => !document.querySelector("#scrim")); };
    await add("Parking lot", `${base}nothing-here/video.mjpg`);
    await add("Kids hallway", `${base}demo/stream.html?src=kids`);
    await add("Sanctuary", `${base}demo/live/index.m3u8`);
    const kinds = await t.evaluate(() => [...document.querySelectorAll(".cam-grid .cam-media")].map((m) => m.dataset.kind).join());
    if (kinds !== "snapshot,mjpeg,go2rtc,hls") throw new Error(`kinds worked out wrong: ${kinds}`);
    await t.waitForFunction(() => document.querySelector('.cam-tile:has([data-kind=mjpeg])')?.classList.contains("down"));
    await t.waitForSelector(".cam-tile [data-kind=go2rtc] iframe"); await t.waitForSelector(".cam-tile [data-kind=hls] video");
    // A redraw keeps the same live picture instead of reconnecting.
    await t.evaluate(() => { document.querySelector(".cam-tile [data-kind=mjpeg] img").__mark = 1; __app.render(); });
    if (!(await t.evaluate(() => document.querySelector(".cam-tile [data-kind=mjpeg] img")?.__mark === 1))) throw new Error("a redraw shouldn't restart the stream");
    // Layout: two across, one large.
    await t.click("[data-act=cam-cols][data-n='4']"); await t.waitForFunction(() => getComputedStyle(document.querySelector(".cam-grid")).gridTemplateColumns.split(" ").length === 4);
    await t.click(".cam-tile:has([data-kind=snapshot]) [data-act=cam-big]"); await t.waitForSelector(".cam-focus .cam-tile");
    await t.screenshot({ path: join(shots, "cameras-wall.png") });
    await t.click(".cam-focus [data-act=cam-big][data-id='']"); await t.waitForFunction(() => !document.querySelector(".cam-focus"));
    // Change and remove.
    await t.click(".cam-tile:has([data-kind=mjpeg]) [data-act=cam-edit]"); await t.click("#scrim [data-act=cam-remove]");
    await t.waitForFunction(() => !document.querySelector("[data-kind=mjpeg]") && __app.S.list("securityCameras").length === 3);
    // The security desk shows them; the wall window shows them without controls.
    await t.goto(base + "?debug#security"); await t.waitForSelector(".sec-desk .sec-desk-cams .cam-tile");
    await t.goto(base + "?debug#popout-cameras"); await t.waitForSelector(".pop-cams .cam-grid.wall .cam-tile img");
    if (await t.$(".pop-cams [data-act=cam-edit]")) throw new Error("no editing on the wall window");
  } finally {
    await t.close();
    await page.evaluate(() => { const { S } = __app; if (window.__camSnap) { S.state = window.__camSnap; delete window.__camSnap; S.save(); } });
  }
});

await step("screen wall", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.devices") && __app.S.can("manage.church")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await page.evaluate(() => { const S = __app.S, now = new Date().toISOString(), c = S.church(); c.labs = { ...c.labs, booth: true };
    for (const [id, name, type, settings] of [["wall-proj", "Sanctuary projector", "display", {}], ["wall-key", "Video switcher key", "display", { look: "green" }], ["wall-stage", "Band monitor", "stage", {}]])
      S.state.devices.push({ id, churchId: S.state.current, name, type, status: "paired", lastSeen: now, locationId: null, settings });
    S.save(); });
  const v = await tab(1440, 900), b = await tab(1400, 900);
  try {
    await v.goto(base + "#wall"); await v.waitForSelector(".wall-grid");
    for (const n of ["Sanctuary projector", "Video switcher key", "Band monitor", "Lobby screen", "Room 201 screen", "Kids check-in kiosk"]) await v.waitForSelector(`.wall-tile >> text=${n}`);
    for (const h of ["Presentation screens", "Room displays", "Digital signage", "Other devices"]) await v.waitForSelector(`.wall-h >> text=${h}`);
    if (await v.$(".wall-tile >> text=Booth:")) throw new Error("no booth tile before anything is presented");
    // Signage shows the slide its screen is on; a free room shows its idle signage; a projector between services its idle screen.
    await v.waitForSelector(".wall-tile:has-text('Lobby screen') .wall-sign .sg-stage"); await v.waitForSelector(".wall-tile:has-text('Lobby screen') .wall-line >> text=/slide \\d+ of \\d+/");
    await v.waitForSelector(".wall-tile:has-text('Room 201 screen') .wall-line >> text=Free");
    await v.click("[data-act=wall-kind][data-kind=signage]"); await v.waitForSelector(".wall-h >> text=Digital signage");
    if (await v.$(".wall-h >> text=Presentation screens")) throw new Error("the signage filter should show only signage");
    await v.click("[data-act=wall-kind][data-kind='']"); await v.waitForSelector(".wall-h >> text=Presentation screens");
    // The booth puts a lyric slide up: the wall follows, each screen in its own look.
    await b.goto(base + "#present-service-riverside-svc-1"); await b.waitForSelector(".booth-op");
    const verse = await b.$$eval(".booth-list .slide-pick", (bs) => bs.find((x) => /Verse 1:/.test(x.textContent))?.dataset.i);
    await b.dblclick(`.booth-list .slide-pick[data-i="${verse}"]`);
    await v.waitForSelector(".wall-tile >> text=Booth: Sunday worship");
    await v.waitForSelector(".wall-tile:has-text('Sanctuary projector') .slide.k-lyrics");
    await v.waitForSelector(".wall-tile:has-text('Video switcher key') .wall-key.green .wall-lt >> text=Blessed assurance");
    await v.waitForSelector(".wall-tile:has-text('Band monitor') .wall-now >> text=Blessed assurance");
    // Cueing a slide in the Booth view shows in the booth tile's Preview.
    await b.click(`.booth-list .slide-pick[data-i="${+verse + 3}"]`); await v.waitForSelector(".wall-cap.preview >> text=Preview (cued)");
    await v.click("[data-act=wall-size][data-size=l]"); await v.waitForSelector(".wall-grid.size-l");
    await v.screenshot({ path: join(shots, "50c-screen-wall.png") });
    await v.click("[data-act=wall-size][data-size=m]"); await v.waitForSelector(".wall-grid.size-m"); await v.waitForTimeout(400);
    await v.screenshot({ path: join(shots, "50d-screen-wall-all.png"), fullPage: true });
    await v.click(".wall-tile:has-text('Band monitor') [data-act=wall-focus]"); await v.waitForSelector(".wall-tile.big >> text=Band monitor");
    await b.click("[data-act=pres-black]"); await v.waitForSelector(".wall-tile:has-text('Sanctuary projector') .slide.k-black");
  } finally {
    await v.close(); await b.close();
    await page.evaluate(() => { const S = __app.S, c = S.church(); S.state.devices = S.state.devices.filter((d) => !d.id.startsWith("wall-")); c.labs = { ...c.labs, booth: false }; S.save(); localStorage.removeItem("ofc-wall"); });
  }
});
await step("desktop drawer instead of sheets", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.devices")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  const d = await tab(1440, 900);
  try {
    await d.goto(base + "#devices"); await d.waitForSelector(".side");
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 2000 }).catch(() => null)) await d.click("#scrim [data-act=close-sheet]");
    await d.click("[data-act=device-new]"); await d.waitForSelector("#scrim.drawer .sheet");
    await d.evaluate(() => Promise.all(document.querySelector("#scrim .sheet").getAnimations().map((a) => a.finished)));
    const box = await d.locator("#scrim .sheet").boundingBox();
    if (Math.round(box.x + box.width) !== 1440 || box.height < 880) throw new Error(`the drawer should run down the right edge: ${JSON.stringify(box)}`);
    if ((await d.getAttribute("#scrim .sheet", "aria-modal")) !== "false") throw new Error("the drawer leaves the page usable");
    // The page beside it still works: opening a device swaps what the drawer shows.
    const first = await d.textContent("#sheet-title");
    await d.click(".rows [data-act=device-open] >> nth=0"); await d.waitForFunction((t) => document.querySelector("#sheet-title")?.textContent !== t, first);
    await d.screenshot({ path: join(shots, "50g-desktop-drawer.png") });
    await d.keyboard.press("Escape"); await d.waitForSelector("#scrim", { state: "detached" });
    // A narrow window keeps the phone sheet.
    await d.setViewportSize({ width: 800, height: 900 }); await d.waitForTimeout(250);
    await d.click("[data-act=device-new]"); await d.waitForSelector("#scrim .sheet");
    if (await d.$("#scrim.drawer")) throw new Error("a narrow window should keep the sheet");
  } finally { await d.close(); }
});
await step("desktop builder with panes and a Study pane", async () => {
  if (!(await page.evaluate(() => __app.S.can("build.sermons")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  // Its own sermon, so earlier steps' edits to the seeded ones don't matter.
  await page.evaluate(() => {
    const S = __app.S, B = (type, x) => ({ id: Math.random().toString(36).slice(2), type, show: type !== "note", notes: "", ...x });
    S.state.docs = S.state.docs.filter((x) => x.id !== "desk-test");
    S.state.docs.push({ id: "desk-test", churchId: S.state.current, kind: "sermon", title: "Abide", passage: "John 15:1-8", authorId: S.me().id, published: false, updated: new Date().toISOString(),
      blocks: [B("keynote", { text: "Abide: the true vine" }), B("scripture", { ref: "John 15:1-8", translation: "BSB", text: "" }), B("note", { text: "Story about a grapevine" }),
        B("point", { text: "Jesus is the vine" }), B("point", { text: "Pruning is care" }), B("keynote", { text: "Stay connected" }), B("point", { text: "Remain in Christ" })] });
    S.save(); S.flush?.();
  });
  const d = await tab(1440, 900);
  try {
    await d.evaluate(() => localStorage.removeItem("ofc-panes")).catch(() => {});
    await openWhenThere(d, base + "#build-desk-test", ".desk .panes");
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 1500 }).catch(() => null)) await d.click("#scrim [data-act=close-sheet]");
    for (const p of ["outline", "editor", "study"]) if (!(await d.$(`.desk .pane[data-pane=${p}]`))) throw new Error(`missing the ${p} pane`);
    if (await d.$(".block-card")) throw new Error("the desktop builder shouldn't show the phone's block cards");
    // The first block is open in the editor; the Study pane falls back to the sermon's passage and loads it.
    await d.waitForSelector(".pane[data-pane=editor] form[data-desk-auto] textarea[name=text]");
    if ((await d.getAttribute(".study", "data-ref")) !== "John 15:1-8") throw new Error("the Study pane should start on the main passage");
    await d.waitForSelector(".study-verses sup");
    // Choose a point: it opens in place (no sheet), and typing saves and updates the outline.
    await d.click(".ol-item:nth-child(4) .ol-pick"); await d.waitForSelector(".ol-item:nth-child(4).on");
    if (await d.$("#scrim")) throw new Error("editing a block shouldn't open a sheet on desktop");
    await d.fill(".pane[data-pane=editor] textarea[name=text]", "Jesus is the vine, and we are the branches");
    await d.waitForSelector(".desk-saved:text('Saved')");
    await d.waitForSelector(".ol-item:nth-child(4) .ol-text:has-text('we are the branches')");
    if ((await d.evaluate(() => document.activeElement?.name)) !== "text") throw new Error("saving as you type shouldn't take the cursor out of the editor");
    // Arrow keys move through the outline.
    await d.focus(".ol-item:nth-child(4) .ol-pick"); await d.keyboard.press("ArrowDown"); await d.waitForSelector(".ol-item:nth-child(5).on");
    // A Scripture block: the Study pane follows its passage; pinned, it stays put while the reference changes.
    await d.click(".ol-item:nth-child(2) .ol-pick"); await d.waitForSelector(".pane[data-pane=editor] input[name=ref]");
    await d.click("[data-act=desk-pin]"); await d.waitForSelector("[data-act=desk-pin][aria-pressed=true]");
    await d.fill(".pane[data-pane=editor] input[name=ref]", "Psalm 1:1-3"); await d.waitForSelector(".desk-saved:text('Saved')");
    await d.waitForSelector(".ol-item:nth-child(2) .ol-text:has-text('Psalm 1:1-3')");
    if ((await d.getAttribute(".study", "data-ref")) !== "John 15:1-8") throw new Error("a pinned Study pane should stay on its passage");
    await d.click("[data-act=desk-pin]"); await d.waitForFunction(() => document.querySelector(".study")?.dataset.ref === "Psalm 1:1-3");
    // The Veritas tab: the live app beside the writing. The frame loads once and follows the outline without reloading.
    await d.click("[data-act=desk-tab][data-tab=vsite]"); await d.waitForSelector(".vt-host:not([hidden]) iframe");
    if ((await d.getAttribute(".vt-host iframe", "src")) !== "https://veritaslogos.com/app/#read-psalms-1-1-3") throw new Error(`the Veritas tab should open on the passage: ${await d.getAttribute(".vt-host iframe", "src")}`);
    const slot = await d.locator(".vt-slot").boundingBox(), host = await d.locator(".vt-host").boundingBox();
    if (Math.abs(slot.x - host.x) > 1 || Math.abs(slot.width - host.width) > 1 || Math.abs(slot.height - host.height) > 1) throw new Error("the Veritas frame should sit over its place in the Study pane");
    await d.evaluate(() => { document.querySelector(".vt-host iframe").dataset.mark = "same"; });
    await d.click(".ol-item:nth-child(1) .ol-pick"); await d.waitForSelector(".ol-item:nth-child(1).on");
    if ((await d.getAttribute(".vt-host iframe", "src")) !== "https://veritaslogos.com/app/#read-john-15-1-8" || !(await d.$(".vt-host iframe[data-mark=same]"))) throw new Error("the frame should follow to the main passage without being replaced");
    await d.click(".ol-item:nth-child(2) .ol-pick"); await d.waitForSelector(".ol-item:nth-child(2).on");
    await d.click("[data-act=desk-tab][data-tab=passage]"); await d.waitForSelector(".vt-host[hidden]", { state: "attached" });
    // Related passages, and Insert drops one in below the selected block.
    const before = await d.$$eval(".ol-item", (l) => l.length);
    await d.click("[data-act=desk-tab][data-tab=related]"); await d.waitForSelector(".xref-row [data-act=desk-insert]");
    await d.click(".xref-row [data-act=desk-insert] >> nth=0");
    await d.waitForFunction((n) => document.querySelectorAll(".ol-item").length === n + 1, before);
    if (!(await d.$(".ol-item:nth-child(3).on .ol-text:has-text(':')"))) throw new Error("the inserted passage should come right after the selected block, selected");
    // A new block is written in the editor pane and lands below the selected one.
    await d.click(".ol-add [data-act=dblock-new][data-type=question]"); await d.waitForSelector(".pane[data-pane=editor] input[name=_pos][value='3']", { state: "attached" });
    await d.fill(".pane[data-pane=editor] textarea[name=text]", "Where do you feel pruned right now?"); await d.click(".pane[data-pane=editor] button.btn:text('Add')");
    await d.waitForSelector(".ol-item:nth-child(4).on .ol-text:has-text('pruned right now')");
    // The slide strip picks blocks too.
    await d.click(".strip-slide[data-act=desk-pick] >> nth=0"); await d.waitForSelector(".ol-item:nth-child(1).on");
    // Resize the outline; the width is remembered on this computer.
    const w0 = (await d.locator(".pane[data-pane=outline]").boundingBox()).width, rz = await d.locator(".pane-resizer >> nth=0").boundingBox();
    await d.mouse.move(rz.x + 4, rz.y + 200); await d.mouse.down(); await d.mouse.move(rz.x + 84, rz.y + 200, { steps: 5 }); await d.mouse.up();
    const w1 = (await d.locator(".pane[data-pane=outline]").boundingBox()).width;
    if (Math.abs(w1 - w0 - 80) > 4) throw new Error(`dragging should widen the outline by 80px: ${w0} -> ${w1}`);
    await d.screenshot({ path: join(shots, "50h-desktop-builder.png") });
    await d.reload(); await d.waitForSelector(".desk .panes");
    if (Math.abs((await d.locator(".pane[data-pane=outline]").boundingBox()).width - w1) > 2) throw new Error("the outline width should be remembered");
    // Panes close and come back.
    await d.click(".pane[data-pane=study] [data-act=pane-close]"); await d.waitForSelector(".pane[data-pane=study]", { state: "detached" });
    await d.click(".desk-toggles [data-pane=study]"); await d.waitForSelector(".pane[data-pane=study]");
    // Lessons and study guides use the same workspace; a lesson's Study pane has a Lesson tab with the family page.
    await d.goto(base + "#build-riverside-doc-lesson"); await d.waitForSelector(".desk .panes");
    await d.click("[data-act=desk-tab][data-tab=lesson]"); await d.waitForSelector(".study[data-tab=lesson]");
    await d.goto(base + "#build-riverside-doc-study"); await d.waitForSelector(".desk .pane[data-pane=editor]");
    if (await d.$("[data-act=desk-tab][data-tab=lesson]")) throw new Error("only lessons have the Lesson tab");
    await openWhenThere(d, base + "#build-desk-test", ".desk .panes");
    await d.click("[data-act=desk-tab][data-tab=vsite]"); await d.waitForSelector(".vt-host:not([hidden])");
    await d.goto(base + "#home"); await d.waitForSelector(".vt-host[hidden]", { state: "attached" });
    await d.goto(base + "#build-desk-test"); await d.waitForSelector(".desk .panes");
    // A narrow window gets today's phone builder.
    await d.setViewportSize({ width: 800, height: 900 }); await d.waitForSelector(".block-card"); 
    if (await d.$(".desk")) throw new Error("a narrow window should keep the phone builder");
  } finally { await d.close(); }
});
await step("keyboard: command box, shortcuts and undo", async () => {
  if (!(await page.evaluate(() => __app.S.can("build.sermons")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await page.evaluate(() => {
    const S = __app.S, B = (type, x) => ({ id: Math.random().toString(36).slice(2), type, show: type !== "note", notes: "", ...x });
    S.state.docs = S.state.docs.filter((x) => x.id !== "keys-test");
    S.state.docs.push({ id: "keys-test", churchId: S.state.current, kind: "sermon", title: "Keys", passage: "John 15:1-8", authorId: S.me().id, published: false, updated: new Date().toISOString(),
      blocks: [B("keynote", { text: "First" }), B("point", { text: "Second" }), B("point", { text: "Third" })] });
    S.save(); S.flush?.();
  });
  const d = await tab(1440, 900);
  const count = () => d.$$eval(".ol-item", (l) => l.length), selText = () => d.textContent(".ol-item.on .ol-text span");
  try {
    await openWhenThere(d, base + "#build-keys-test", ".desk .panes");
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 1500 }).catch(() => null)) await d.click("#scrim [data-act=close-sheet]");
    // Ctrl+K: add a passage with its text, below the selected block.
    await d.keyboard.press("Control+k"); await d.waitForSelector("#cmdk input:focus");
    await d.keyboard.type("add scripture Romans 8:28");
    await d.waitForSelector("#cmdk [data-cmd='0'][aria-selected=true]:has-text('Add Romans 8:28')");
    await d.keyboard.press("Enter"); await d.waitForSelector("#cmdk", { state: "detached" });
    await d.waitForSelector(".ol-item:nth-child(2).on .ol-text:has-text('Romans 8:28')");
    if (!(await d.inputValue(".pane[data-pane=editor] textarea[name=text]")).includes("28")) throw new Error("the passage should come with its text");
    // Undo and redo, outside a text field.
    await d.focus(".ol-item:nth-child(2) .ol-pick");
    await d.keyboard.press("Control+z"); await d.waitForFunction(() => document.querySelectorAll(".ol-item").length === 3);
    await d.keyboard.press("Control+Shift+z"); await d.waitForFunction(() => document.querySelectorAll(".ol-item").length === 4);
    // Typing is one undo step.
    await d.click(".ol-item:nth-child(3) .ol-pick"); await d.fill(".pane[data-pane=editor] textarea[name=text]", "Second, rewritten"); await d.waitForSelector(".desk-saved:text('Saved')");
    await d.focus(".ol-item:nth-child(3) .ol-pick"); await d.keyboard.press("Control+z");
    await d.waitForSelector(".ol-item:nth-child(3) .ol-text:has-text('Second'):not(:has-text('rewritten'))");
    // Duplicate, private, move, delete.
    await d.focus(".ol-item:nth-child(3) .ol-pick");
    await d.keyboard.press("Control+d"); await d.waitForFunction(() => document.querySelectorAll(".ol-item").length === 5);
    if ((await d.$$eval(".ol-item", (l) => l.findIndex((x) => x.classList.contains("on")))) !== 3) throw new Error("the copy should be selected, below the original");
    await d.keyboard.press("Control+h"); await d.waitForSelector(".ol-item:nth-child(4).on.private");
    await d.keyboard.press("Control+h"); await d.waitForSelector(".ol-item:nth-child(4).on:not(.private)");
    await d.focus(".ol-item:nth-child(4) .ol-pick"); await d.keyboard.press("Alt+ArrowUp"); await d.waitForSelector(".ol-item:nth-child(3).on");
    await d.focus(".ol-item:nth-child(3) .ol-pick"); await d.keyboard.press("Delete"); await d.waitForFunction(() => document.querySelectorAll(".ol-item").length === 4);
    await d.keyboard.press("Control+z"); await d.waitForFunction(() => document.querySelectorAll(".ol-item").length === 5);
    // Enter in the outline opens "add" in the command box.
    await d.focus(".ol-item:nth-child(1) .ol-pick"); await d.keyboard.press("Enter");
    await d.waitForSelector("#cmdk [data-cmd]:has-text('Add question')");
    await d.keyboard.type("question"); await d.keyboard.press("Enter");
    await d.waitForSelector(".pane[data-pane=editor] input[name=_type][value=question]", { state: "attached" });
    await d.click("[data-act=desk-cancel]");
    // ? lists the shortcuts for this page.
    await d.focus(".ol-item:nth-child(1) .ol-pick"); await d.keyboard.press("?");
    await d.waitForSelector("#scrim .keys-sheet h3:text('Builder')");
    await d.screenshot({ path: join(shots, "50i-shortcuts.png") });
    await d.keyboard.press("Escape"); await d.waitForSelector("#scrim", { state: "detached" });
    // Search: people and pages, within this role's permissions; the sidebar button opens it too.
    await d.click(".side-search"); await d.waitForSelector("#cmdk input:focus");
    await d.keyboard.type("dana"); await d.waitForSelector("#cmdk .cmdk-g[aria-label=People] [data-cmd]");
    await d.screenshot({ path: join(shots, "50j-command-box.png") });
    await d.fill("#cmdk input", "new sermon"); await d.keyboard.press("Enter");
    await d.waitForSelector("#scrim #sheet-title:text('New sermon')");
    await d.keyboard.press("Escape"); await d.waitForSelector("#scrim", { state: "detached" });
    await d.keyboard.press("Control+k"); await d.keyboard.type("open finance"); await d.waitForSelector("#cmdk [data-cmd='0']:has-text('Finance')");
    await d.keyboard.press("Enter"); await d.waitForFunction(() => location.hash === "#treasurer");
  } finally { await d.close(); }
});
await step("right-click menus, multi-select and hover previews", async () => {
  if (!(await page.evaluate(() => __app.S.can("build.sermons")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await page.evaluate(() => {
    const S = __app.S, B = (type, x) => ({ id: Math.random().toString(36).slice(2), type, show: type !== "note", notes: "", ...x });
    S.state.docs = S.state.docs.filter((x) => x.id !== "sel-test");
    S.state.docs.push({ id: "sel-test", churchId: S.state.current, kind: "sermon", title: "Select", passage: "John 3:16", authorId: S.me().id, published: false, updated: new Date().toISOString(),
      blocks: [B("keynote", { text: "A" }), B("scripture", { ref: "John 3:16", translation: "BSB", text: "" }), B("point", { text: "B" }), B("point", { text: "C" }), B("point", { text: "D" })] });
    S.save(); S.flush?.();
  });
  // The main tab stays open on Admin, which saves after each change from this tab (scheduled reports): the two tabs'
  // saves merge (mergeSaved in 20-store.js) instead of one putting back the other's older copy.
  const d = await tab(1440, 900);
  const n = () => d.$$eval(".ol-item", (l) => l.length), picked = () => d.$$eval(".ol-item.picked", (l) => l.length);
  try {
    await openWhenThere(d, base + "#build-sel-test", ".desk .panes");
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 1500 }).catch(() => null)) await d.click("#scrim [data-act=close-sheet]");
    // Right-click a block: it becomes the open block, and the menu acts on it.
    await d.click(".ol-item:nth-child(3) .ol-pick", { button: "right" }); await d.waitForSelector("#ctx .ctx-head:has-text('Point')");
    await d.waitForSelector(".ol-item:nth-child(3).on");
    await d.keyboard.press("Escape"); await d.waitForSelector("#ctx", { state: "detached" });
    await d.click(".ol-item:nth-child(3) .ol-pick", { button: "right" }); await d.click("#ctx .ctx-i:has-text('Duplicate')");
    await d.waitForFunction(() => document.querySelectorAll(".ol-item").length === 6);
    // Ctrl-click two more: three selected, with a bar that acts on all of them.
    await d.click(".ol-item:nth-child(5) .ol-pick", { modifiers: ["Control"] }); await d.click(".ol-item:nth-child(6) .ol-pick", { modifiers: ["Control"] });
    if ((await picked()) !== 3) throw new Error(`three blocks should be selected, not ${await picked()}`);
    await d.waitForSelector(".ol-bar b:text('3 selected')");
    await d.click(".ol-bar [data-do=hide]"); await d.waitForFunction(() => document.querySelectorAll(".ol-item.private").length === 3);
    await d.click(".ol-item:nth-child(5) .ol-pick", { button: "right" }); await d.waitForSelector("#ctx .ctx-head:text('3 blocks')");
    await d.screenshot({ path: join(shots, "50k-right-click.png") });
    await d.click("#ctx .ctx-i:has-text('Delete 3 blocks')");
    await d.focus(".ol-item:nth-child(1) .ol-pick"); await d.keyboard.press("Control+z"); await d.waitForFunction(() => document.querySelectorAll(".ol-item").length === 6);
    // Shift-click selects a run; Esc clears it; a plain click goes back to one block.
    await d.click(".ol-item:nth-child(1) .ol-pick"); await d.click(".ol-item:nth-child(3) .ol-pick", { modifiers: ["Shift"] });
    if ((await picked()) !== 3) throw new Error("shift-click should select blocks 1 to 3");
    await d.keyboard.press("Escape"); await d.waitForFunction(() => !document.querySelector(".ol-item.picked"));
    await d.click(".ol-item:nth-child(1) .ol-pick"); await d.keyboard.press("Shift+ArrowDown"); await d.keyboard.press("Shift+ArrowDown");
    if ((await picked()) !== 3) throw new Error("Shift+Down should extend the selection");
    await d.click(".ol-item:nth-child(4) .ol-pick"); if ((await picked()) !== 0) throw new Error("a plain click should go back to one block");
    // Hovering a Bible reference shows the verse.
    await d.mouse.move(5, 5); await d.hover(".ol-pick[data-verse='John 3:16']");
    await d.waitForSelector("#hov:not([hidden]) .hov-verse:has-text('loved')");
    // People: a card on hover, and a menu on right-click.
    await d.goto(base + "#directory"); await d.waitForSelector("#dir-list a.row[href^='#person-']");
    await d.mouse.move(5, 5); await d.hover("#dir-list a.row[href^='#person-'] >> nth=0");
    await d.waitForSelector("#hov:not([hidden]) .hov-person");
    await d.click("#dir-list a.row[href^='#person-'] >> nth=0", { button: "right" }); await d.waitForSelector("#ctx .ctx-i:has-text('Copy contact')");
    await d.keyboard.press("Escape");
  } finally { await d.close(); }
  // With two tabs saving, a scheduled report the main tab ran isn't lost and run again (with a second notification).
  const dupes = await page.evaluate(() => { const seen = new Set(), d = []; __app.S.list("reportRuns").filter((r) => r.auto).forEach((r) => { const k = `${r.reportId}|${r.period}`; if (seen.has(k)) d.push(k); seen.add(k); }); return d; });
  if (dupes.length) throw new Error(`scheduled reports ran twice: ${dupes.join(", ")}`);
});
await step("desktop layouts: role defaults, saved layouts", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.church") && __app.S.can("build.sermons")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  const me = await page.evaluate(() => {
    const S = __app.S, B = (type, x) => ({ id: Math.random().toString(36).slice(2), type, show: type !== "note", notes: "", ...x });
    S.state.docs = S.state.docs.filter((x) => x.id !== "lay-test");
    S.state.docs.push({ id: "lay-test", churchId: S.state.current, kind: "sermon", title: "Layouts", passage: "Psalm 23", authorId: S.me().id, published: false, updated: new Date().toISOString(), blocks: [B("keynote", { text: "A" }), B("scripture", { ref: "Psalm 23:1", translation: "BSB", text: "" })] });
    delete S.state.prefs.layoutDefault; S.state.prefs.layouts = [];
    S.save(); S.flush?.(); return { id: S.me().id, role: S.membership()?.roleId };
  });
  // An admin sets the role's default.
  await goTo("admin-layouts"); await page.selectOption(`select[name="role-${me.role}"]`, "writing"); await page.click("form[data-form=desk-layout-roles] button.btn");
  await page.waitForFunction((r) => __app.S.church().deskLayouts?.roles?.[r] === "writing", me.role);
  const d = await tab(1440, 900);
  const open = (k) => d.$(`.pane[data-pane=${k}]`).then(Boolean);
  try {
    await d.goto(base + "#home"); await d.evaluate((id) => { localStorage.removeItem(`ofc-panes:${id}`); localStorage.removeItem("ofc-panes"); }, me.id);
    // The first time on this computer, the builder opens the role's way: Writing (no Study pane, no slides).
    await openWhenThere(d, base + "#build-lay-test", ".desk .panes");
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 1500 }).catch(() => null)) await d.click("#scrim [data-act=close-sheet]");
    if ((await open("study")) || (await d.$(".desk-strip"))) throw new Error("the role's default (Writing) should open without the Study pane and slides");
    // Pick a built-in layout from the menu.
    await d.click("[data-act=desk-layouts]"); await d.click("#ctx .ctx-i:has-text('Study')");
    await d.waitForSelector(".pane[data-pane=study]");
    if ((await d.locator(".pane[data-pane=study]").boundingBox()).width < 480) throw new Error("the Study layout has a wide Study pane");
    if (await d.evaluate(() => { const r = document.querySelector(".panes"); return r.scrollWidth > r.clientWidth + 1; })) throw new Error("the panes should fit the window");
    // Save it as my own, my default, and share it with the church.
    await d.click("[data-act=desk-layouts]"); await d.click("#ctx .ctx-i:has-text('Save this layout')");
    await d.fill("#scrim input[name=name]", "My study"); await d.check("#scrim input[name=church]"); await d.click("#scrim form[data-form=desk-layout-save] button.btn");
    await d.waitForSelector("#scrim", { state: "detached" });
    // The command box switches layouts too; "back to my default" returns.
    await d.keyboard.press("Control+k"); await d.keyboard.type("layout writing"); await d.keyboard.press("Enter");
    await d.waitForSelector(".pane[data-pane=study]", { state: "detached" });
    await d.click("[data-act=desk-layouts]"); await d.click("#ctx .ctx-i:has-text('Back to my default (My study)')");
    await d.waitForSelector(".pane[data-pane=study]");
    await d.screenshot({ path: join(shots, "50l-layouts.png") });
    await d.click("[data-act=desk-layouts]"); await d.click("#ctx .ctx-i:has-text('Manage layouts')");
    await d.waitForSelector("#scrim .row:has-text('My study') .tag:text('Your default')");
    await d.keyboard.press("Escape");
    // It stays as left after a reload.
    await d.reload(); await d.waitForSelector(".desk .pane[data-pane=study]");
  } finally { await d.close(); }
  // The shared layout shows on the admin page and can be a role's default.
  await goTo("home"); await goTo("admin-layouts"); await page.waitForSelector("section.layout-shared .row .t:text('My study')");
  await page.selectOption(`select[name="role-${me.role}"]`, ""); await page.click("form[data-form=desk-layout-roles] button.btn");
});
await step("desktop people: list beside details", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.people") && __app.S.can("use.directory")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  const d = await tab(1440, 900);
  try {
    // The directory: the person opens beside the list; arrow keys move through it without filling Back.
    await d.goto(base + "#directory"); await d.waitForSelector(".split .split-none");
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 1500 }).catch(() => null)) await d.click("#scrim [data-act=close-sheet]");
    await d.click("#dir-list a.row >> nth=1"); await d.waitForSelector(".split-detail h1");
    const first = await d.textContent(".split-detail h1"), hash1 = await d.evaluate(() => location.hash);
    if (!(await d.$(`#dir-list a.row.on[href="${hash1}"]`))) throw new Error("the picked person should be marked in the list");
    const histLen = await d.evaluate(() => history.length);
    await d.focus("#dir-list a.row.on"); await d.keyboard.press("ArrowDown");
    await d.waitForFunction((t) => document.querySelector(".split-detail h1")?.textContent !== t, first);
    if (!(await d.evaluate(() => document.activeElement?.matches("#dir-list a.row.on")))) throw new Error("focus should stay on the list");
    if ((await d.evaluate(() => history.length)) !== histLen) throw new Error("arrow keys shouldn't add to Back");
    // A search keeps filtering while you pick from it.
    const name = (await d.textContent("#dir-list a.row >> nth=0 >> .t")).split(" ")[0];
    await d.fill(".split-list input[type=search]", name); await d.keyboard.press("ArrowDown");
    await d.waitForFunction(() => document.activeElement?.matches("#dir-list a.row"));
    await d.keyboard.press("Enter"); await d.waitForFunction((n) => document.querySelector(".split-detail h1")?.textContent.includes(n), name);
    if ((await d.inputValue(".split-list input[type=search]")) !== name) throw new Error("the search should stay after picking someone");
    // Admin, People: role and access beside the list.
    await d.goto(base + "#admin-people"); await d.waitForSelector(".split-detail form[data-form=member-save]");
    const a0 = await d.textContent(".split-detail h2");
    await d.click("#people-list .row >> nth=2"); await d.waitForFunction((t) => document.querySelector(".split-detail h2")?.textContent !== t, a0);
    if (await d.$("#scrim")) throw new Error("on a computer the editor sits beside the list, not in a sheet");
    const a2 = await d.textContent(".split-detail h2");
    await d.focus("#people-list .row.on"); await d.keyboard.press("ArrowDown"); await d.waitForFunction((t) => document.querySelector(".split-detail h2")?.textContent !== t, a2);
    await d.click("#people-list .row >> nth=3", { button: "right" }); await d.waitForSelector("#ctx .ctx-i:has-text('Edit role and access')");
    await d.keyboard.press("Escape");
    await d.screenshot({ path: join(shots, "50m-people-split.png") });
    // A narrow window keeps the phone layout.
    await d.setViewportSize({ width: 800, height: 900 }); await d.goto(base + "#directory"); await d.waitForSelector("#dir-list");
    if (await d.$(".split")) throw new Error("a narrow window should keep the plain list");
  } finally { await d.close(); }
});
await step("desktop reports: real tables", async () => {
  if (!(await page.evaluate(() => __app.S.can("view.reports") && __app.S.can("manage.people")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  const d = await tab(1440, 900);
  const T = '.dt[data-dt="people"]', heads = () => d.$$eval(`${T} thead th .dt-sort`, (b) => b.map((x) => x.firstChild.textContent));
  try {
    await d.goto(base + "#home"); await d.evaluate(() => localStorage.removeItem("ofc-dt"));
    await d.goto(base + "#reports-people"); await d.waitForSelector(`${T} tbody tr`);
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 1500 }).catch(() => null)) await d.click("#scrim [data-act=close-sheet]");
    const n = await d.$$eval(`${T} tbody tr`, (r) => r.length), members = await page.evaluate(() => __app.S.members().length);
    if (n !== members) throw new Error(`on a computer the table shows every row: ${n} of ${members}`);
    // Sort: a number column starts biggest first, then reverses, then goes back.
    const col = `${T} [data-act=dt-sort][data-col="3"]`, groups = () => d.$$eval(`${T} tbody tr`, (r) => r.map((x) => +x.cells[4].textContent.replace(/\D/g, "")));
    await d.click(col); await d.waitForSelector(`${T} th[aria-sort=descending]`);
    let g = await groups(); if (g.some((v, i) => i && v > g[i - 1])) throw new Error(`should sort biggest first: ${g.join(",")}`);
    await d.click(col); await d.waitForSelector(`${T} th[aria-sort=ascending]`);
    g = await groups(); if (g.some((v, i) => i && v < g[i - 1])) throw new Error("should sort smallest first");
    await d.click(col); await d.waitForFunction((t) => !document.querySelector(`${t} th[aria-sort=ascending], ${t} th[aria-sort=descending]`), T);
    // Columns: hide one; it stays hidden after a reload.
    await d.click(`${T} [data-act=dt-cols]`); await d.click("#ctx .ctx-i:has-text('Serving teams')");
    await d.waitForFunction((t) => document.querySelectorAll(`${t} thead .dt-sort`).length === 4, T);
    await d.keyboard.press("Escape");
    await d.reload(); await d.waitForSelector(`${T} tbody tr`);
    if ((await heads()).includes("Serving teams")) throw new Error("a hidden column should stay hidden");
    // The heading stays put while the rows scroll.
    const wrap = `${T} .dt-wrap`, top0 = (await d.locator(`${T} thead th >> nth=1`).boundingBox()).y;
    await d.$eval(wrap, (w) => { w.scrollTop = 200; }); await d.waitForTimeout(50);
    if (Math.abs((await d.locator(`${T} thead th >> nth=1`).boundingBox()).y - top0) > 1) throw new Error("the heading should stick");
    await d.$eval(wrap, (w) => { w.scrollTop = 0; });
    // Tick a run of rows and download just those.
    await d.click(`${T} tbody tr >> nth=0 >> input`); await d.click(`${T} tbody tr >> nth=3 >> input`, { modifiers: ["Shift"] });
    await d.waitForSelector(`${T} .dt-sel b:text('4 selected')`);
    const [dl] = await Promise.all([d.waitForEvent("download"), d.click(`${T} [data-act=dt-csv]`)]);
    if (!/selected/.test(dl.suggestedFilename())) throw new Error(`download name: ${dl.suggestedFilename()}`);
    const csv = readFileSync(await dl.path(), "utf8").trim().split("\n"); if (csv.length !== 5) throw new Error(`the download should have the 4 picked rows: ${csv.length - 1}`);
    await d.screenshot({ path: join(shots, "50n-report-table.png") });
    // Right-click a person's row.
    await d.click(`${T} tbody tr >> nth=1`, { button: "right" }); await d.waitForSelector("#ctx .ctx-i:has-text('Role and access')");
    await d.click("#ctx .ctx-i:has-text('Role and access')"); await d.waitForSelector(".split-detail form[data-form=member-save]");
    await d.goto(base + "#home"); await d.evaluate(() => localStorage.removeItem("ofc-dt"));
  } finally { await d.close(); }
});
await step("treasurer's desk: keyboard entry, the ledger, approving, correcting and removing", async () => {
  const was = await page.evaluate(() => { const S = __app.S, m = S.membership(), r = m.roleId; m.roleId = "admin"; S.save(); S.flush?.(); return r; });
  const t = await tab(1440, 900);
  try {
    await openWhenThere(t, base + "?debug#treasurer", ".td");
    const st = () => t.evaluate(() => __app.S.state);
    // A gift from the keyboard: Enter adds it, the name field is ready for the next, and the date and fund stay.
    await t.selectOption(".td-entry select[name=fundId]", { label: "Missions" });
    await t.fill(".td-entry [name=name]", "Ruth Hollis"); await t.fill(".td-entry [name=amount]", "75"); await t.press(".td-entry [name=amount]", "Enter");
    await t.waitForSelector(".td-table tr:has-text('Ruth Hollis'):has-text('$75')");
    if (!(await t.evaluate(() => document.activeElement?.matches(".td-entry [data-td-first]")))) throw new Error("after Enter, the name field should be ready for the next line");
    if ((await t.inputValue(".td-entry select[name=fundId]")) !== "missions") throw new Error("the fund should carry over to the next line");
    const gift = (await st()).gifts.find((g) => g.name === "Ruth Hollis" && g.amount === 75 && g.fundId === "missions");
    if (!gift?.recordedBy) throw new Error("the gift should be recorded by hand, in your name");
    // An expense: the line changes to Paid to and Department.
    await t.selectOption(".td-entry select[name=kind]", "out"); await t.waitForSelector(".td-entry .e-name span:text('Paid to')");
    await t.fill(".td-entry [name=name]", "Home Depot"); await t.fill(".td-entry [name=amount]", "42.10"); await t.press(".td-entry [name=amount]", "Enter");
    await t.waitForSelector(".td-table tr:has-text('Home Depot'):has-text('$42.10')");
    if (!(await st()).expenses.some((e) => e.payee === "Home Depot" && e.amount === 42.1 && e.status === "paid")) throw new Error("the expense should be saved as paid");
    // Picking a fund narrows the ledger to it.
    await t.click(".td-funds [data-fund=missions]"); await t.waitForSelector(".td-funds [data-fund=missions].on");
    const funds = await t.evaluate(() => [...document.querySelectorAll(".td-table tr[data-key]")].map((r) => r.dataset.key));
    const lines = await t.evaluate((keys) => keys.map((k) => { const [kind, id] = k.split(":"); return __app.S.get(kind === "g" ? "gifts" : "expenses", id)?.fundId; }), funds);
    if (!lines.length || lines.some((f) => f !== "missions")) throw new Error(`only Missions lines should show, got ${[...new Set(lines)]}`);
    await t.click(".td-funds [data-fund=all]");
    // An expense someone submitted: approve it from the line's panel.
    const pending = await t.evaluate(() => { const e = __app.S.list("expenses").find((x) => x.status === "pending-approval") || __app.S.add("expenses", { date: __app.isoDay(new Date()), payee: "Party City", amount: 31.5, fundId: "general", department: "youth", method: "card", status: "pending-approval", by: "u-linda" }); __app.S.save(); return e.id; });
    await t.click("[data-act=td-kind][data-kind=wait]"); await t.click(`.td-table tr[data-key="e:${pending}"]`);
    await t.click(".td-detail [data-act=td-approve]");
    await t.waitForFunction((id) => __app.S.get("expenses", id)?.status === "paid", pending);
    if (await t.$(`.td-table tr[data-key="e:${pending}"]`)) throw new Error("an approved expense shouldn't stay under To approve");
    await t.click("[data-act=td-kind][data-kind=all]");
    // A gift from the payment processor opens read-only.
    const online = await t.evaluate(() => __app.S.list("gifts").find((g) => !g.recordedBy && g.status === "paid" && g.at.slice(0, 4) === String(new Date().getFullYear()))?.id);
    if (online) {
      await t.fill("[data-td-search]", ""); await t.evaluate((id) => { location.hash = "treasurer"; }, online);
      await t.evaluate((id) => { const el = document.querySelector(`.td-table tr[data-key="g:${id}"]`); el ? el.click() : null; }, online);
      if (await t.$(`.td-table tr[data-key="g:${online}"]`)) { await t.waitForSelector(".td-detail :text(\"can't be changed here\")"); if (await t.$(".td-detail form[data-form=td-save]")) throw new Error("a processor's gift shouldn't be editable"); }
    }
    // Correct the hand-entered gift, then remove it.
    await t.fill("[data-td-search]", "Ruth Hollis"); await t.waitForTimeout(400); await t.waitForSelector(`.td-table tr[data-key="g:${gift.id}"]`);
    if (await t.locator(".td-table tr[data-key]").count() < 1) throw new Error("the search should find the gift");
    await t.click(`.td-table tr[data-key="g:${gift.id}"]`);
    await t.fill(".td-detail [name=amount]", "80"); await t.click(".td-detail form[data-form=td-save] button:not([type])");
    await t.waitForFunction((id) => __app.S.get("gifts", id)?.amount === 80, gift.id);
    await t.click(".td-detail [data-act=td-delete]"); await t.click("#scrim [data-act=td-delete-yes]");
    await t.waitForFunction((id) => !__app.S.get("gifts", id), gift.id);
    // Arrow keys move through the ledger.
    await t.fill("[data-td-search]", ""); await t.waitForTimeout(400);
    await t.focus(".td-table tbody tr[data-key]"); const first = await t.getAttribute(".td-table tbody tr[data-key]", "data-key");
    await t.keyboard.press("ArrowDown");
    await t.waitForFunction((k) => { const on = document.querySelector(".td-table tr.on"); return on && on.dataset.key !== k && document.activeElement === on; }, first);
    await t.screenshot({ path: join(shots, "treasurer-desk.png") });
  } finally { await t.close(); await page.evaluate((r) => { const S = __app.S, m = S.membership(); m.roleId = r; S.save(); }, was); }
  // A phone keeps the phone layout.
  await goTo("treasurer"); if (await page.$(".td")) throw new Error("a phone should keep the treasurer's phone layout");
});

await step("dashboard on a computer: a grid to arrange, reports beside it, last year to compare", async () => {
  const was = await page.evaluate(() => { const S = __app.S, m = S.membership(), r = m.roleId; m.roleId = "admin"; S.save(); S.flush?.(); return r; });
  const t = await tab(1440, 900);
  try {
    const wf1 = (fn, arg) => t.waitForFunction(fn, arg, { timeout: 10000 }).catch((e) => { throw new Error("wait 1: " + e.message); });
    const wf2 = (fn, arg) => t.waitForFunction(fn, arg, { timeout: 10000 }).catch((e) => { throw new Error("wait 2: " + e.message); });
    const wf3 = (fn, arg) => t.waitForFunction(fn, arg, { timeout: 10000 }).catch((e) => { throw new Error("wait 3: " + e.message); });
    const wf4 = (fn, arg) => t.waitForFunction(fn, arg, { timeout: 10000 }).catch((e) => { throw new Error("wait 4: " + e.message); });
    const wf5 = (fn, arg) => t.waitForFunction(fn, arg, { timeout: 10000 }).catch((e) => { throw new Error("wait 5: " + e.message); });
    await openWhenThere(t, base + "?debug#dashboard", ".dash-grid");
    const order = () => t.evaluate(() => [...document.querySelectorAll(".dash-grid > .dash-cell")].map((c) => c.dataset.widget));
    const span = (k) => t.evaluate((w) => getComputedStyle(document.querySelector(`.dash-cell[data-widget=${w}]`)).gridColumnEnd, k);
    // Width: Attendance goes full width, and stays that way.
    await t.hover(".dash-cell[data-widget=attendance]"); await t.click(".dash-cell[data-widget=attendance] [data-act=dash-size][data-size=l]");
    await wf1(() => document.querySelector(".dash-cell[data-widget=attendance]").style.gridColumn.includes("12"));
    if ((await t.evaluate(() => __app.S.state.prefs?.[__app.S.me().id]?.dash?.size?.attendance ?? null)) === null && !(await t.evaluate(() => JSON.stringify(__app.S.state).includes('"attendance":"l"')))) throw new Error("the width should be saved");
    // Compare: Giving against the same months last year.
    await t.hover(".dash-cell[data-widget=giving]"); await t.click(".dash-cell[data-widget=giving] [data-act=dash-compare]");
    await t.waitForSelector(".dash-cell[data-widget=giving] .viz-paired .viz-compare");
    if ((await t.locator(".dash-cell[data-widget=giving] .viz-pair").count()) !== 6) throw new Error("six months, each a pair of columns");
    // Drag Attendance onto Needs attention: it goes there.
    const before = await order();
    await t.evaluate(() => scrollTo(0, 0));
    const h = await t.locator("[data-dash-handle=attendance]").boundingBox(), target = await t.locator(".dash-cell[data-widget=attention]").boundingBox();
    await t.mouse.move(h.x + h.width / 2, h.y + h.height / 2); await t.mouse.down();
    await t.mouse.move(target.x + 30, target.y + target.height / 2, { steps: 8 }); await t.mouse.up();
    await wf2((b) => { const o = [...document.querySelectorAll(".dash-grid > .dash-cell")].map((c) => c.dataset.widget); return o.indexOf("attendance") < o.indexOf("attention") && o.join() !== b.join(); }, before);
    // The arrow keys on a handle move its widget.
    const o1 = await order(), gi = o1.indexOf("groups");
    await t.focus("[data-dash-handle=groups]"); await t.keyboard.press("ArrowLeft");
    await wf3((i) => [...document.querySelectorAll(".dash-grid > .dash-cell")].map((c) => c.dataset.widget).indexOf("groups") === i - 1, gi);
    if (!(await t.evaluate(() => document.activeElement?.dataset.dashHandle === "groups"))) throw new Error("focus should stay on the moved widget's handle");
    // A report link opens the report in the drawer, and the dashboard stays.
    await t.click(".dash-cell[data-widget=giving] a.dash-more");
    await t.waitForSelector("#scrim.drawer .dash-drill"); if (!(await t.evaluate(() => location.hash === "#dashboard"))) throw new Error("the dashboard should stay open");
    await t.selectOption("#scrim [data-change=dash-drill-range]", "6m"); await t.waitForSelector("#scrim .dash-drill");
    await t.keyboard.press("Escape"); await wf4(() => !document.querySelector("#scrim"));
    // A key number opens its report too.
    await t.click(".dash-cell[data-widget=numbers] .stat-tile.drill >> nth=0"); await t.waitForSelector("#scrim .dash-drill");
    await t.keyboard.press("Escape");
    // Hide: gone from the grid, unticked in Customize.
    await t.hover(".dash-cell[data-widget=newcomers]"); await t.click(".dash-cell[data-widget=newcomers] [data-act=dash-hide]");
    await wf5(() => !document.querySelector(".dash-cell[data-widget=newcomers]"));
    await t.click("[data-act=dash-edit]"); if (await t.isChecked("#scrim [data-change=dash-show][data-id=newcomers]")) throw new Error("Customize should show it hidden");
    await t.click("#scrim [data-change=dash-show][data-id=newcomers]"); await t.click("#scrim [data-act=dash-done]");
    await t.waitForSelector(".dash-cell[data-widget=newcomers]");
    // The widths and comparison survived Customize.
    if (!(await t.evaluate(() => document.querySelector(".dash-cell[data-widget=attendance]").style.gridColumn.includes("12")))) throw new Error("Customize shouldn't lose the widths");
    await t.screenshot({ path: join(shots, "dashboard-grid.png") });
    // The wall screen: the grid without the controls.
    await openWhenThere(t, base + "?debug#popout-dashboard", ".pop-dash .dash-grid");
    if (await t.$("[data-dash-handle], .dash-tools")) throw new Error("the wall screen shouldn't show the controls");
  } finally { await t.close(); await page.evaluate((r) => { const S = __app.S, m = S.membership(); m.roleId = r; S.save(); }, was); }
  // A phone keeps one column.
  await page.evaluate(() => { const m = __app.S.membership(); m.roleId = "admin"; }); await goTo("dashboard");
  if (await page.$(".dash-grid")) throw new Error("a phone should keep the one-column dashboard");
  await page.evaluate((r) => { __app.S.membership().roleId = r; __app.S.save(); }, was);
});

await step("offering count: counters, a second counter, and the depositor", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.roles")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  // The primary account holder keeps every permission whatever their role: hand that to someone else for this step.
  const owner = await page.evaluate(() => { const S = __app.S, c = S.church(), was = c.ownerId; if (S.isPrimary()) { c.ownerId = S.members().find((m) => m.userId !== S.me().id).userId; S.save(); S.flush?.(); } return was; });
  const role = (key) => page.evaluate((key) => {
    const S = __app.S, c = S.church();
    if (!c.roles.some((r) => r.id === "counter")) c.roles.push({ id: "counter", name: "Offering counter", rank: 20, perms: { "count.offering": true } }, { id: "depositor", name: "Depositor", rank: 21, perms: { "deposit.offering": true } });
    S.membership().roleId = key; S.save(); S.flush?.();
  }, key);
  await role("counter");
  const d = await tab(1440, 900);
  try {
    await openWhenThere(d, base + "#offering", "[data-act=offer-new]");
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 1500 }).catch(() => null)) await d.click("#scrim [data-act=close-sheet]");
    // A counter gets the count, not the treasurer's giving.
    if (!(await d.$(".side a[href='#offering']")) || (await d.$(".side a[href='#treasurer']"))) throw new Error("a counter's sidebar has Offering count and not Finance");
    await d.click("[data-act=offer-new]"); await d.waitForSelector(".offer-entry [data-first]:focus");
    const id = await d.evaluate(() => location.hash.replace("#offering-", ""));
    // Count the cash by denomination.
    await d.fill("input[name=b20]", "5"); await d.fill("input[name=b1]", "3"); await d.click(".offer-tally h2");
    await d.waitForFunction(() => /^\$103(\.00)?$/.test(document.querySelector("#offer-tally-total")?.textContent || ""));
    // Keyboard first: Tab across the line, Enter adds it and starts the next.
    // Leaving the count for the line entry must not redraw the page under the counter (it once did, on the next tick,
    // losing what they'd typed and putting the cursor back in Name).
    await d.fill("input[name=b1]", "3");   // the same count again: it still starts the count's save
    await d.evaluate(() => { window.__redrawn = 0; new MutationObserver(() => { window.__redrawn++; }).observe(document.querySelector("#app"), { childList: true }); });
    await d.focus(".offer-entry [data-first]"); await d.waitForTimeout(150);
    if (await d.evaluate(() => window.__redrawn)) throw new Error("moving from the cash count to the line entry redrew the page");
    await d.keyboard.type("Dana Whitfield");
    // The name box suggests members. Chrome can show that list again just after Escape, and then a Tab only closes it,
    // so the Tabs start from Env # instead: the order checked is still Env #, Paid by, Check #.
    await d.focus(".offer-entry input[name=envelopeNo]"); await d.keyboard.press("Tab"); await d.keyboard.press("Tab");
    await d.waitForFunction(() => document.activeElement?.name === "checkNo", null, { timeout: 2000 }).catch(async () => { throw new Error(`Tab should reach Check #, not ${await d.evaluate(() => document.activeElement?.name || document.activeElement?.tagName)}`); });
    await d.keyboard.type("1042"); await d.keyboard.press("Tab"); await d.keyboard.type("250"); await d.keyboard.press("Enter");
    await d.waitForSelector(".offer-table td:text('Check 1042')");
    if (!(await d.evaluate(() => document.activeElement?.matches(".offer-entry [data-first]")))) throw new Error("Enter should start the next line");
    await d.keyboard.type("Ana Alvarez"); await d.selectOption(".offer-entry select[name=method]", "cash"); await d.fill(".offer-entry input[name=amount]", "60"); await d.press(".offer-entry input[name=amount]", "Enter");
    await d.waitForSelector(".offer-diff .tag:has-text('counted but not entered')"); if (!/\$43(\.00)? counted/.test(await d.textContent(".offer-diff .tag"))) throw new Error("the difference should be $43");
    await d.click("[data-act=offer-loose]"); await d.waitForSelector(".offer-diff .tag:has-text('Cash matches')");
    await d.screenshot({ path: join(shots, "50o-offering-count.png") });
    await d.click("[data-act=offer-counted]"); await d.waitForSelector(".offer-head .tag:text('Waiting to be verified')");
    if (await d.$("[data-act=offer-verify]")) throw new Error("the counter who counted it can't verify it");
    // A second counter verifies (in the preview, the main tab stands in for them having counted).
    await page.waitForFunction((id) => __app.S.get("batches", id)?.status === "counted", id);
    await page.evaluate((id) => { const S = __app.S, b = S.get("batches", id); b.countedBy = S.members().find((m) => m.userId !== S.me().id).userId; S.save(); S.flush?.(); }, id);
    await d.reload(); await d.waitForSelector("[data-act=offer-verify]"); await d.click("[data-act=offer-verify]");
    await d.waitForSelector(".offer-head .tag:text('Ready to deposit')");
    if (await d.$("form[data-form=offer-deposit]")) throw new Error("counters don't record deposits");
    // The depositor records the deposit.
    await page.waitForFunction((id) => __app.S.get("batches", id)?.status === "verified", id);
    await role("depositor"); await d.reload(); await d.waitForSelector("form[data-form=offer-deposit]");
    if (await d.$("[data-act=offer-new]")) throw new Error("depositors don't start counts");
    await d.fill("form[data-form=offer-deposit] input[name=depositRef]", "DEP-77"); await d.click("form[data-form=offer-deposit] button.btn");
    await d.waitForSelector(".offer-head .tag:text('Deposited')"); await d.waitForSelector(".offer-next:has-text('DEP-77')");
    await page.waitForFunction((id) => __app.S.get("batches", id)?.status === "closed", id);
    const total = await page.evaluate((id) => __app.S.get("batches", id)?.totals?.total, id);
    if (total !== 353) throw new Error(`the batch should total $353 ($250 check, $60 and $43 cash): ${total}`);
  } finally { await d.close(); await role("admin"); await page.evaluate((was) => { const S = __app.S; S.church().ownerId = was; S.save(); S.flush?.(); }, owner); }
});
await step("service plans side by side", async () => {
  if (!(await page.evaluate(() => __app.S.can("services.plan")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await page.evaluate(() => {
    const S = __app.S, seg = (type, title, minutes, extra = {}) => ({ id: Math.random().toString(36).slice(2), type, title, minutes, show: true, notes: "", content: {}, ...extra });
    S.state.services = S.state.services.filter((x) => !x.id.startsWith("pg-"));
    S.state.services.push(
      { id: "pg-a", churchId: S.state.current, title: "Grid A", date: "2030-01-06", time: "10:00", locationId: null, notes: "", segments: [seg("welcome", "Welcome", 3), seg("scripture", "Reading", 4, { content: { ref: "Psalm 23" } }), seg("prayer", "Prayer", 5)],
        assignments: [{ id: "pa1", team: "Worship", position: "Keys", userId: S.me().id, status: "accepted" }] },
      { id: "pg-b", churchId: S.state.current, title: "Grid B", date: "2030-01-13", time: "10:00", locationId: null, notes: "", segments: [seg("welcome", "Welcome", 3)], assignments: [] });
    S.save(); S.flush?.();
  });
  const d = await tab(1440, 900);
  const count = (id) => d.$$eval(`.pg-stack[data-plan="${id}"] .pg-seg`, (x) => x.length), titles = (id) => d.$$eval(`.pg-stack[data-plan="${id}"] .pg-seg b`, (x) => x.map((b) => b.textContent));
  try {
    // M on a plan opens the grid starting at that plan.
    await openWhenThere(d, base + "#service-pg-a", "#sort-list");
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 1500 }).catch(() => null)) await d.click("#scrim [data-act=close-sheet]");
    await d.focus("body"); await d.keyboard.press("m"); await d.waitForSelector('.pg-stack[data-plan="pg-a"]');
    if ((await d.$$eval(".pg-head a", (a) => a[0]?.getAttribute("href"))) !== "#service-pg-a") throw new Error("the grid should start at the plan M was pressed on");
    if (!(await d.$('.pg-stack[data-plan="pg-b"]'))) throw new Error("the next week sits beside it");
    if (!(await d.$(".pg-pos:has-text('Keys')"))) throw new Error("the team shows in rows by position");
    // Drag down to reorder; onto the next week to copy.
    await d.locator('.pg-stack[data-plan="pg-a"] .pg-seg >> nth=0').dragTo(d.locator('.pg-stack[data-plan="pg-a"] .pg-seg >> nth=2'), { targetPosition: { x: 20, y: 30 } });
    await d.waitForFunction(() => document.querySelector('.pg-stack[data-plan="pg-a"] .pg-seg:last-of-type b')?.textContent === "Welcome");
    if ((await titles("pg-a")).join() !== "Reading,Prayer,Welcome") throw new Error(`reorder: ${(await titles("pg-a")).join()}`);
    await d.locator('.pg-stack[data-plan="pg-a"] .pg-seg >> nth=0').dragTo(d.locator('.pg-stack[data-plan="pg-b"] .pg-add'));
    await d.waitForFunction(() => document.querySelectorAll('.pg-stack[data-plan="pg-b"] .pg-seg').length === 2);
    if ((await count("pg-a")) !== 3) throw new Error("copying to another week leaves the original");
    // Right-click: copy to the next service.
    await d.click('.pg-stack[data-plan="pg-a"] .pg-seg >> nth=1', { button: "right" }); await d.click("#ctx .ctx-i:has-text('Copy to the next service')");
    await d.waitForFunction(() => document.querySelectorAll('.pg-stack[data-plan="pg-b"] .pg-seg').length === 3);
    // Click a segment: the editor opens beside the grid.
    await d.click('.pg-stack[data-plan="pg-b"] .pg-seg >> nth=0'); await d.waitForSelector("#scrim.drawer form[data-form=seg-save]");
    if (!(await d.isVisible(".pg"))) throw new Error("the grid stays in view while editing");
    await d.screenshot({ path: join(shots, "50p-plan-grid.png") });
    await d.keyboard.press("Escape");
  } finally {
    await d.close();
    await page.evaluate(() => { const S = __app.S; S.state.services = S.state.services.filter((x) => !x.id.startsWith("pg-")); S.save(); S.flush?.(); });
  }
});
await step("second screen: pop-out slides, notes and dashboard", async () => {
  if (!(await page.evaluate(() => __app.S.can("build.sermons") && __app.S.can("view.reports")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await page.evaluate(() => {
    const S = __app.S, B = (type, x) => ({ id: Math.random().toString(36).slice(2), type, show: type !== "note", notes: "", ...x });
    S.state.docs = S.state.docs.filter((x) => x.id !== "pop-test");
    S.state.docs.push({ id: "pop-test", churchId: S.state.current, kind: "sermon", title: "Pop", passage: "John 3:16", authorId: S.me().id, published: false, updated: new Date().toISOString(),
      blocks: [B("keynote", { text: "Loved" }), B("scripture", { ref: "John 3:16", translation: "BSB", text: "For God so loved the world" }), B("point", { text: "God gives", notes: "Pause here and look up" }), B("note", { text: "Story about a gift" })] });
    S.save(); S.flush?.();
  });
  const d = await tab(1440, 900), pops = [];
  const open = async (label) => { await d.click("[data-act=desk-popout]"); const [p] = await Promise.all([d.context().waitForEvent("page"), d.click(`#ctx .ctx-i:has-text('${label}')`)]); pops.push(p); await p.setViewportSize({ width: 1280, height: 720 }); return p; };
  try {
    await openWhenThere(d, base + "#build-pop-test", ".desk .panes");
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 1500 }).catch(() => null)) await d.click("#scrim [data-act=close-sheet]");
    // Slides: the slide for the block you're on, large, with the next one.
    const slides = await open("Slides"); await slides.waitForSelector(".pop-slides .pop-main .stage .slide");
    await d.click(".ol-item:nth-child(3) .ol-pick"); await slides.waitForSelector(".pop-tools:has-text('Block 3 of 4')");
    // The window's arrow keys move the builder too.
    await slides.keyboard.press("ArrowRight"); await d.waitForSelector(".ol-item:nth-child(4).on");
    await slides.screenshot({ path: join(shots, "50q-popout-slides.png") });
    // Notes: the words and private notes in big type, following the builder and its typing.
    const notes = await open("Notes"); await d.click(".ol-item:nth-child(3) .ol-pick");
    await notes.waitForSelector(".pop-mynotes:has-text('Pause here and look up')");
    await d.fill(".pane[data-pane=editor] textarea[name=text]", "God gives his Son"); await d.waitForSelector(".desk-saved:text('Saved')");
    await notes.waitForSelector(".pop-text:has-text('God gives his Son')");
    await notes.screenshot({ path: join(shots, "50r-popout-notes.png") });
    // Dashboard on a wall screen.
    await d.goto(base + "#dashboard"); await d.waitForSelector("[data-act=pop-open][data-route=popout-dashboard]");
    const [dash] = await Promise.all([d.context().waitForEvent("page"), d.click("[data-act=pop-open][data-route=popout-dashboard]")]); pops.push(dash);
    await dash.setViewportSize({ width: 1920, height: 1080 }); await dash.waitForSelector(".pop-dash .dash-widget");
    if (!(await dash.textContent(".pop-dash-head")).includes("Refreshes every minute")) throw new Error("the wall screen keeps itself up to date");
    await dash.screenshot({ path: join(shots, "50s-popout-dashboard.png") });
  } finally { for (const p of pops) await p.close().catch(() => {}); await d.close(); }
});
await step("game night: host a room, phones join and play all three games with teams", async () => {
  const was = await page.evaluate(() => { const S = __app.S, m = S.membership(), r = m.roleId; m.roleId = "admin"; S.save(); S.flush?.(); return r; });
  const host = await tab(1600, 900), a = await tab(390, 844), b = await tab(390, 844);
  try {
    await openWhenThere(host, base + "?debug#games", "form[data-form=games-open]");
    for (const k of ["who", "fake", "board"]) await host.uncheck(`input[name=g_${k}]`);
    await host.check("form[data-form=games-open] input[name=teams][value='2']");
    await host.click("form[data-form=games-open] button.btn");
    await host.waitForSelector(".gm-lobby .gm-code");
    const code = (await host.textContent(".gm-code")).trim();
    if (!/^[A-Z]{4}$/.test(code)) throw new Error(`a 4-letter code, got ${code}`);
    // Phones join with the code and a name; no account involved.
    const joinGame = async (p, name) => {
      await p.goto(base + "#play-" + code); await p.waitForSelector("form[data-form=play-join]");
      if ((await p.inputValue("form[data-form=play-join] input[name=code]")) !== code) throw new Error("the code from the link fills in");
      await p.fill("form[data-form=play-join] input[name=name]", name); await p.click(".pl-go");
      await p.waitForSelector(`.pl-center h1:has-text("You're in, ${name}!")`);
    };
    await joinGame(a, "Ana"); await joinGame(b, "Ben");
    await host.waitForSelector(".gm-chip:has-text('Ana')"); await host.waitForSelector(".gm-chip:has-text('Ben')");
    // A reload rejoins as the same player.
    await a.reload(); await a.waitForSelector(`.pl-center h1:has-text("You're in, Ana!")`);
    if (await host.locator(".gm-chip").count() !== 2) throw new Error("a reload shouldn't add a second Ana");
    await host.screenshot({ path: join(shots, "99g-game-lobby.png") });
    // The security radio never sits over the big screen or a player's phone.
    for (const p of [host, a]) if (await p.isVisible("#security-radio-dock")) throw new Error("the security radio dock covers a game screen");
    await host.evaluate(() => { __app.game().GH.games.forEach((g) => { g.rounds = 1; }); });
    const space = async () => { await host.keyboard.press("Space"); await host.waitForTimeout(120); };
    // Teams are split evenly at the start.
    await space(); await host.waitForSelector(".gm-at-intro .gm-title:has-text('Bible Quiz')");
    const teams = await host.evaluate(() => Object.values(__app.game().GH.players).map((p) => p.team).sort().join());
    if (teams !== "1,2") throw new Error(`two even teams, got ${teams}`);
    await a.waitForSelector(".pl-center h1:has-text('Bible Quiz')");
    // Bible Quiz: Ana right, Ben wrong. Once everyone answers, the answer shows by itself.
    await space(); await a.waitForSelector(".pl-opts .gm-opt");
    const right = await host.evaluate(() => __app.game().GH.item.answer);
    await a.click(`.pl-opts .gm-opt[data-i="${right}"]`); await b.click(`.pl-opts .gm-opt[data-i="${(right + 1) % 4}"]`);
    await host.waitForSelector(".gm-at-reveal .gm-opt.right");
    await a.waitForSelector(".pl-result.good .pl-points"); await b.waitForSelector(".pl-result.miss");
    await host.screenshot({ path: join(shots, "99h-game-quiz-answer.png") });
    await a.screenshot({ path: join(shots, "99i-game-phone-correct.png") });
    // Name Scramble: Ana misses once then solves it; Ben runs out of tries.
    await space(); await host.waitForSelector(".gm-at-standings"); await space(); await host.waitForSelector(".gm-at-intro .gm-title:has-text('Name Scramble')");
    await space(); await a.waitForSelector("[data-pl-guess]");
    const word = await host.evaluate(() => __app.game().GH.item.word);
    await a.fill("[data-pl-guess]", "WRONG"); await a.press("[data-pl-guess]", "Enter"); await a.waitForSelector(".pl-dim:has-text('Not quite')");
    await a.screenshot({ path: join(shots, "99j-game-phone-scramble.png") });
    await a.fill("[data-pl-guess]", word.toLowerCase()); await a.press("[data-pl-guess]", "Enter"); await a.waitForSelector(".pl-good");
    for (let i = 0; i < 3; i++) { await b.waitForSelector("[data-pl-guess]"); await b.fill("[data-pl-guess]", "NOPE" + "XYZ"[i]); await b.press("[data-pl-guess]", "Enter"); await b.waitForTimeout(150); }
    await host.waitForSelector(".gm-at-reveal .gm-tiles.solved"); await b.waitForSelector(".pl-result.miss");
    // In Order: Ana gets the order right, Ben reverses it.
    await space(); await space(); await host.waitForSelector(".gm-at-intro .gm-title:has-text('In Order')");
    await space(); await a.waitForSelector(".pl-ev");
    const order = await host.evaluate(() => __app.game().GH.item.answer);
    for (const id of order) await a.click(`.pl-ev[data-id="${id}"]`);
    await a.screenshot({ path: join(shots, "99k-game-phone-order.png") });
    await a.click("[data-act=play-order-send]");
    for (const id of [...order].reverse()) await b.click(`.pl-ev[data-id="${id}"]`);
    await b.click("[data-act=play-order-send]");
    await host.waitForSelector(".gm-at-reveal .gm-events.solved"); await a.waitForSelector(".pl-result.good");
    await host.screenshot({ path: join(shots, "99l-game-order-answer.png") });
    // Final scores: Ana wins, and her team leads.
    await space(); await space(); await host.waitForSelector(".gm-at-final .gm-title:has-text('wins!')");
    const top = await host.evaluate(() => __app.game().ghRanked()[0].name);
    if (top !== "Ana") throw new Error(`Ana should win, got ${top}`);
    await a.waitForSelector(".pl-center h1:has-text(\"You're in first!\")");
    await host.screenshot({ path: join(shots, "99m-game-final.png") });
    // Ending the night tells the phones.
    await host.click(".gm-host [data-act=game-end]"); await host.waitForURL(/#games$/);
    await a.waitForSelector(".pl-center h1:has-text('Thanks for playing!')");
    await a.goto(base + "#play-" + code); await a.click("[data-act=play-leave]").catch(() => {});
    await a.waitForSelector("form[data-form=play-join]");
    await a.fill("form[data-form=play-join] input[name=code]", code); await a.fill("form[data-form=play-join] input[name=name]", "Ana"); await a.click(".pl-go");
    await a.waitForSelector("[data-pl-error]:has-text('No game with that code')");
  } finally { for (const p of [host, a, b]) await p.close().catch(() => {}); await page.evaluate((r) => { const S = __app.S; S.membership().roleId = r; S.save(); }, was); }
});
await step("logos are saved as PNG with a plain background removed", async () => {
  const was = await page.evaluate(() => {
    const S = __app.S, m = S.membership(), before = { role: m.roleId, logo: S.church().logo };
    m.roleId = "admin"; S.save(); return before;
  });
  // A JPEG logo: a blue badge with a white center, on a white background. And a photo, which has no plain background.
  const [logoJpg, photoJpg] = await page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, 64, 64);
    g.fillStyle = "#1f4fa0"; g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#fff"; g.beginPath(); g.arc(32, 32, 8, 0, Math.PI * 2); g.fill();
    const logo = c.toDataURL("image/jpeg", 0.95);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { g.fillStyle = `rgb(${(x * 37 + y * 11) % 256},${(x * 7 + y * 53) % 256},${(x * y) % 256})`; g.fillRect(x, y, 1, 1); }
    return [logo, c.toDataURL("image/jpeg", 0.95)];
  });
  const file = (name, d) => ({ name, mimeType: "image/jpeg", buffer: Buffer.from(d.split(",")[1], "base64") });
  // Alpha at a corner, on the badge, and in its white center.
  const alpha = () => page.locator('[data-preview="logo"] img').evaluate(async (img) => {
    await img.decode(); const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"); g.drawImage(img, 0, 0, 64, 64);
    return [[2, 2], [32, 14], [32, 32]].map(([x, y]) => g.getImageData(x, y, 1, 1).data[3] > 128 ? 1 : 0).join("");
  });
  const value = () => page.inputValue('form[data-form="admin-account"] input[name="logo"]');
  // Waits for the preview to show the new picture with the expected pixels. The hidden field changes first and the
  // browser paints the new image a moment later, so a single read on a busy machine can catch it before it's ready.
  const alphaIs = async (want, why) => {
    const t0 = Date.now(); let got = "", first = "";
    while (Date.now() - t0 < 4000) {
      const ready = await page.evaluate(() => { const img = document.querySelector('[data-preview="logo"] img'); return !!img && img.getAttribute("src") === document.querySelector('form[data-form="admin-account"] input[name="logo"]').value; });
      if (ready) { got = await alpha(); first ||= got; if (got === want) return; }
      await page.waitForTimeout(100);
    }
    throw new Error(`${why}: expected ${want}, got ${got || "no preview"} (first read ${first || "none"})`);
  };
  try {
    await page.evaluate(() => __app.render());
    await goTo("admin-account");
    await page.setInputFiles('input[data-field="logo"]', file("Church logo.jpg", logoJpg));
    await page.waitForFunction(() => document.querySelector('form[data-form="admin-account"] input[name="logo"]').value.startsWith("data:image/png"));
    await alphaIs("011", "the white background should be cleared and the white center kept");
    await page.locator('[data-preview="logo"]').screenshot({ path: join(shots, "47l-logo-auto-clear.png") });
    // Undo puts the white background back, still a PNG.
    await page.click('[data-act="logo-undo"][data-field="logo"]');
    await alphaIs("111", "Undo should put the background back"); if (!(await value()).startsWith("data:image/png")) throw new Error("Undo should put the background back as a PNG");
    if (await page.isVisible('[data-act="logo-undo"][data-field="logo"]')) throw new Error("Undo should hide once used");
    // Remove background opens the full sheet; its usual setting also clears inside closed shapes.
    await page.click('[data-act="logo-clean"][data-field="logo"]');
    const sheet = page.locator("#scrim");
    await sheet.locator("[data-logo-result]:not([hidden])").waitFor();
    if (await sheet.locator('input[name="name"]').count()) throw new Error("the logo field's sheet shouldn't ask to name a copy");
    await sheet.getByRole("button", { name: "Use this logo" }).click(); await sheetGone();
    await alphaIs("010", "the sheet's result should be used");
    // A photo keeps its background, but is still a PNG.
    const before = await value(); // read first: the photo can finish before a later read, and the wait would never end
    await page.setInputFiles('input[data-field="logo"]', file("Photo.jpg", photoJpg));
    await page.waitForFunction((v) => document.querySelector('form[data-form="admin-account"] input[name="logo"]').value !== v, before);
    await alphaIs("111", "a photo should be kept whole"); if (!(await value()).startsWith("data:image/png")) throw new Error("a photo should be kept whole, as a PNG");
    if (await page.isVisible('[data-act="logo-undo"][data-field="logo"]')) throw new Error("nothing to undo for a photo");
    // An older JPEG logo becomes a PNG when the details are saved.
    await page.evaluate((d) => { const f = document.querySelector('form[data-form="admin-account"] input[name="logo"]'); f.value = d; }, logoJpg);
    await page.click('form[data-form="admin-account"] button.btn:not([type=button])');
    await page.waitForFunction(() => __app.S.church().logo.startsWith("data:image/png"));
  } finally {
    await page.evaluate((w) => { const S = __app.S; S.membership().roleId = w.role; S.updateChurch({ logo: w.logo }); S.save(); }, was);
  }
});
await step("game night: a church's own questions, drafted from a sermon, played as a set", async () => {
  const was = await page.evaluate(() => { const S = __app.S, m = S.membership(), r = m.roleId; m.roleId = "admin";
    S.state.gameQuestions = (S.state.gameQuestions || []).filter((q) => q.churchId !== S.state.current); S.save(); return r; });
  const host = await tab(1440, 900), a = await tab(390, 844);
  try {
    await openWhenThere(host, base + "?debug#gameqs-quiz", ".seg");
    // By hand: a quiz question.
    await host.click("[data-act=gq-edit]");
    const sheet = host.locator("#scrim");
    await sheet.locator("input[name=q]").fill("Who rolled away the stone?");
    await sheet.locator("input[name=right]").fill("An angel");
    for (const [i, w] of ["Peter", "Mary", "A soldier"].entries()) await sheet.locator(`input[name=wrong${i}]`).fill(w);
    await sheet.locator("input[name=set]").fill("Easter");
    await sheet.locator("button.btn").click(); await sheetGone();
    await host.waitForSelector(".rows .t:has-text('Who rolled away the stone?')");
    // Same answer twice is refused.
    await host.click("[data-act=gq-edit]");
    await sheet.locator("input[name=q]").fill("Dup"); await sheet.locator("input[name=right]").fill("A");
    for (const i of [0, 1, 2]) await sheet.locator(`input[name=wrong${i}]`).fill(i ? `B${i}` : "a");
    await sheet.locator("button.btn").click(); await sheet.locator(".error:has-text('need to be different'), [role=alert]:has-text('need to be different')").first().waitFor();
    await sheet.locator("[data-act=close-sheet]").first().click(); await sheetGone();
    // Drafted from a sermon: the AI's draft is checked before anything is added.
    await host.evaluate(() => { window.__aiStub = async () => ({
      quiz: [{ q: "Where did the lost son go?", right: "A far country", wrong: ["Jerusalem", "Egypt", "Rome"], ref: "Luke 15:13" },
             { q: "Bad one", right: "x", wrong: ["x", "y", "z"], ref: "" }],
      names: [{ word: "Pigs!", hint: "What he fed", ref: "Luke 15:15" }],
      order: [{ title: "Coming home", events: [{ t: "He asks for his share" }, { t: "He spends it all" }, { t: "He feeds pigs" }, { t: "His father runs to him" }] }] }); __app.render(); });
    await host.click("[data-act=gq-ai]");
    await sheet.locator("input[name=passage]").fill("Luke 15:11-32");
    if (await sheet.locator("select[name=sermon]").count()) await sheet.locator("select[name=sermon]").selectOption("");
    await sheet.locator("button.btn").click();
    await sheet.locator("form[data-form=gq-ai-add]").waitFor();
    const items = await sheet.locator(".gq-draft-item").count();
    if (items !== 3) throw new Error(`the draft keeps the 3 good questions and drops the bad one, got ${items}`);
    if ((await sheet.locator("input[name=set]").inputValue()) !== "From Luke 15:11-32") throw new Error("the set is named for the passage");
    await host.screenshot({ path: join(shots, "99n-game-questions-draft.png") });
    await sheet.locator(".gq-draft-item:has-text('Coming home') input").uncheck();
    await sheet.locator("button.btn").click(); await sheetGone();
    await host.waitForSelector(".rows .t:has-text('Where did the lost son go?')");
    const counts = await host.evaluate(() => { const g = __app.S.state.gameQuestions.filter((q) => q.churchId === __app.S.state.current); return g.map((q) => q.game).sort().join(); });
    if (counts !== "quiz,quiz,scramble") throw new Error(`expected two quiz questions and one name, got ${counts}`);
    // A set without In Order questions can't run In Order.
    await host.goto(base + "?debug#games"); await host.waitForSelector("select[name=source]");
    await host.selectOption("select[name=source]", "set:From Luke 15:11-32");
    for (const k of ["who", "fake", "board"]) await host.uncheck(`input[name=g_${k}]`);
    await host.click("form[data-form=games-open] button.btn");
    await host.waitForSelector("form[data-form=games-open] :text('no questions of yours for In Order')");
    // Only the set's quiz: the question is ours.
    for (const k of ["order", "scramble", "who", "fake", "board"]) await host.uncheck(`input[name=g_${k}]`);
    await host.click("form[data-form=games-open] button.btn"); await host.waitForSelector(".gm-lobby .gm-code");
    const code = (await host.textContent(".gm-code")).trim();
    await a.goto(base + "#play-" + code); await a.fill("form[data-form=play-join] input[name=name]", "Cal"); await a.click(".pl-go");
    await host.waitForSelector(".gm-chip:has-text('Cal')");
    await host.keyboard.press("Space"); await host.waitForSelector(".gm-at-intro"); await host.keyboard.press("Space");
    await host.waitForSelector(".gm-q:has-text('Where did the lost son go?')");
    await a.waitForSelector(".pl-q:has-text('Where did the lost son go?')");
    await host.click(".gm-host [data-act=game-end]");
  } finally { for (const p of [host, a]) await p.close().catch(() => {}); await page.evaluate((r) => { const S = __app.S; S.membership().roleId = r; S.save(); }, was); }
});
await step("game night: Who Am I? clue by clue, and Fake Out with fakes and votes", async () => {
  const was = await page.evaluate(() => { const S = __app.S, m = S.membership(), r = m.roleId; m.roleId = "admin"; S.save(); return r; });
  const host = await tab(1600, 900), phones = { Ana: await tab(390, 844), Ben: await tab(390, 844), Cal: await tab(390, 844) };
  const G = (fn, arg) => host.evaluate(fn, arg);
  try {
    await openWhenThere(host, base + "?debug#games", "form[data-form=games-open]");
    for (const k of ["quiz", "scramble", "order", "board"]) await host.uncheck(`input[name=g_${k}]`);
    if (await host.locator("select[name=source]").count()) await host.selectOption("select[name=source]", "builtin");
    await host.click("form[data-form=games-open] button.btn"); await host.waitForSelector(".gm-lobby .gm-code");
    const code = (await host.textContent(".gm-code")).trim();
    for (const [name, p] of Object.entries(phones)) { await p.goto(base + "#play-" + code); await p.fill("form[data-form=play-join] input[name=name]", name); await p.click(".pl-go"); await host.waitForSelector(`.gm-chip:has-text('${name}')`); }
    await G(() => { __app.game().GH.games.forEach((g) => { g.rounds = 1; }); });
    const next = async () => { await host.keyboard.press("Space"); await host.waitForTimeout(150); };
    const { Ana, Ben, Cal } = phones;
    // Who Am I?: one clue, then a second.
    await next(); await host.waitForSelector(".gm-at-intro .gm-title:has-text('Who Am I?')"); await next();
    await Ben.waitForSelector(".pl-clues li");
    if (await Ben.locator(".pl-clues li").count() !== 1) throw new Error("one clue to start");
    await G(() => { __app.game().GH.startedAt -= 8100; });
    await Ben.waitForFunction(() => document.querySelectorAll(".pl-clues li").length === 2);
    await host.waitForFunction(() => document.querySelectorAll(".gm-clues li").length === 2);
    await host.screenshot({ path: join(shots, "99o-game-who.png") });
    const name = await G(() => __app.game().GH.item.name);
    const guess = async (p, g) => { await p.fill("[data-pl-guess]", g); await p.press("[data-pl-guess]", "Enter"); await p.waitForTimeout(150); };
    await guess(Ana, "Nobody"); await Ana.waitForSelector(".pl-dim:has-text('Not quite')"); await guess(Ana, name.toLowerCase());
    await Ana.waitForSelector(".pl-good");
    for (const g of ["X", "Y", "Z"]) { await Ben.waitForSelector("[data-pl-guess]"); await guess(Ben, g); }
    await guess(Cal, name);
    await host.waitForSelector(".gm-at-reveal .gm-q:has-text('" + name + "')");
    const who = await G(() => Object.fromEntries(Object.values(__app.game().GH.players).map((p) => [p.name, p.score])));
    if (who.Ana !== 619 || who.Cal !== 825 || who.Ben !== 0) throw new Error(`Who Am I? scores at the second clue: Ana 619 (one miss), Cal 825, Ben 0; got ${JSON.stringify(who)}`);
    // Fake Out: writing the truth is refused; matching fakes become one choice; you can't vote for your own.
    await next(); await next(); await host.waitForSelector(".gm-at-intro .gm-title:has-text('Fake Out')"); await next();
    await Ana.waitForSelector("form[data-form=play-fake]");
    const answer = await G(() => __app.game().GH.item.answer);
    const fake = async (p, t) => { await p.fill("form[data-form=play-fake] input", t); await p.press("form[data-form=play-fake] input", "Enter"); await p.waitForTimeout(150); };
    await fake(Ana, answer); await Ana.waitForSelector(".pl-good:has-text(\"That's the real answer\")");
    await fake(Ana, "Zebra stripes"); await fake(Ben, "Moon dust"); await fake(Cal, "zebra stripes!");
    await host.waitForSelector(".gm-fakes li");
    if (await host.locator(".gm-fakes li").count() !== 3) throw new Error("two fakes (one written twice) and the truth");
    await host.screenshot({ path: join(shots, "99p-game-fake-vote.png") });
    const ids = await G(() => { const c = __app.game().GH.item.choices; return { truth: c.find((x) => x.truth).id, zebra: c.find((x) => /zebra/i.test(x.t)).id, moon: c.find((x) => /moon/i.test(x.t)).id }; });
    if (!(await Ana.locator(`[data-act=play-fake-vote][data-id="${ids.zebra}"]`).isDisabled())) throw new Error("you can't vote for your own fake");
    await Ana.screenshot({ path: join(shots, "99q-game-phone-fake-vote.png") });
    await Ana.click(`[data-act=play-fake-vote][data-id="${ids.truth}"]`);
    await Ben.click(`[data-act=play-fake-vote][data-id="${ids.zebra}"]`);
    await Cal.click(`[data-act=play-fake-vote][data-id="${ids.moon}"]`);
    await host.waitForSelector(".gm-at-reveal .gm-fakes li.truth");
    if (!(await host.textContent(".gm-fakes")).includes("Ana and Cal's fake")) throw new Error("the reveal names who wrote each fake");
    await Ana.waitForSelector(".pl-big:has-text('You found the truth!')"); await Ana.waitForSelector(".pl-dim:has-text('You fooled 1 player')");
    await host.screenshot({ path: join(shots, "99r-game-fake-reveal.png") });
    const after = await G(() => Object.fromEntries(Object.values(__app.game().GH.players).map((p) => [p.name, p.score])));
    if (after.Ana - who.Ana !== 1500 || after.Cal - who.Cal !== 500 || after.Ben - who.Ben !== 500) throw new Error(`Fake Out: Ana +1500, Cal +500, Ben +500; got ${JSON.stringify(after)}`);
    await host.click(".gm-host [data-act=game-end]");
  } finally { for (const p of [host, ...Object.values(phones)]) await p.close().catch(() => {}); await page.evaluate((r) => { const S = __app.S; S.membership().roleId = r; S.save(); }, was); }
});
await step("game night: Bible Board with picks, buzzing in, a wrong answer and the final wager", async () => {
  const was = await page.evaluate(() => { const S = __app.S, m = S.membership(), r = m.roleId; m.roleId = "admin"; S.save(); return r; });
  const host = await tab(1600, 900), Ana = await tab(390, 844), Ben = await tab(390, 844);
  const G = (fn, arg) => host.evaluate(fn, arg);
  try {
    await openWhenThere(host, base + "?debug#games", "form[data-form=games-open]");
    for (const k of ["quiz", "scramble", "order", "who", "fake"]) await host.uncheck(`input[name=g_${k}]`);
    if (await host.locator("select[name=source]").count()) await host.selectOption("select[name=source]", "builtin");
    await host.selectOption("select[name=r_board]", "3");
    await host.click("form[data-form=games-open] button.btn"); await host.waitForSelector(".gm-lobby .gm-code");
    const code = (await host.textContent(".gm-code")).trim();
    for (const [name, p] of [["Ana", Ana], ["Ben", Ben]]) { await p.goto(base + "#play-" + code); await p.fill("form[data-form=play-join] input[name=name]", name); await p.click(".pl-go"); await host.waitForSelector(`.gm-chip:has-text('${name}')`); }
    const next = async () => { await host.keyboard.press("Space"); await host.waitForTimeout(150); };
    await next(); await host.waitForSelector(".gm-at-intro .gm-title:has-text('Bible Board')"); await next();
    await host.waitForSelector(".bb-grid .bb-tile");
    if (await host.locator(".bb-grid .bb-cat").count() !== 3) throw new Error("three categories");
    // Ana picks; leave two clues in the first category so the test is short.
    const ids = await G(() => { const { GH, ghUpdate } = __app.game(), byName = Object.fromEntries(Object.entries(GH.players).map(([id, p]) => [p.name, id]));
      GH.board.picker = byName.Ana; GH.board.cats.forEach((c, ci) => c.clues.forEach((x, i) => { x.used = !(ci === 0 && i < 2); })); ghUpdate(); return byName; });
    await host.screenshot({ path: join(shots, "99s-board-pick.png") });
    await Ben.waitForSelector(".pl-center .pl-q:has-text('Ana is picking')");
    await Ana.waitForSelector(".pl-q:has-text('Your pick!')");
    await Ana.click('[data-act=play-board-pick][data-c="0"][data-i="0"]');
    // Ben buzzes first and answers wrong: he loses 200 and is locked out. Ana buzzes and gets it.
    await Ben.waitForSelector(".bb-buzz"); await Ana.waitForSelector(".bb-buzz");
    await Ben.screenshot({ path: join(shots, "99t-board-phone-buzz.png") });
    // (Only Ben buzzes here: each phone times its own reaction, so which of two taps is "first" isn't the test's to decide.
    // The fastest reaction winning over the first to arrive is checked on the next clue.)
    await Ben.click(".bb-buzz");
    await Ben.waitForSelector("[data-act=play-board-choose]"); await Ana.waitForSelector(".pl-wait:has-text('Ben is answering')");
    const right = await G(() => { const { GH } = __app.game(); return GH.board.cats[0].clues[0].answer; });
    await Ben.click(`[data-act=play-board-choose][data-i="${(right + 1) % 4}"]`);
    await Ben.waitForSelector(".pl-wait:has-text('Not this time')");
    await Ana.waitForSelector(".bb-buzz:not([disabled])"); await Ana.click(".bb-buzz");
    await Ana.waitForSelector("[data-act=play-board-choose]"); await Ana.click(`[data-act=play-board-choose][data-i="${right}"]`);
    await host.waitForSelector(".gm-at-reveal .bb-status.good:has-text('Ana +200')");
    await Ana.waitForSelector(".pl-points:has-text('+200')"); await Ben.waitForSelector(".pl-points:has-text('−200')");
    // Back to the board: Ana picks again (she answered right). Nobody buzzes; the host shows the answer.
    await next(); await Ana.waitForSelector(".pl-q:has-text('Your pick!')");
    await Ana.click('[data-act=play-board-pick][data-c="0"][data-i="1"]'); await host.waitForSelector(".bb-status.buzz");
    // A slow reaction that arrives first loses to a faster one that arrives a moment later.
    await G((ids) => { const { ghHeard, ghKey } = __app.game(), k = ghKey();
      ghHeard("answer", { pid: ids.Ben, key: k, value: { type: "buzz", ms: 900 } }); setTimeout(() => ghHeard("answer", { pid: ids.Ana, key: k, value: { type: "buzz", ms: 300 } }), 150); }, ids);
    await Ana.waitForSelector("[data-act=play-board-choose]"); await Ben.waitForSelector(".pl-wait:has-text('Ana is answering')");
    const right2 = await G(() => __app.game().GH.board.cats[0].clues[1].answer);
    await Ana.click(`[data-act=play-board-choose][data-i="${(right2 + 1) % 4}"]`);
    // Ana missed (−400). Nobody else buzzes; the host shows the answer.
    await host.waitForSelector(".bb-status.buzz"); await next();
    await host.waitForSelector(".gm-at-reveal .bb-status:has-text('Nobody got it')");
    // The board is clear: the final round. Wagers in private, then the clue.
    await next(); await host.waitForSelector(".gm-title:has-text('')"); await Ana.waitForSelector("form[data-form=play-wager]");
    if ((await Ana.getAttribute("form[data-form=play-wager] input[name=n]", "max")) !== "1000") throw new Error("anyone can wager up to 1,000");
    await Ana.fill("form[data-form=play-wager] input[name=n]", "200"); await Ana.click("form[data-form=play-wager] button");
    await Ben.fill("form[data-form=play-wager] input[name=n]", "1000"); await Ben.click("form[data-form=play-wager] button");
    await Ana.waitForSelector("[data-act=play-board-final]");
    const fr = await G(() => __app.game().GH.board.final.answer);
    await Ana.click(`[data-act=play-board-final][data-i="${fr}"]`); await Ben.click(`[data-act=play-board-final][data-i="${(fr + 1) % 4}"]`);
    await host.waitForSelector(".gm-at-reveal .gm-board li:has-text('Ana')");
    await host.screenshot({ path: join(shots, "99u-board-final.png") });
    const scores = await G(() => Object.fromEntries(Object.values(__app.game().GH.players).map((p) => [p.name, p.score])));
    if (scores.Ana !== 0 || scores.Ben !== -1200) throw new Error(`Ana 200 - 400 + 200 wager = 0, Ben -200 - 1000 wager = -1200; got ${JSON.stringify(scores)}`);
    await next(); await host.waitForSelector(".gm-at-standings");
    await host.click(".gm-host [data-act=game-end]");
  } finally { for (const p of [host, Ana, Ben]) await p.close().catch(() => {}); await page.evaluate((r) => { const S = __app.S; S.membership().roleId = r; S.save(); }, was); }
});
await step("game night planner: games in order, a repeat, difficulty, a schedule, and opening the room from the plan", async () => {
  const was = await page.evaluate(() => { const S = __app.S, m = S.membership(), r = m.roleId; m.roleId = "admin";
    S.state.gameNights = (S.state.gameNights || []).filter((n) => n.churchId !== S.state.current); S.save(); return r; });
  const host = await tab(1440, 900);
  const opts = (sel) => host.locator(sel);
  try {
    await openWhenThere(host, base + "?debug#games", "[data-act=gp-new]");
    await host.click("[data-act=gp-new]"); await host.waitForSelector(".gp-game");
    const id = await host.evaluate(() => location.hash.replace("#gameplan-", ""));
    // The night: a date, 7 PM, Easy.
    await host.fill("input[data-field=date]", "2026-12-04"); await host.dispatchEvent("input[data-field=date]", "change");
    await host.fill("input[data-field=time]", "19:00"); await host.dispatchEvent("input[data-field=time]", "change");
    await host.selectOption(".gp-details select[data-field=level]", "easy");
    await host.waitForSelector(".gp-levelhelp:has-text('What most churchgoers know')");
    // Games: Bible Quiz (already there), Name Scramble, Bible Quiz again, Bible Board.
    for (const k of ["scramble", "quiz", "board"]) await host.click(`[data-act=gp-add][data-kind=${k}]`);
    await host.waitForFunction(() => document.querySelectorAll(".gp-game").length === 4);
    // The second quiz is Hard, three rounds.
    const q2 = await host.evaluate(() => __app.S.state.gameNights.at(-1).games[2].id);
    await host.selectOption(`select[data-gid="${q2}"][data-field=level]`, "hard");
    await host.selectOption(`select[data-gid="${q2}"][data-field=rounds]`, "3");
    // Bible Board moves to the top; Name Scramble comes out.
    const board = await host.evaluate(() => __app.S.state.gameNights.at(-1).games[3].id);
    for (let i = 0; i < 3; i++) await host.click(`[data-act=gp-move][data-gid="${board}"][data-dir="-1"]`);
    const scramble = await host.evaluate(() => __app.S.state.gameNights.at(-1).games.find((g) => g.kind === "scramble").id);
    await host.click(`[data-act=gp-remove][data-gid="${scramble}"]`);
    const names = await host.$$eval(".gp-name b", (b) => b.map((x) => x.textContent));
    if (names.join() !== "Bible Board,Bible Quiz,Bible Quiz") throw new Error(`order: ${names.join()}`);
    if (!(await host.textContent(".gp-game:first-child .gp-name small")).includes("7:00")) throw new Error("the first game starts at 7:00");
    await host.screenshot({ path: join(shots, "99v-game-planner.png"), fullPage: true });
    // It's saved: a reload shows the same plan, and Game night lists it.
    await host.reload(); await host.waitForSelector(".gp-game");
    if (await host.locator(".gp-game").count() !== 3) throw new Error("the plan is saved");
    await host.goto(base + "?debug#games"); await host.waitForSelector(`[data-act=gp-open][data-id="${id}"]`);
    if (!(await host.textContent(".sec:has-text('Planned game nights')")).includes("Fri, Dec 4")) throw new Error("the plan's date shows in the list");
    // Open the room from the plan: the games in order, each at its level, with questions at that level.
    await host.click(`[data-act=gp-open][data-id="${id}"]`); await host.waitForSelector(".gm-lobby .gm-code");
    const games = await host.evaluate(() => __app.game().GH.games.map((g) => ({ kind: g.kind, level: g.level, rounds: g.rounds, tags: [...new Set(g.bank.map((b) => b[2]))].sort().join("") })));
    if (games.map((g) => `${g.kind}:${g.level}:${g.rounds}`).join() !== "board:easy:5,quiz:easy:5,quiz:hard:3") throw new Error(`games: ${JSON.stringify(games)}`);
    if (games[1].tags !== "ek" || games[2].tags !== "hm") throw new Error(`Easy draws kids and easy questions, Hard medium and hard: ${JSON.stringify(games)}`);
    await host.click(".gm-host [data-act=game-end]");
  } finally { await host.close().catch(() => {}); await page.evaluate((r) => { const S = __app.S; S.membership().roleId = r; S.save(); }, was); }
});
await step("game night is easy to find: Ministry tools' Builders, the sidebar, Home and search", async () => {
  const was = await page.evaluate(() => { const S = __app.S, m = S.membership(), r = m.roleId; m.roleId = "admin"; S.save(); return r; });
  const d = await tab(1440, 900);
  try {
    // Ministry tools, under Builders.
    await openWhenThere(d, base + "?debug#ministry", ".sec");
    const builders = d.locator(".sec:has(.sec-head:text-is('Builders'))");
    await builders.locator("a.row[href='#games']:has-text('Game night builder')").waitFor();
    await d.screenshot({ path: join(shots, "99za-ministry-builders.png") });
    // The desktop sidebar, with the builders.
    await d.locator(".side a.side-link[href='#games']").waitFor();
    await d.click(".side a.side-link[href='#games']"); await d.waitForSelector("[data-act=gp-new]");
    if (!(await d.getAttribute(".side a.side-link[href='#games']", "aria-current"))) throw new Error("the sidebar marks Game night as the current page");
    // A church saved before game night existed has no list of plans yet: planning one still works (this failed before).
    await page.evaluate(() => { delete __app.S.state.gameNights; delete __app.S.state.gameQuestions; __app.S.save(); __app.S.flush?.(); });
    await d.reload(); await d.waitForSelector("[data-act=gp-new]");
    // Search: "plan a game" starts a plan.
    await d.keyboard.press("Control+k"); await d.waitForSelector("#cmdk input:focus"); await d.keyboard.type("plan a game");
    await d.waitForSelector("#cmdk [data-cmd][aria-selected=true]:has-text('Plan a game night')");
    await d.keyboard.press("Enter");
    await d.waitForSelector(".gp-game");
    // Home's shortcuts, for everyone at the church.
    await page.evaluate(() => { __app.S.membership().roleId = "member"; __app.S.save(); __app.S.flush?.(); }); // saved now, before the other tab loads
    await d.goto(base + "?debug#home"); await d.waitForSelector(".quick");
    await d.waitForFunction(() => __app.S.membership()?.roleId === "member"); await d.evaluate(() => __app.render());
    await d.waitForSelector(".quick a[href='#games'], .quick [data-act=quick-more]");
    if (!(await d.locator(".quick a[href='#games']").count())) { await d.click("[data-act=quick-more]"); await d.waitForSelector("#scrim .quick a[href='#games']"); await d.click("#scrim [data-act=close-sheet]"); }
    // Ministry tools shows the builder exactly when the role can host (the member role may have been given it earlier).
    await d.goto(base + "?debug#ministry"); await d.waitForFunction(() => __app.S.membership()?.roleId === "member"); await d.evaluate(() => __app.render());
    const canHost = await d.evaluate(() => __app.S.can("host.games") && location.hash === "#ministry");
    if (canHost !== !!(await d.locator("a.row[href='#games']").count())) throw new Error("the Game night builder shows only to people who can host");
  } finally { await d.close(); await page.evaluate((r) => { const S = __app.S; S.membership().roleId = r; S.save(); }, was); }
});
await step("game night review: prepare, flag with notes, fix, replace, edit, approve, print, and play the approved questions", async () => {
  const was = await page.evaluate(() => { const S = __app.S, m = S.membership(), r = m.roleId; m.roleId = "admin";
    S.state.gameNights = (S.state.gameNights || []).filter((n) => n.churchId !== S.state.current); S.save(); return r; });
  const host = await tab(1440, 900);
  const plan = () => host.evaluate(() => __app.S.state.gameNights.at(-1));
  try {
    await openWhenThere(host, base + "?debug#games", "[data-act=gp-new]");
    await host.click("[data-act=gp-new]"); await host.waitForSelector(".gp-game");
    const quiz = (await plan()).games[0].id;
    await host.selectOption(`select[data-gid="${quiz}"][data-field=rounds]`, "3");
    await host.click("[data-act=gp-add][data-kind=scramble]");
    const scr = (await plan()).games[1].id;
    await host.selectOption(`select[data-gid="${scr}"][data-field=rounds]`, "3");
    // Prepare: each game gets its questions, at its level, to review.
    await host.click("[data-act=gp-prepare-all]");
    await host.waitForFunction(() => __app.S.state.gameNights.at(-1).games.every((g) => g.items?.length === 3));
    await host.click(`[data-act=gp-show][data-gid="${quiz}"]`); await host.waitForSelector(".gp-item");
    // Approve the first; flag the second to reword (with a note) and the third for a new one.
    await host.click(`[data-act=gp-approve][data-gid="${quiz}"][data-i="0"]`);
    await host.click(`[data-act=gp-flag][data-gid="${quiz}"][data-i="1"]`);
    await host.check(".gp-flagform input[name=what][value=reword]");
    await host.click(".gp-flagform button.btn:not(.ghost)"); await host.waitForSelector(".gp-flagform .error, .gp-flagform [role=alert]");
    await host.fill(".gp-flagform textarea", "Make the wording shorter for the kids table"); await host.click(".gp-flagform button.btn:not(.ghost)");
    await host.waitForSelector(".gp-item.flagged .gp-flagnote:has-text('Make the wording shorter')");
    await host.click(`[data-act=gp-flag][data-gid="${quiz}"][data-i="2"]`);
    await host.check(".gp-flagform input[name=what][value=replace]"); await host.click(".gp-flagform button.btn:not(.ghost)");
    await host.waitForFunction(() => document.querySelectorAll(".gp-item.flagged").length === 2);
    await host.screenshot({ path: join(shots, "99w-game-review-flags.png"), fullPage: true });
    // Not yet: the room waits until every prepared question is approved.
    await host.click(".gp-sum [data-act=gp-open]"); await host.waitForSelector("#toast:has-text('Approve every prepared question first')");
    // Fix: the note goes to the drafting AI; the replacement is a new pick.
    const before = await plan();
    await host.evaluate(() => { window.__aiStub = async (prompt) => { window.__fixPrompt = prompt; return { q: "Who got shorter wording?", right: "The kids", wrong: ["The adults", "The host", "Nobody"], ref: "Mark 10:14", change: "Shortened the wording." }; }; __app.render(); });
    await host.click(`[data-act=gp-fix][data-gid="${quiz}"]`);
    await host.waitForSelector(".gp-change:has-text('Shortened the wording.')");
    const prompt = await host.evaluate(() => window.__fixPrompt);
    if (!prompt.includes("Make the wording shorter for the kids table") || !prompt.includes("Reword it")) throw new Error("the host's note and the kind of fix go to the AI");
    const after = await plan();
    if (after.games[0].items[2].key === before.games[0].items[2].key) throw new Error("a replacement is a different question");
    if (after.games[0].items.some((i) => i.flag)) throw new Error("no flags left after fixing");
    await host.click(`[data-act=gp-approve-all][data-gid="${quiz}"]`);
    // Edit by hand: saved and approved.
    await host.click(`[data-act=gp-show][data-gid="${scr}"]`);
    await host.click(`[data-act=gp-item-edit][data-gid="${scr}"][data-i="0"]`);
    await host.fill("#scrim input[name=hint]", "A clue written by hand"); await host.click("#scrim button.btn"); await sheetGone();
    await host.click(`[data-act=gp-approve-all][data-gid="${scr}"]`);
    await host.waitForFunction(() => document.querySelectorAll(".gp-status.ready").length === 2);
    // Print: the itinerary, how to play, and the answer key matching the question sheet's letters.
    const out = await host.evaluate(() => { const g = __app.game(), p = __app.S.state.gameNights.at(-1), it = p.games[0].items[1];
      const sheet = g.gpPrintItem("quiz", it);
      return { html: g.gpPrintHtml(p, { questions: "separate" }), onlyQ: g.gpPrintHtml(p, { itinerary: false, howto: false, questions: "questions" }), a: String(sheet.a.join ? sheet.a.join("") : sheet.a), q: String(sheet.q.join ? sheet.q.join("") : sheet.q) }; });
    if (!/Itinerary/.test(out.html) || !/How to play/.test(out.html) || !/Answer key/.test(out.html)) throw new Error("the outline has its sections");
    if (!out.html.includes("Who got shorter wording?") || !out.html.includes("A clue written by hand")) throw new Error("the outline prints the fixed and edited questions");
    if (out.onlyQ.includes("Answer key") || out.onlyQ.includes("Answer:") || out.onlyQ.includes("Itinerary")) throw new Error("questions only has no answers and no itinerary");
    // The key's letter is where the right answer sits on the question sheet.
    const opts = [...out.q.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]), letter = out.a.trim()[0];
    if (opts["ABCD".indexOf(letter)] !== "The kids") throw new Error(`the answer key's letter matches the sheet: ${letter} in ${opts.join(" | ")}`);
    { const pv = await host.context().newPage(); await pv.setViewportSize({ width: 820, height: 1100 });
      await pv.setContent(`<!DOCTYPE html><body style="font:12pt/1.45 system-ui;margin:24px">${out.html}</body>`); await pv.screenshot({ path: join(shots, "99x-game-outline-print.png"), fullPage: true }); await pv.close(); }
    await host.click(".gp-sum [data-act=gp-print]"); await host.waitForSelector("#scrim form[data-form=gp-print]");
    if (!(await host.isChecked("#scrim input[name=questions][value=separate]"))) throw new Error("with prepared questions, the outline prints them on separate pages by default");
    await host.click("#scrim button.btn"); await sheetGone();
    // On the night: exactly the approved questions, in order.
    await host.click(".gp-sum [data-act=gp-open]"); await host.waitForSelector(".gm-lobby .gm-code");
    const a = await tab(390, 844); const code = (await host.textContent(".gm-code")).trim();
    await a.goto(base + "#play-" + code); await a.fill("form[data-form=play-join] input[name=name]", "Pat"); await a.click(".pl-go");
    await host.waitForSelector(".gm-chip:has-text('Pat')");
    const first = (await plan()).games[0].items[0].t[0];
    await host.keyboard.press("Space"); await host.waitForSelector(".gm-at-intro"); await host.keyboard.press("Space");
    await host.waitForSelector(".gm-q"); if ((await host.textContent(".gm-q")).trim() !== first) throw new Error("the first approved question plays first");
    await host.click(".gm-host [data-act=game-end]"); await a.close();
  } finally { await host.close().catch(() => {}); await page.evaluate((r) => { const S = __app.S; S.membership().roleId = r; S.save(); }, was); }
});
await step("game night from Veritas Logos: topics for the night and a game, generate, replace, credits", async () => {
  const was = await page.evaluate(() => { const S = __app.S, m = S.membership(), r = m.roleId; m.roleId = "admin";
    S.state.gameNights = (S.state.gameNights || []).filter((n) => n.churchId !== S.state.current); S.save(); return r; });
  const host = await tab(1440, 900);
  const plan = () => host.evaluate(() => __app.S.state.gameNights.at(-1));
  try {
    await openWhenThere(host, base + "?debug#games", "[data-act=gp-new]");
    // Stand-ins for the veritas server function and the drafting AI, recording what they're asked.
    await host.evaluate(() => {
      window.__vsCalls = []; window.__aiPrompts = [];
      window.__veritasStub = async (b) => { window.__vsCalls.push(b);
        if (b.action === "search") return { results: b.type === "people" && /mos/i.test(b.q) ? [{ id: "moses-1", name: "Moses", note: "Led Israel out of Egypt" }] : [] };
        const own = (b.picks || []).some((p) => p.type === "scriptures");
        return { cards: own ? [{ type: "scriptures", id: "Acts 2:1-13", title: "Acts 2:1-13", text: "Acts 2:1-13 (BSB): When the day of Pentecost came…", refs: ["Acts 2:1-13"] }]
          : [{ type: "people", id: "moses-1", title: "Moses", text: "Moses led Israel out of Egypt and received the law at Sinai.", refs: ["Exodus 3:10"] }],
          credits: [own ? "Scripture: the Berean Standard Bible (public domain)" : "People: TIPNR by STEPBible.org (CC BY 4.0)"] }; };
      let n = 0;
      window.__aiStub = async (prompt) => { window.__aiPrompts.push(prompt); const count = +prompt.match(/Write (\d+)/)[1];
        if (/game night: Who Am I\?/.test(prompt)) return { items: Array.from({ length: count }, (_, i) => ({ name: "Peter", also: ["Simon"], clues: ["I was a fisherman.", "I preached at Pentecost.", "Three thousand believed.", "I quoted Joel.", `I stood with the eleven ${i}.`], ref: "Acts 2:14", source: "Acts 2:1-13", level: "easy" })) };
        return { items: [...Array.from({ length: count }, () => ({ q: `Who led Israel out of Egypt (${++n})?`, right: "Moses", wrong: ["Aaron", "Joshua", "Caleb"], ref: "Exodus 3:10", source: "Moses", level: "easy" })), { q: "", right: "x", wrong: [] }] }; };
    });
    await host.click("[data-act=gp-new]"); await host.waitForSelector(".gp-game");
    const quiz = (await plan()).games[0].id;
    await host.selectOption(`select[data-gid="${quiz}"][data-field=rounds]`, "3");
    await host.selectOption(`select[data-gid="${quiz}"][data-field=source]`, "veritas");
    // The night's topics: every source to start; leave out Topics; add Moses.
    await host.waitForSelector(".vs-night");
    if (!(await host.isChecked(".vs-night input[data-change=vs-all]"))) throw new Error("all sources to start");
    await host.uncheck('.vs-night input[data-change=vs-source][data-k="topics"]');
    await host.click(".vs-night [data-act=vs-find]"); await host.fill(".vs-find input[type=search]", "mos");
    await host.click(".vs-result:has-text('Moses')"); await host.waitForSelector(".vs-night .vs-chip:has-text('Moses')");
    // Who Am I? with its own topic: Acts 2.
    await host.click("[data-act=gp-add][data-kind=who]");
    const who = (await plan()).games[1].id;
    await host.selectOption(`select[data-gid="${who}"][data-field=rounds]`, "3");
    await host.selectOption(`select[data-gid="${who}"][data-field=source]`, "veritas");
    await host.check(`input[name="vs-mode-${who}"][value=own]`);
    await host.click(`.vs-picker[data-scope="${who}"] [data-act=vs-find]`);
    await host.selectOption(".vs-find select", "scriptures"); await host.fill(".vs-refform input[name=ref]", "Acts 2:1-13"); await host.click(".vs-refform button");
    await host.waitForSelector(`.vs-picker[data-scope="${who}"] .vs-chip:has-text('Acts 2:1-13')`);
    await host.screenshot({ path: join(shots, "99y-game-veritas-topics.png"), fullPage: true });
    // Generate both: the night's topics for the quiz, the game's own for Who Am I?.
    await host.click("[data-act=gp-prepare-all]");
    await host.waitForFunction(() => __app.S.state.gameNights.at(-1).games.every((g) => g.items?.length === 3));
    const calls = await host.evaluate(() => window.__vsCalls.filter((c) => c.action === "material"));
    const qc = calls.find((c) => c.picks.some((p) => p.id === "moses-1")), wc = calls.find((c) => c.picks.some((p) => p.id === "Acts 2:1-13"));
    if (!qc || qc.sources.includes("topics") || !qc.sources.includes("people")) throw new Error(`the quiz uses the night's topics: ${JSON.stringify(qc)}`);
    if (!wc || wc.picks.some((p) => p.id === "moses-1")) throw new Error(`Who Am I? uses only its own topics: ${JSON.stringify(wc)}`);
    const prompt = await host.evaluate(() => window.__aiPrompts[0]);
    if (!prompt.includes("Moses led Israel out of Egypt") || !prompt.includes("Use only facts the source cards below state")) throw new Error("the AI writes from the Veritas cards");
    const p1 = await plan();
    if (p1.games[0].items.some((i) => !i.from) || !p1.credits.some((c) => /TIPNR/.test(c)) || !p1.credits.some((c) => /Berean/.test(c))) throw new Error("questions name their source; the plan keeps the credits");
    await host.click(`[data-act=gp-show][data-gid="${quiz}"]`); await host.waitForSelector(".gp-from:has-text('From Veritas Logos: Moses')");
    // A replacement is generated from the same topics, avoiding the questions already there.
    await host.click(`[data-act=gp-flag][data-gid="${quiz}"][data-i="1"]`);
    await host.check(".gp-flagform input[name=what][value=replace]"); await host.click(".gp-flagform button.btn:not(.ghost)");
    const oldKey = (await plan()).games[0].items[1].key;
    await host.click(`[data-act=gp-fix][data-gid="${quiz}"]`); await host.waitForSelector(".gp-change:has-text('A new question from the same topics.')");
    if ((await plan()).games[0].items[1].key === oldKey) throw new Error("the flagged one was replaced");
    if (!(await host.evaluate(() => window.__aiPrompts.at(-1))).includes("Don't use these again")) throw new Error("a replacement avoids the ones already there");
    await host.screenshot({ path: join(shots, "99z-game-veritas-review.png"), fullPage: true });
    for (const g of [quiz, who]) await host.click(`[data-act=gp-approve-all][data-gid="${g}"]`);
    // The credits go on the printout and the big screen.
    const printed = await host.evaluate(() => __app.game().gpPrintHtml(__app.S.state.gameNights.at(-1), { questions: "both" }));
    if (!printed.includes("Questions drawn from Veritas Logos") || !printed.includes("TIPNR")) throw new Error("the printout credits Veritas Logos' data");
    await host.click(".gp-sum [data-act=gp-open]"); await host.waitForSelector(".gm-lobby .gm-credit:has-text('TIPNR')");
    await host.click(".gm-host [data-act=game-end]");
  } finally { await host.close().catch(() => {}); await page.evaluate((r) => { const S = __app.S; S.membership().roleId = r; S.save(); }, was); }
});
await step("how-to guides: from Help, by search, and from the pages they describe", async () => {
  const was = await page.evaluate(() => { const S = __app.S, m = S.membership(), r = m.roleId; m.roleId = "admin"; S.save(); S.flush?.(); return r; });
  const d = await tab(1440, 900);
  try {
    await openWhenThere(d, base + "?debug#help", "a.row[href='#guides']");
    await d.click("a.row[href='#guides']"); await d.waitForSelector(".sec .rows a.row[href='#guide-games']");
    const n = await d.locator(".rows a.row[href^='#guide-']").count();
    if (n < 8) throw new Error(`the guides list: ${n}`);
    await d.screenshot({ path: join(shots, "98z-guides.png") });
    // A guide: who it's for, its steps, and links to the pages it talks about.
    await d.click("a.row[href='#guide-games']"); await d.waitForSelector(".guide-who:has-text('For:')");
    if (await d.locator(".guide-steps li").count() < 8) throw new Error("the game night guide has its steps");
    await d.screenshot({ path: join(shots, "98z-guide-games.png"), fullPage: true });
    await d.click(".guide-open a[href='#games']"); await d.waitForSelector("[data-act=gp-new]");
    // Game night links back to its guide.
    await d.click(".guide-bar a[href='#guide-games']"); await d.waitForSelector(".guide-summary");
    // Search: "guide offering".
    await d.keyboard.press("Control+k"); await d.waitForSelector("#cmdk input:focus"); await d.keyboard.type("guide offering");
    await d.waitForSelector("#cmdk [data-cmd][aria-selected=true]:has-text('Counting the offering')"); await d.keyboard.press("Enter");
    await d.waitForSelector(".guide h2:has-text('Verifying')");
    // The shortcut sheet points to the computer guide.
    await d.keyboard.press("?"); await d.waitForSelector("#scrim a[href='#guide-computer']");
  } finally { await d.close(); await page.evaluate((r) => { const S = __app.S; S.membership().roleId = r; S.save(); }, was); }
});
await step("builders' Study pane: Veritas people and places in the passage, cards, Insert, notes and search", async () => {
  if (!(await page.evaluate(() => __app.S.can("build.sermons")))) { await page.evaluate(() => { __app.S.membership().roleId = "admin"; __app.S.save(); }); }
  await page.evaluate(() => {
    const S = __app.S, B = (type, x) => ({ id: Math.random().toString(36).slice(2), type, show: type !== "note", notes: "", ...x });
    S.state.docs = S.state.docs.filter((x) => x.id !== "vt-test");
    S.state.docs.push({ id: "vt-test", churchId: S.state.current, kind: "sermon", title: "The burning bush", passage: "Exodus 3:1-10", authorId: S.me().id, published: false, updated: new Date().toISOString(),
      blocks: [B("keynote", { text: "Holy ground" }), B("scripture", { ref: "Exodus 3:1-10", translation: "BSB", text: "Now Moses was tending the flock of his father-in-law Jethro" })] });
    S.save(); S.flush?.();
  });
  const d = await tab(1440, 900);
  try {
    await d.goto(base + "?debug#home"); await d.waitForSelector("#app");
    await d.evaluate(() => { window.__vtCalls = [];
      window.__veritasStub = async (b) => { window.__vtCalls.push(b);
        if (b.action === "passage") return { people: [{ id: "moses-1", name: "Moses", note: "Led Israel out of Egypt" }, { id: "jethro-1", name: "Jethro", note: "Priest of Midian" }], places: [{ id: "horeb", name: "Horeb", note: "mountain" }] };
        if (b.action === "search") return { results: /hor/i.test(b.q) ? [{ id: "horeb", name: "Horeb", note: "mountain, 17 verses" }] : [] };
        if (b.action === "card") return b.id === "moses-1" ? { card: { type: "people", id: "moses-1", title: "Moses", text: "Moses led Israel out of Egypt and received the law at Sinai.", refs: ["Exodus 3:10", "Exodus 20:1-17"] }, credits: ["People: TIPNR by STEPBible.org (CC BY 4.0)"] }
          : { card: { type: "places", id: "horeb", title: "Horeb", text: "Horeb, the mountain of God.", refs: ["Exodus 3:1"] }, credits: ["Places: OpenBible.info (CC BY 4.0)"] };
      }; });
    await d.evaluate(() => { location.hash = "#build-vt-test"; }); await d.waitForSelector(".desk .panes");
    if (await d.waitForSelector("#scrim [data-act=close-sheet]", { timeout: 1500 }).catch(() => null)) await d.click("#scrim [data-act=close-sheet]");
    await d.click(".ol-item:nth-child(2) .ol-pick");
    // Two tabs: Veritas, inside the app, and the whole Veritas site.
    await d.waitForSelector("[data-act=desk-tab][data-tab=vsite]");
    await d.click("[data-act=desk-tab][data-tab=veritas]");
    await d.waitForSelector(".vtn-chip:has-text('Moses')"); await d.waitForSelector(".vtn-chip:has-text('Horeb')");
    if (!(await d.evaluate(() => window.__vtCalls.some((c) => c.action === "passage" && c.ref === "Exodus 3:1-10")))) throw new Error("the tab asks what the passage names");
    await d.screenshot({ path: join(shots, "49z-study-veritas-passage.png") });
    // A person's card: Insert a passage, then add the card as a private note and as text.
    await d.click(".vtn-chip:has-text('Moses')"); await d.waitForSelector(".vtn-card h3:has-text('Moses')");
    await d.screenshot({ path: join(shots, "49z-study-veritas-card.png") });
    const count = () => d.evaluate(() => __app.S.get("docs", "vt-test").blocks.map((b) => b.type).join());
    const before = await count();
    await d.click(".vtn-ref:has-text('Exodus 3:10') [data-act=desk-insert]"); await d.waitForFunction((n) => __app.S.get("docs", "vt-test").blocks.length === n + 1, before.split(",").length);
    await d.click("[data-act=vtn-add][data-as=note]"); await d.click("[data-act=vtn-add][data-as=text]");
    await d.waitForFunction(() => __app.S.get("docs", "vt-test").blocks.length === 5);
    const blocks = await d.evaluate(() => __app.S.get("docs", "vt-test").blocks.map((b) => ({ type: b.type, ref: b.ref, show: b.show, text: b.text, title: b.title })));
    if (blocks[2].type !== "scripture" || blocks[2].ref !== "Exodus 3:10") throw new Error(`Insert adds the passage below the selected block: ${JSON.stringify(blocks[2])}`);
    const note = blocks.find((b) => b.type === "note"), text = blocks.find((b) => b.type === "text");
    if (!note || note.show || !note.text.includes("Moses led Israel") || !note.text.includes("TIPNR")) throw new Error("the private note holds the card and its credit");
    if (!text || !text.show || text.title !== "Moses") throw new Error("text on screen has the card's title");
    // Search: places.
    await d.click("[data-act=vtn-back]"); await d.selectOption(".vtn-find select", "places"); await d.fill(".vtn-find input", "hor");
    await d.click(".vtn-results .vs-result:has-text('Horeb')"); await d.waitForSelector(".vtn-card h3:has-text('Horeb')");
  } finally { await d.close(); }
});
await step("control keys page", async () => {
  if (!(await page.evaluate(() => __app.S.can("manage.devices")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await goTo("devices"); await page.click("a[href='#control-keys']"); await page.waitForSelector("text=Control keys work once the app is connected");
  // With a stand-in server: make a key, see its addresses once, then remove it.
  await page.evaluate(() => { const keys = [];
    __app.ctlKeys.client = { rpc: async (name, a) => {
      if (name === "control_keys_list") return { data: keys.map((k) => ({ ...k })) };
      if (name === "control_key_create") { keys.push({ id: "k" + keys.length, name: a.key_name, location_id: a.loc, hint: "9f3a", created_at: new Date().toISOString(), last_used: null, created_by_name: "Wes Parker" }); return { data: { id: "k0", key: "ofc_" + "0".repeat(60) + "9f3a" } }; }
      if (name === "control_key_remove") { keys.splice(keys.findIndex((k) => k.id === a.key_id), 1); return {}; }
      return { error: { message: "unknown" } }; } }; });
  await goTo("devices"); await goTo("control-keys"); await expectText("No control keys yet");
  await page.fill("#ctl-name", "Booth Stream Deck"); await page.click("form[data-form=ctl-new] button"); await expectText("Copy the key for Booth Stream Deck now");
  await expectText("/functions/v1/control/next?key="); await page.waitForSelector(".rows >> text=Booth Stream Deck");
  await shot("49c-control-keys");
  await page.click("[data-act=ctl-done]"); await page.click("[data-act=ctl-remove]"); await page.click("#scrim [data-act=ctl-remove-yes]"); await expectText("No control keys yet");
  await page.evaluate(() => { __app.ctlKeys.client = null; });
  await goTo("devices");
});
await step("booth and signage devices", async () => {
  const code = await pairNew("booth"); await page.click("#scrim [data-act=close-sheet]");
  const b = await tab(1280, 800); await b.goto(base + `#pair-${code}`); await b.click("form[data-form=pair] button");
  await b.waitForSelector(".booth-main .row"); await b.screenshot({ path: join(shots, "48-booth.png") });
  await b.click(".booth-main a.row >> nth=0"); await b.waitForSelector(".present-main");
  if ((await b.getAttribute(".present-bar a.icon-btn", "href")) !== "#booth") throw new Error("booth back link");
  await b.evaluate(() => { location.hash = "devices"; }); await b.waitForTimeout(150);
  if ((await b.evaluate(() => location.hash)) !== "#booth") throw new Error("booth device left its screens");
  await b.close();
  const code2 = await pairNew("signage", () => page.selectOption("#scrim select[name=playlistId]", "sign-lobby")); await page.click("#scrim [data-act=close-sheet]");
  const s = await tab(1280, 720); await s.goto(base + `#pair-${code2}`); await s.click("form[data-form=pair] button");
  await s.waitForSelector(".sign-player .sg-stage"); if ((await s.evaluate(() => location.hash)) !== "#signage-sign-lobby") throw new Error("signage device didn't start its playlist");
  await page.click("[data-act=device-open]:has-text('Signage screen')"); await page.click("#scrim [data-act=device-remove]"); await page.click("#scrim [data-act=device-remove-yes]");
  await s.waitForFunction(() => !document.body.classList.contains("device-mode")); await s.close();
  await goTo("devices"); await shot("49-devices");
});
await step("check this booth computer", async () => {
  await goTo("devices"); await page.click("a[href='#booth-check']"); await page.waitForSelector("[data-check=browser] .tag");
  await expectText("Check this booth computer"); await expectText("OBS Studio");
  await page.click("[data-act=bc-control]"); await page.waitForSelector("[data-check=control] .bc-result");
  await page.fill("form[data-form=bc-obs] input[name=port]", "1"); await page.click("form[data-form=bc-obs] button"); await page.waitForSelector("[data-check=obs] .bc-result", { timeout: 12000 });
  const [win] = await Promise.all([page.waitForEvent("popup"), page.evaluate(() => window.open(location.pathname + "#boothwin-2", "bc-test"))]);
  await win.waitForSelector(".bc-window"); if (!(await win.textContent(".bc-window")).includes("2")) throw new Error("test window should show its display number"); await win.close();
  await shot("49b-booth-check");
  const code = await pairNew("booth"); await page.click("#scrim [data-act=close-sheet]");
  const b = await tab(1280, 800); await b.goto(base + `#pair-${code}`); await b.click("form[data-form=pair] button"); await b.waitForSelector(".booth-main .row");
  await b.click("a[href='#booth-check']"); await b.waitForSelector("[data-check=displays]");
  if ((await b.evaluate(() => location.hash)) !== "#booth-check") throw new Error("a booth device should be able to open its check page");
  await b.close();
});
await step("rooms: numbers and where they are, and a room display teachers present to", async () => {
  await page.goto(base + "?debug#admin-rooms"); await expectText("Education building, 2nd floor");
  await page.click('[data-act=room-info][data-room="riverside-main~Room%20106"]');
  await page.fill("#scrim input[name=number]", "106B"); await page.fill("#scrim input[name=where]", "Kids wing, by the nursery"); await sheetSubmit(); await sheetGone();
  await expectText("Kids wing, by the nursery"); await shot("50-rooms");
  // Renaming a room carries through to its classes and bookings.
  await page.click('[data-act=room-info][data-room="riverside-main~Room%20106"]'); await page.fill("#scrim input[name=name]", "Room 106B"); await sheetSubmit(); await sheetGone();
  if (!(await page.evaluate(() => __app.S.list("gatherings").some((g) => g.room === "Room 106B")))) throw new Error("renaming didn't reach the class that meets there");
  // A display for Room 201: signage when it's free.
  await page.click('[data-act=room-info][data-room="riverside-main~Room%20201"]'); await page.click("#scrim [data-act=device-new][data-type=room]");
  if ((await page.$eval("#scrim select[name=roomKey]", (s) => s.value)) !== "riverside-main~Room 201") throw new Error("the room wasn't filled in");
  await page.selectOption("#scrim select[name=roomPlaylistId]", "sign-lobby"); await sheetSubmit(); await page.waitForSelector("#scrim .pair-code");
  const code = (await page.textContent("#scrim .pair-code")).trim(); await page.click("#scrim [data-act=close-sheet]");
  const tv = await tab(1280, 720); await tv.goto(base + `?debug#pair-${code}`); await tv.click("form[data-form=pair] button");
  await tv.waitForSelector(".room-hint"); await tv.waitForSelector(".sign-player");
  if ((await tv.evaluate(() => location.hash)) !== "#display-room") throw new Error("the room display went somewhere else");
  await tv.screenshot({ path: join(shots, "51-room-display-free.png") });
  // A teacher with the room presents from their phone; the display follows, without its QR card.
  await goTo("roompresent-riverside-main~Room%20201"); await expectText("What do you want to show?"); await shot("52-room-present");
  await page.click('[data-act=room-start][data-key^="doc-"] >> nth=0'); await page.waitForSelector(".room-strip");
  await tv.waitForSelector(".display .slide.k-title, .display .slide.k-kids", { timeout: 10000 });
  const first = await tv.textContent(".display .slide");
  await page.click('[data-act="pres-go"][data-d="1"]');
  await tv.waitForFunction((t) => document.querySelector(".display .slide")?.textContent !== t, first, { timeout: 10000 });
  if (await tv.$(".room-hint")) throw new Error("the QR card shows during a presentation");
  await shot("53-room-presenting"); await tv.screenshot({ path: join(shots, "54-room-display-presenting.png") });
  // Stopping hands the display back straight away.
  await page.click(".room-strip [data-act=room-stop]"); await tv.waitForSelector(".sign-player", { timeout: 8000 });
  await page.waitForFunction(() => location.hash.startsWith("#roompresent-"));
  // So does time running out, on the display by itself and on the presenter's phone.
  await page.click('[data-act=room-start][data-key^="doc-"] >> nth=0'); await tv.waitForSelector(".display .slide.k-title, .display .slide.k-kids", { timeout: 10000 });
  await tv.evaluate(() => __app.S.state.roomSessions.forEach((x) => { x.until = new Date(Date.now() - 1000).toISOString(); }));
  await tv.waitForSelector(".sign-player", { timeout: 8000 });
  await page.evaluate(() => { __app.pres.room.until = Date.now() - 1000; });
  await page.waitForFunction(() => location.hash.startsWith("#roompresent-"), null, { timeout: 8000 });
  if (await page.evaluate(() => __app.S.state.roomSessions.length)) throw new Error("the presentation's record wasn't cleared");
  // Who has a room: the class's teacher from 15 minutes before it starts until it ends, and not on another day.
  const access = await page.evaluate(() => {
    const t = __app.today(), sun = __app.isoAdd(t, (7 - __app.isoDow(t)) % 7 || 7);   // next Sunday, church time
    const at = (h, m) => __app.fromIsoDay(sun, `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`).getTime();
    const a = (t) => __app.roomAccess("u-linda", "riverside-main", "Room 104", t);
    return [a(at(8, 30)).ok, a(at(8, 50)).ok, a(at(10, 0)).ok, a(at(10, 20)).ok, a(at(8, 50)).until === at(10, 15), a(at(8, 50) + 86400e3).ok];
  });
  if (JSON.stringify(access) !== "[false,true,true,false,true,false]") throw new Error(`room access times are off: ${access}`);
  await tv.close();
});
await step("pickups and allergies at home", async () => {
  await goTo("household"); await page.click("[data-act=person-edit][data-id] >> nth=0");
  await page.fill("#scrim input[name=allergies]", "Penicillin"); await sheetSubmit(); await sheetGone(); await expectText("Allergy: Penicillin");
  await page.click("[data-act=pickup-edit]:not([data-id])"); await page.fill("#scrim input[name=name]", "Grandpa Joe"); await page.fill("#scrim input[name=relation]", "Grandfather"); await sheetSubmit(); await sheetGone();
  await expectText("Grandpa Joe");
});
await step("newcomer follow-up", async () => {
  await goTo("followup"); await expectText("Priya Shah"); await expectText("Rosa Diaz"); await shot("29-followup");
  await page.click('a.row:has-text("Priya Shah")'); await page.waitForSelector(".step-row");
  await page.click(".step-row >> nth=0"); await expectText("Contacted");
  await page.fill("form[data-form=follow-note] textarea", "Texted a welcome and the newcomers lunch date."); await page.click("form[data-form=follow-note] button");
  await expectText("newcomers lunch date"); await page.selectOption("select[data-change=follow-assign]", { index: 1 });
  await page.click('[data-act=follow-status][data-v="connected"]'); await shot("30-guest");
  await goTo("followup"); await page.click("[data-act=follow-new]"); await page.fill("#scrim input[name=name]", "Walk-in visitor"); await sheetSubmit(); await page.waitForSelector(".step-row");
  await goTo("followup"); await page.click("[data-act=follow-steps]"); await sheetSubmit(); await sheetGone();
});
await step("reports", async () => {
  await goTo("reports"); await expectText("Average week"); await expectText("By fund");
  await page.hover(".viz[data-viz=att] .viz-col >> nth=6"); await page.waitForSelector(".viz[data-viz=att] .viz-tip:not([hidden])"); await shot("31-reports");
  await page.selectOption("select[data-change=report-range]", "12m"); await page.waitForSelector(".viz[data-viz=give] .viz-col");
  await page.click("[data-act=att-record]"); await page.fill("#scrim input[name=adults]", "180"); await page.fill("#scrim input[name=online]", "64"); await sheetSubmit(); await sheetGone();
  await page.click(".viz[data-viz=att] summary"); await page.waitForSelector(".viz[data-viz=att] .mini-table");
  await page.emulateMedia({ colorScheme: "dark" }); await goTo("reports"); await shot("32-reports-dark"); await page.emulateMedia({ colorScheme: "light" });
});
async function signPad(sel = ".sig-pad") {
  const c = await page.$(sel); await c.evaluate((el) => el.scrollIntoView({ block: "center" })); await page.waitForTimeout(80); const b = await c.boundingBox();
  await page.mouse.move(b.x + 30, b.y + 90); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(b.x + 30 + i * 18, b.y + 90 - (i % 2 ? 25 : 0));
  await page.mouse.up();
}
await step("paid event and permission slip", async () => {
  await goTo("event-riverside-e7"); await expectText("Student $85"); await page.click("[data-act=event-register]");
  await page.fill('#scrim input[name="t_t-student"]', "1"); await page.check('#scrim input[name=kids] >> nth=0');
  await page.waitForSelector("#scrim [data-total]:has-text('$85')"); await sheetSubmit();
  await page.waitForSelector("#scrim [data-act=pay-test]"); await shot("33-checkout"); await page.click("#scrim [data-act=pay-test]");
  await page.waitForSelector("form[data-form=form-submit]"); await expectText("Youth retreat permission slip");
  await page.click("form[data-form=form-submit] button.btn:not([type=button])"); await page.waitForSelector("form[data-form=form-submit] .err");
  await page.fill("form[data-form=form-submit] input[name=f_q3]", "Pat Frazier"); await page.fill("form[data-form=form-submit] input[name=f_q4]", "(555) 010-2000");
  await page.check('form[data-form=form-submit] input[name=f_q5][value=Yes]', { force: true }); await page.check('form[data-form=form-submit] input[name=f_q6][value=No]', { force: true });
  await signPad(); await shot("34-permission-slip");
  await page.click("form[data-form=form-submit] button.btn:not([type=button])"); await page.waitForSelector(".done-panel");
  await page.click(".done-panel [data-act=form-finish]"); await page.waitForSelector("text=permission slip done");
  await page.click("[data-act=event-cancel]"); await page.click('#scrim [data-act=event-cancel][data-sure="1"]'); await sheetGone(); await page.waitForSelector("text=Get tickets");
});
await step("form builder and responses", async () => {
  await goTo("forms"); await expectText("Volunteer application"); await page.click("[data-act=form-new]"); await page.click('#scrim [data-act=form-create][data-t="slip"]');
  await page.waitForSelector("#sort-list"); await page.click("[data-act=field-add]"); await page.click('#scrim [data-act=field-new][data-type="choice"]');
  await page.fill("#scrim input[name=label]", "T-shirt size"); await page.fill("#scrim textarea[name=options]", "Small\nMedium\nLarge"); await page.check("#scrim input[name=required]"); await sheetSubmit(); await sheetGone();
  await expectText("Small, Medium, Large"); await drag(9, 1); await shot("35-form-builder");
  await page.click("[data-act=form-settings]"); await page.fill("#scrim input[name=title]", "Lock-in permission slip"); await page.fill("#scrim input[name=fee]", "10"); await page.check("#scrim input[name=listed]"); await sheetSubmit(); await sheetGone();
  await page.click('a:has-text("Preview")'); await page.waitForSelector("form[data-form=form-submit]");
  for (const inp of await page.$$("form[data-form=form-submit] input[type=tel]")) await inp.fill("(555) 010-3000");
  for (const n of await page.$$eval("form[data-form=form-submit] .radios input[name^=f_]", (xs) => [...new Set(xs.map((x) => x.name))])) await page.check(`form[data-form=form-submit] input[name="${n}"] >> nth=0`, { force: true });
  for (const inp of await page.$$("form[data-form=form-submit] input[type=text][name^=f_]")) if (!(await inp.inputValue())) await inp.fill("Pat Frazier");
  await signPad(); await page.click("form[data-form=form-submit] button.btn:not([type=button])");
  await page.waitForSelector("#scrim [data-act=pay-test]"); await page.click("#scrim [data-act=pay-test]"); await page.waitForSelector(".done-panel");
  await page.click("#scrim .pay-done [data-act=close-sheet]"); await sheetGone();   // "Would you like a receipt?" No thanks
  await page.click(".done-panel [data-act=form-finish]"); await page.waitForTimeout(100);
  const id = await page.evaluate(() => location.hash); if (id !== "#forms") throw new Error(`after Done went to ${id}`);
  await page.click('a.row:has-text("Lock-in permission slip")'); await page.click('a:has-text("1 response")'); await page.click("[data-act=response-open]");
  await page.waitForSelector("#scrim .sig-img"); await shot("36-response"); await page.click("#scrim [data-act=close-sheet]");
  await goTo("connect"); await page.click('nav.seg a[href="#forms"]'); await page.waitForSelector("text=Volunteer application");
});
await step("room booking", async () => {
  await goTo("rooms"); await expectText("Wedding rehearsal"); await page.click("[data-act=room-approve]"); await expectText("Your bookings").catch(() => {});
  await page.click('[data-act=room-request][data-room="Room 104"]'); await page.fill("#scrim input[name=title]", "Parent meeting");
  const sunday = await page.evaluate(() => { const t = __app.today(); return __app.isoAdd(t, (7 - __app.isoDow(t)) % 7 || 7); });
  await page.fill("#scrim input[name=date]", sunday); await page.fill("#scrim input[name=start]", "09:30"); await page.fill("#scrim input[name=end]", "10:00");
  await page.dispatchEvent("#scrim input[name=end]", "change"); await page.waitForSelector("#scrim .room-msg.warn"); await shot("37-room-conflict");
  await sheetSubmit(); await page.waitForSelector("#scrim .err");
  await page.click("#scrim [data-act=room-switch] >> nth=0"); await page.waitForSelector("#scrim .room-msg.ok"); await sheetSubmit(); await sheetGone();
  await expectText("Parent meeting"); await shot("38-rooms");
});
await step("Watch service archive and audio playlist", async () => {
  await goTo("home");
  const initial = await page.evaluate(() => {
    const { S } = __app;
    const sample = S.get("sermons", "riverside-s0");
    const original = S.state.audioPlaylists;
    S.state.audioPlaylists = {};
    for (let n = 0; n < 8; n++) {
      S.state.sermons.push({ ...sample, id: `watch-test-${n}`, title: `Archived service ${n}`, date: `2025-01-0${n + 1}`, audioUrl: "", videoUrl: "", mediaUrl: "" });
    }
    S.save();
    return original || {};
  });
  const player = page.locator("#now-playing");
  try {
    await page.locator('.quick a[href="#live"]').click();
    await page.locator("#watch-past").waitFor();
    const headings = await page.locator("#watch-upcoming, #watch-past").allTextContents();
    if (headings.join("|") !== "Upcoming services|Past services") throw new Error("Watch sections are out of order");
    await page.getByRole("link", { name: /Archived service 0/ }).waitFor();
    await page.getByRole("link", { name: "Podcasts & audio" }).click();
    await page.getByRole("button", { name: "Add Archived service 0 to playlist" }).click();
    await page.getByRole("button", { name: "Add Archived service 1 to playlist" }).click();
    await page.getByRole("link", { name: "My playlist" }).click();
    await page.getByRole("button", { name: "Move Archived service 1 earlier" }).click();
    await page.waitForFunction(() => Object.values(localStorage).some((raw) => {
      try { return JSON.parse(raw)?.audioPlaylists?.riverside?.join() === "watch-test-1,watch-test-0"; }
      catch { return false; }
    }));
    await page.reload();
    const summary = page.getByRole("dialog", { name: "Your pending items" });
    await page.addLocatorHandler(summary, () => summary.getByRole("button", { name: "Dismiss" }).click(), { times: 1 });
    await page.getByRole("button", { name: "Play playlist" }).click();
    await player.getByRole("heading", { name: "Archived service 1" }).waitFor();
    const seek = player.getByRole("slider", { name: "Seek recording" });
    await page.waitForFunction(() => Number(document.querySelector("#now-playing .sac-range")?.max) > 0);
    await seek.evaluate((input) => {
      input.value = String(Number(input.max) - 0.15);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await player.getByRole("heading", { name: "Archived service 0" }).waitFor();
    await player.getByRole("button", { name: "Close player" }).click();
    await page.getByRole("button", { name: "Remove Archived service 0 from playlist" }).click();
    if (await page.getByRole("button", { name: "Remove Archived service 0 from playlist" }).count()) throw new Error("Removed track stayed in the playlist");
  } finally {
    await page.evaluate((original) => {
      const { S } = __app;
      S.state.sermons = S.state.sermons.filter((item) => !item.id.startsWith("watch-test-"));
      S.state.audioPlaylists = original;
      S.save();
    }, initial);
    await goTo("home");
  }
});
await step("sermon playback across screens", async () => {
  const videoBody = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 54;
    const frame = canvas.getContext("2d");
    const audio = new AudioContext();
    const output = audio.createMediaStreamDestination();
    const tone = audio.createOscillator();
    tone.connect(output);
    tone.start();
    const stream = canvas.captureStream(10);
    stream.addTrack(output.stream.getAudioTracks()[0]);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    const chunks = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    const done = new Promise((resolve) => { recorder.onstop = resolve; });
    recorder.start();
    // Leave enough recording after the route change to observe it playing in a loaded test browser.
    for (let index = 0; index < 75; index++) {
      frame.fillStyle = index % 2 ? "#123" : "#569";
      frame.fillRect(0, 0, 96, 54);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    recorder.stop();
    await done;
    stream.getTracks().forEach((track) => track.stop());
    await audio.close();
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
  });
  recordings.set("/test-recording.webm", { type: "video/webm", body: Buffer.from(videoBody) });
  recordings.set("/test-recording.wav", { type: "audio/wav", body: silentWav(30) });
  await page.route("https://player.vimeo.com/video/123456789", (route) => route.fulfill({ contentType: "text/html", body: "Embedded video" }));
  const saved = await page.evaluate(() => {
    const { S } = __app;
    const original = structuredClone(S.get("sermons", "riverside-s0"));
    S.update("sermons", original.id, { audioUrl: location.origin + "/test-recording.wav", videoUrl: location.origin + "/test-recording.webm" });
    return original;
  });
  const player = page.locator("#now-playing");
  const mini = page.getByRole("complementary", { name: "Now playing mini-player" });
  const source = (name) => player.getByRole("button", { name, exact: true });
  let notificationId;
  try {
    await goTo("sermon-riverside-s0");
    await page.getByRole("button", { name: "Sermon audio", exact: true }).click();
    await player.waitFor();
    await source("Pause").waitFor();
    await player.locator("[data-sac-rem]").getByText("-0:30", { exact: true }).waitFor();
    notificationId = await page.evaluate(() => {
      const { S } = __app;
      const n = S.add("notifications", { userId: S.me().id, kind: "security", title: "Test notification",
        body: "This alert can be read while a sermon is playing.", at: new Date().toISOString() });
      const banner = document.querySelector('#foreground-alert [data-act="notes-open"]');
      banner.dataset.id = n.id;
      banner.textContent = n.title;
      banner.hidden = false;
      return n.id;
    });
    await source("Test notification").click();
    await page.locator("#scrim").getByText("This alert can be read while a sermon is playing.").waitFor();
    await mini.getByRole("button", { name: "Pause", exact: true }).waitFor();
    await page.locator("#scrim").getByRole("button", { name: "Close", exact: true }).click();
    await mini.getByRole("button", { name: "Open player for Remain in my love" }).click();
    await source("Minimize").click();
    await mini.getByRole("button", { name: "Pause", exact: true }).waitFor();
    await goTo("events");
    await mini.getByRole("button", { name: "Open player for Remain in my love" }).click();
    await source("Pause").waitFor();
    await source("Pause").click();
    await source("Play").waitFor();
    await player.getByRole("slider", { name: "Seek recording" }).press("End");
    await player.locator("[data-sac-cur]").getByText("0:30", { exact: true }).waitFor();

    // Restart on the other source after closing, so the very short video fixture starts at zero.
    await source("Close player").click();
    await goTo("sermon-riverside-s0");
    await page.getByRole("button", { name: "Watch video", exact: true }).click();
    await player.locator("video").waitFor();
    await page.waitForFunction(() => document.querySelector("#now-playing video").currentTime > 0.05);
    await source("Full-screen video").click();
    await page.waitForFunction(() => document.fullscreenElement?.classList.contains("np-video-stage"));
    await player.locator(".np-video-controls").waitFor({ state: "hidden" });
    await player.locator(".np-video-reveal").click();
    await source("Exit full screen").click();
    await page.waitForFunction(() => !document.fullscreenElement);
    await source("Listen to video").click();
    await player.locator("video").waitFor({ state: "hidden" });
    await source("Minimize").click();
    await mini.getByText(/Listen to video/).waitFor();
    const at = await page.locator("#now-playing video").evaluate((element) => element.currentTime);
    await goTo("home");
    await page.waitForFunction((time) => {
      const video = document.querySelector("#now-playing video");
      return !video.paused && video.currentTime > time;
    }, at);
    await mini.getByRole("button", { name: "Close mini-player" }).click();
    await mini.waitFor({ state: "hidden" });

    await page.evaluate(() => __app.S.update("sermons", "riverside-s0", {
      audioUrl: location.origin + "/missing-recording.mp3", videoUrl: "https://vimeo.com/123456789",
    }));
    await goTo("sermon-riverside-s0");
    await page.getByRole("button", { name: "Sermon audio", exact: true }).click();
    await player.getByRole("status").getByText(/could not play/).waitFor();
    await source("Play").waitFor();
    await source("Watch video").click();
    await player.locator('iframe[src="https://player.vimeo.com/video/123456789"]').waitFor();
    await player.getByRole("slider", { name: "Seek recording" }).waitFor({ state: "hidden" });
    await source("Back").click();
    if (await player.locator("iframe").count()) throw new Error("embedded video still mounted after closing");
  } catch (error) {
    const status = await player.locator(".np-status").textContent();
    throw new Error(`#${new URL(page.url()).hash.slice(1)} (${status || "no playback message"}): ${error.message}`);
  } finally {
    await page.evaluate(({ sermon, notificationId }) => {
      document.querySelector("#now-playing[open] [data-act=audio-close], #mini-player:not([hidden]) [data-act=audio-close]")?.click();
      __app.S.update("sermons", sermon.id, sermon);
      if (notificationId) __app.S.remove("notifications", notificationId);
    }, { sermon: saved, notificationId });
    recordings.clear();
    await page.unroute("https://player.vimeo.com/video/123456789");
  }
});
await step("YouTube sermon playback and thumbnail", async () => {
  const videoId = "M7lc1UVf-VE";
  const apiUrl = "https://www.youtube.com/iframe_api";
  const embed = `https://www.youtube-nocookie.com/embed/${videoId}*`;
  const thumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  await page.route(apiUrl, (route) => route.fulfill({ contentType: "text/javascript", body: `
    window.YT = { Player: class {
      constructor(iframe, { events }) {
        this.events = events;
        this.time = 0;
        this.rate = 1;
        this.iframe = iframe;
        queueMicrotask(() => events.onReady({ target: this }));
      }
      getCurrentTime() { return this.time + (this.playedAt ? (performance.now() - this.playedAt) / 1000 : 0); }
      getDuration() { return 30; }
      getAvailablePlaybackRates() { return [1, 1.5, 2]; }
      getPlaybackRate() { return this.rate; }
      setPlaybackRate(rate) { this.rate = rate; this.events.onPlaybackRateChange({ data: rate }); }
      seekTo(time) { this.time = time; if (this.playedAt) this.playedAt = performance.now(); }
      cueVideoById({ startSeconds }) { this.seekTo(startSeconds); }
      playVideo() { this.playedAt = performance.now(); this.events.onStateChange({ data: 1 }); }
      pauseVideo() {
        this.time = this.getCurrentTime();
        this.playedAt = 0;
        this.events.onStateChange({ data: 2 });
      }
      destroy() { this.iframe.remove(); }
    } };
    window.onYouTubeIframeAPIReady();
  ` }));
  await page.route(embed, (route) => route.fulfill({ contentType: "text/html", body: "YouTube video" }));
  await page.route(thumbnail, (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="#38526a"/></svg>' }));
  const before = await page.evaluate((videoId) => {
    const { S } = __app;
    const sermon = S.get("sermons", "riverside-s0");
    const membership = S.membership();
    const saved = { sermon: structuredClone(sermon), role: membership.roleId };
    membership.roleId = "admin";
    Object.assign(sermon, { videoUrl: "https://www.youtube.com/shorts/" + videoId, audioUrl: location.origin + "/test-youtube-audio.wav" });
    return saved;
  }, videoId);
  recordings.set("/test-youtube-audio.wav", { type: "audio/wav", body: silentWav(30) });
  const player = page.locator("#now-playing");
  const button = (name) => player.getByRole("button", { name, exact: true });
  try {
    await goTo("media-riverside-s0");
    await page.getByRole("button", { name: "Use YouTube thumbnail" }).click();
    await page.getByText("Thumbnail ready. Save to use it.").waitFor();
    await page.getByRole("img", { name: "YouTube thumbnail preview" }).waitFor();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.locator(`.sermon-audio-card img[src="${thumbnail}"]`).waitFor();

    await page.getByRole("button", { name: "Watch video", exact: true }).click();
    await button("Pause").waitFor();
    const frame = player.locator("iframe");
    await frame.waitFor();
    await button("Pause").click();
    await button("Play").waitFor();
    await player.getByRole("slider", { name: "Seek recording" }).fill("12");
    await player.getByText("0:12", { exact: true }).waitFor();
    await button("Sermon audio").click();
    await button("Play").waitFor();
    await player.getByText("0:12", { exact: true }).waitFor();
    await button("Watch video").click();
    await button("Play").waitFor();
    await player.getByText("0:12", { exact: true }).waitFor();
    await button("Play").click();
    await button("Pause").waitFor();
    await frame.evaluate((element) => { element.dataset.sameFrame = "yes"; });
    await button("Minimize").click();
    await goTo("events");
    await button("Expand video").waitFor();
    const rect = await frame.boundingBox();
    if (!rect || rect.width < 200 || rect.height < 200) throw new Error("Docked YouTube video was too small");
    if (await frame.getAttribute("data-same-frame") !== "yes") throw new Error("Docking recreated the video");
    await button("Expand video").click();
    await button("Pause").waitFor();
    await page.waitForFunction(() => Number(document.querySelector("#now-playing .sac-range").value) > 12.2);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      delete document.hidden;
    });
    await button("Play").waitFor();
    await button("Close player").click();
    if (await frame.count()) throw new Error("Closing left YouTube mounted");

    await goTo("media-riverside-s0");
    await page.getByRole("textbox", { name: /^Video link/ }).fill("https://youtu.be/abcdefghijk");
    if (await page.getByRole("img", { name: "YouTube thumbnail preview" }).isVisible()) throw new Error("Old thumbnail survived a video change");
  } finally {
    await page.evaluate(({ sermon, role }) => {
      document.querySelector('#now-playing [data-act=audio-close]')?.click();
      __app.S.update("sermons", sermon.id, { videoUrl: "", audioUrl: "", youtubeThumbnail: "", ...sermon });
      __app.S.membership().roleId = role;
      __app.S.save();
    }, before);
    recordings.delete("/test-youtube-audio.wav");
    await page.unroute(apiUrl);
    await page.unroute(embed);
    await page.unroute(thumbnail);
    await goTo("word");
  }
});
await step("now playing extras", async () => {
  const wav = (secs) => {
    const b = Buffer.alloc(44 + 8000 * 2 * secs);
    b.write("RIFF", 0); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8);
    b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32);
    b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(b.length - 44, 40);
    return b;
  };
  recordings.set("/np-a.wav", { type: "audio/wav", body: wav(40) });
  recordings.set("/np-b.wav", { type: "audio/wav", body: wav(40) });
  const original = await page.evaluate(() => {
    const { S } = __app, a = S.get("sermons", "riverside-s0"), orig = structuredClone(a);
    const c = document.createElement("canvas"); c.width = c.height = 240;
    const g = c.getContext("2d"), grad = g.createLinearGradient(0, 0, 240, 240);
    grad.addColorStop(0, "#1e6f5c"); grad.addColorStop(1, "#7fd1b9"); g.fillStyle = grad; g.fillRect(0, 0, 240, 240);
    g.fillStyle = "#fff"; g.font = "bold 40px sans-serif"; g.fillText("ABIDE", 58, 135);
    const art = c.toDataURL();
    S.update("sermons", a.id, { audioUrl: location.origin + "/np-a.wav", videoUrl: "", mediaUrl: "", artwork: art, series: "Abide", date: "2026-01-04",
      transcript: [{ t: 0, text: "Good morning, church." }, { t: 4, text: "Turn with me to John 15." }, { t: 9, text: "Jesus says, remain in my love." }, { t: 25, text: "Let's pray." }] });
    S.state.sermons.push({ ...orig, id: "np-next", title: "Bear much fruit", series: "Abide", date: "2026-01-11", audioUrl: location.origin + "/np-b.wav", videoUrl: "", mediaUrl: "", artwork: art, transcript: [] });
    S.save();
    return orig;
  });
  const player = page.locator("#now-playing");
  try {
    await goTo("sermon-riverside-s0");
    await page.getByRole("button", { name: "Sermon audio", exact: true }).click();
    await player.getByRole("button", { name: "Pause", exact: true }).waitFor();
    await player.getByRole("button", { name: "Play Bear much fruit next" }).waitFor();
    await player.locator(".np-tx-line.now").waitFor();
    await page.waitForFunction(() => document.querySelector("#now-playing").style.getPropertyValue("--np-tint"));
    await player.getByRole("button", { name: /Playback speed 1×/ }).click();
    await player.getByRole("button", { name: /Playback speed 1\.25×/ }).waitFor();
    await player.getByRole("button", { name: "Sleep timer", exact: true }).click();
    await player.getByRole("button", { name: "30 minutes" }).click();
    await player.getByRole("button", { name: /Sleep timer on, 30 minutes left/ }).waitFor();
    await player.getByRole("slider", { name: "Seek recording" }).evaluate((input) => { input.value = "12"; input.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.waitForFunction(() => document.querySelector(".np-tx-line.now")?.dataset.i === "2");
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(shots, "41-now-playing.png") });
    await player.getByRole("button", { name: "Pause", exact: true }).click();
    await player.getByRole("button", { name: "Close player" }).click();
    await page.getByRole("button", { name: "Sermon audio", exact: true }).click();
    await player.getByRole("status").getByText(/Picking up where you left off at 0:1\d/).waitFor();
    await player.getByRole("button", { name: "Play Bear much fruit next" }).click();
    await player.getByRole("heading", { name: "Bear much fruit" }).waitFor();
    await player.getByRole("button", { name: "Minimize", exact: true }).click();
    await page.locator("#mini-player.tinted").waitFor();
    await page.screenshot({ path: join(shots, "42-mini-player.png") });
  } finally {
    await page.evaluate((orig) => {
      const { S, Player } = __app;
      Player.close(false); Player.setRate(1); Player.setSleep(null);
      S.state.sermons = S.state.sermons.filter((x) => x.id !== "np-next");
      S.update("sermons", orig.id, orig);
      localStorage.removeItem("of.listen.positions");
    }, original);
    recordings.clear();
  }
});
await step("sermon archive, transcript and podcast", async () => {
  await goTo("word"); await page.fill("input[data-input=sermon-search]", "Tuesday"); await page.waitForSelector("#sermon-list .snippet mark");
  await shot("39-sermon-search"); await page.click("#sermon-list a.row >> nth=0"); await page.waitForSelector("details.transcript");
  await page.click("details.transcript summary"); await page.fill("input[data-input=transcript-search]", "friends"); await page.waitForSelector(".tx-body mark");
  await page.click('a:has-text("Media and transcript")'); await page.waitForSelector("form[data-form=media-save]");
  await page.fill("textarea[name=transcript]", "WEBVTT\n\n00:00:05.000 --> 00:00:09.000\nWelcome back, church.\n\n00:01:10.000 --> 00:01:15.000\nTurn with me to Psalm 23.");
  await page.click("form[data-form=media-save] button.btn:not([type=button])"); await page.waitForSelector("details.transcript");
  if (!(await page.$("details.transcript[open]"))) await page.click("details.transcript summary");   // it stays open once opened
  await page.waitForSelector(".tx-body p:has-text('1:10')");   // a tap-to-play time when the recording plays in the app, plain text otherwise await shot("40-transcript");
  await goTo("podcast"); await page.fill("form[data-form=podcast-save] input[name=email]", "media@riverside.example"); await page.click("form[data-form=podcast-save] button");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-act=podcast-download]")]);
  const xml = readFileSync(await dl.path(), "utf8");
  if (!xml.includes("<enclosure") || !xml.includes("Remain in my love") || !xml.includes("media@riverside.example")) throw new Error("podcast feed is missing episodes or the owner email");
});
await step("AI drafts", async () => {
  await page.evaluate(() => { window.__aiStub = async (p) => p.includes("Sunday school lesson")
    ? { bigIdea: "Jesus loves us first so we can love others.", story: "Jesus ate a special meal with his friends and told them a story about a vine.", questions: ["Who did Jesus call his friends?", "How can you love someone this week?"], activity: { name: "Paper vine", supplies: "Green paper, tape", steps: "Make a vine with a leaf for each child." }, memoryVerse: "As the Father has loved Me, so have I loved you.", memoryRef: "John 15:9", parents: "Today we learned Jesus calls us friends. Ask: how did you show love today?" }
    : p.includes("summary of this sermon") ? { summary: "Jesus calls us friends and asks us to love one another.", outline: ["Love has a source", "Obedience keeps love at home", "Friends love one another"] }
    : { questions: [{ kind: "notice", text: "What does Jesus say about his Father's love?" }, { kind: "mean", text: "Why does he call us friends and not servants?" }, { kind: "apply", text: "Who will you love in a concrete way this week?" }], prayer: "Ask God to help you remain in his love." }; });
  await goTo("word"); await page.fill("input[data-input=sermon-search]", "Remain in my love"); await page.click("#sermon-list a.row >> nth=0");
  await page.click("[data-act=ai-questions]"); await page.waitForSelector("#scrim .ai-list"); await shot("41-ai-questions");
  await page.click("#scrim [data-act=ai-to-study]"); await page.waitForSelector("#sort-list"); await expectText("Why does he call us friends");
  await page.click("[data-act=ai-build]"); await page.waitForSelector("#scrim [data-act=ai-add]"); await page.click("#scrim [data-act=ai-add]"); await sheetGone();
  await page.goBack(); await page.waitForSelector("[data-act=ai-lesson]"); await page.click("[data-act=ai-lesson]"); await sheetSubmit();
  await page.waitForSelector("text=Jesus loves us first"); await shot("42-ai-lesson");
  await page.evaluate(() => { delete window.__aiStub; });
});
await step("settings: Spanish, text size and notifications", async () => {
  // The security radio dock floats over the bottom of the page for security team members: bring each control up first.
  const mid = (sel) => page.$eval(sel, (el) => el.scrollIntoView({ block: "center" }));
  await goTo("settings"); await page.click('[data-act=set-lang][data-v="es"]'); await page.waitForSelector("text=Idioma");
  await goTo("home"); await page.waitForSelector('nav.tabs >> text=Inicio'); await shot("43-home-es");
  await goTo("events"); await expectText("Eventos"); await goTo("checkin"); await expectText("Registrar");
  await goTo("event-riverside-e8"); await expectText("Comprar boletos"); await shot("44-event-es");
  await goTo("settings"); await mid('input[name=text][value="xl"]'); await page.check('input[name=text][value="xl"]', { force: true });
  if (!(await page.evaluate(() => document.documentElement.classList.contains("text-xl")))) throw new Error("text size didn't apply");
  await mid('label.switch-row:has-text("Más contraste") input'); await page.click('label.switch-row:has-text("Más contraste") input'); await shot("45-settings-es");
  await page.click('[data-act=set-lang][data-v="en"]'); await page.waitForSelector("text=Language");
  await mid('input[name=text][value="m"]'); await page.check('input[name=text][value="m"]', { force: true });
  await mid('label.switch-row:has-text("More contrast") input'); await page.click('label.switch-row:has-text("More contrast") input');
  await mid('label.switch-row:has-text("Messages") input'); await page.click('label.switch-row:has-text("Messages") input');
  await goTo("chat"); await page.click(".rows a.row >> nth=0"); await page.fill("#msg", "See you Sunday!"); await page.press("#msg", "Enter");
  await goTo("sermon-riverside-s0").catch(() => {}); await goTo("word"); await page.click("#sermon-list a.row >> nth=0"); await page.waitForSelector("[data-act=listen]");
  await goTo("admin-news"); await page.click("[data-act=admin-edit]:not([data-id])"); await page.fill("#scrim input[name=title]", "Parking lot closed Sunday");
  await page.fill("#scrim textarea[name=body]", "Use the east lot and the shuttle."); await page.check("#scrim input[name=push]"); await sheetSubmit(); await sheetGone();
  await goTo("alerts"); await expectText("Parking lot closed Sunday");
});
await step("read aloud: the most natural voice, a voice picker, speed, and references said in words", async () => {
  await goTo("settings"); await page.waitForSelector("#voice-en");
  const opts = await page.$$eval("#voice-en option", (os) => os.map((o) => o.textContent));
  if (!/^Best available: Ava \(Premium\)/.test(opts[0])) throw new Error(`the automatic voice should be Ava (Premium): ${opts[0]}`);
  if (opts.some((o) => /Bubbles/.test(o))) throw new Error("a novelty voice is listed");
  if (/Fred/.test(opts[1])) throw new Error("a dated voice is near the top");
  await page.selectOption("#voice-en", "Samantha");
  await page.waitForFunction(() => window.__spoken.some((s) => s.voice === "Samantha" && /read aloud will sound/.test(s.text)));
  await page.$eval('input[name=rate][value="1.15"]', (el) => el.click()); // a forced tap here can land on the tab bar
  await page.waitForFunction(() => window.__spoken.some((s) => s.voice === "Samantha" && s.rate === 1.15));
  await shot("46-read-aloud-settings");
  await page.evaluate(() => { window.__spoken.length = 0; });
  await goTo("word"); await page.click("#sermon-list a.row >> nth=0"); await page.click('[data-act=listen][data-src^="passage:"]');
  await page.waitForSelector('[data-act=listen][data-src^="passage:"][aria-pressed=true]');
  await page.waitForFunction(() => window.__spoken.length >= 2);
  const said = await page.evaluate(() => window.__spoken);
  if (!/ chapter \d+, verses? \d+/.test(said[0].text)) throw new Error(`the reference wasn't said in words: ${said[0].text}`);
  if (said.some((s) => s.voice !== "Samantha" || s.rate !== 1.15)) throw new Error("the chosen voice or speed wasn't used");
  if (said.some((s) => s.text.length > 200)) throw new Error("a piece is too long to read smoothly");
  if (/^\d/.test(said[1].text)) throw new Error(`verse numbers were read: ${said[1].text}`);
  await page.click('[data-act=listen][data-src^="passage:"]');
  await page.waitForSelector('[data-act=listen][data-src^="passage:"][aria-pressed=false]');
  const n = await page.evaluate(() => window.__spoken.length); await page.waitForTimeout(600);
  if ((await page.evaluate(() => window.__spoken.length)) !== n) throw new Error("reading went on after Stop");
  await goTo("settings"); await page.selectOption("#voice-en", ""); await page.$eval('input[name=rate][value="1"]', (el) => el.click());
  await page.click('[data-act=set-lang][data-v="es"]'); await page.waitForSelector("#voice-es");
  if (!(await page.$("#voice-en"))) throw new Error("Spanish speakers need an English voice for the Bible too");
  await expectText("Voz en español"); await page.click('[data-act=set-lang][data-v="en"]'); await page.waitForSelector("text=Language");
});
await step("bible: reader, highlights, notes, related passages, past sermons and Logos links", async () => {
  // Look up a passage from the Word tab: it opens in the Bible here.
  await goTo("word"); await page.fill("form[data-form=bible-lookup] input[name=ref]", "John 15:5"); await page.press("form[data-form=bible-lookup] input[name=ref]", "Enter");
  await page.waitForSelector("#v5.flash"); if ((await page.evaluate(() => location.hash)) !== "#bible-john-15-5") throw new Error("the look-up didn't open the reader");
  if ((await page.$$(".bv")).length !== 27) throw new Error("John 15 should have 27 verses");
  if (!(await page.$(".past"))) throw new Error("past sermons on John 15 aren't shown");
  if (!(await page.$$(".bv.preached")).length) throw new Error("verses preached on aren't marked");
  if (!/^https:\/\/ref\.ly\/Jn15$/.test(await page.getAttribute('.bible-tools a[href^="https://ref.ly/"]', "href"))) throw new Error("the Logos link for the chapter is wrong");
  await page.evaluate(() => scrollTo(0, 0)); await shot("55-bible");
  // Highlight two verses, write a note on one, see related passages.
  await page.click("#v5"); await page.click("#v6"); await page.waitForSelector(".bible-actions");
  if ((await page.textContent(".bible-actions b")) !== "John 15:5-6") throw new Error("the selection label is wrong");
  if ((await page.getAttribute('.bible-actions a[href^="https://ref.ly/"]', "href")) !== "https://ref.ly/Jn15.5-6") throw new Error("the Logos link for the verses is wrong");
  await shot("56-bible-selected");
  await page.click("[data-act=bible-hl][data-c=green]"); await page.waitForSelector("#v5.hl-green"); await page.waitForSelector("#v6.hl-green");
  await page.click("#v5"); await page.click(".bible-actions [data-act=bible-note]"); await page.fill("#scrim textarea[name=text]", "Remain: stay close every day."); await sheetSubmit(); await sheetGone();
  await page.waitForSelector(".bv-note");
  await page.click("#v5"); await page.click(".bible-actions [data-act=bible-xref]"); await page.waitForSelector("#xref-sheet .row");
  if (!/OpenBible\.info/.test(await page.textContent("#xref-sheet"))) throw new Error("the cross-references aren't credited");
  await shot("57-bible-related"); await page.click("#xref-sheet .row >> nth=0"); await page.waitForFunction(() => /^#bible-/.test(location.hash) && location.hash !== "#bible-john-15-5");
  // The book and chapter picker, and the KJV.
  await page.click("[data-act=bible-pick]"); await page.click('[data-act=bible-book][data-b="18"]'); await page.click('#bp-chapters [data-to="psalms-23"]');
  await page.waitForFunction(() => location.hash === "#bible-psalms-23"); await page.click('[data-act=bible-t][data-t="KJV"]');
  await page.waitForFunction(() => /maketh me to lie down in green pastures/.test(document.querySelector(".bible-text")?.textContent || ""), null, { timeout: 8000 }).catch(() => { throw new Error("the KJV didn't load"); });
  await page.click('[data-act=bible-t][data-t="BSB"]');
  // My notes lists the Bible note and the highlight; the sermon page shows related passages.
  await goTo("notes"); await expectText("Remain: stay close every day."); await expectText("John 15:5-6"); await shot("58-my-notes");
  const sid = await page.evaluate(() => __app.S.list("sermons").find((s) => s.passage === "John 15:1-8")?.id);
  if (sid) { await goTo(`sermon-${sid}`); await page.click(".xref-panel summary"); await page.waitForSelector(".xref-panel .row"); }
  // A reading plan drafted from a topic: references that aren't real passages are left out, and nothing saves until a person adds it.
  await page.evaluate(() => { window.__aiStub = async () => ({ name: "Peace in worry", description: "A week on God's peace.", days: [["Philippians 4:4-9"], ["Psalm 23"], ["Hezekiah 4:2"], ["Matthew 6:25-34", "Isaiah 26:3"], ["John 14:27"]] }); });
  const before = await page.evaluate(() => __app.S.list("plans").length);
  await goTo("admin-plans"); await page.click("[data-act=plan-topic]"); await page.fill("#scrim input[name=topic]", "Worry"); await sheetSubmit();
  await page.waitForSelector("#scrim form[data-form=admin-save]", { timeout: 8000 });
  const days = await page.$eval("#scrim textarea[name=days]", (t) => t.value);
  if (/Hezekiah/.test(days) || days.split("\n").length !== 4 || !/Matthew 6:25-34; Isaiah 26:3/.test(days)) throw new Error(`the drafted plan wasn't checked: ${days}`);
  if ((await page.evaluate(() => __app.S.list("plans").length)) !== before) throw new Error("the drafted plan saved before anyone checked it");
  await shot("59-plan-from-topic"); await sheetSubmit(); await sheetGone();
  if ((await page.evaluate(() => __app.S.list("plans").length)) !== before + 1) throw new Error("the checked plan didn't save");
  await page.evaluate(() => { delete window.__aiStub; });
  // Read buttons can open Logos instead.
  await goTo("settings"); await page.$eval('#bible-settings input[name=bibleOpen][value=logos]', (el) => el.click());
  await goTo("word"); await page.fill("form[data-form=bible-lookup] input[name=ref]", "Romans 8:28");
  if (!/Opens Romans 8:28 in Logos/.test(await page.textContent("#bible-hint"))) throw new Error("the look-up doesn't say it opens Logos");
  await goTo("settings"); await page.$eval('#bible-settings input[name=bibleOpen][value=app]', (el) => el.click());
});
await step("giving statements as PDF", async () => {
  await goTo("history"); const [mine] = await Promise.all([page.waitForEvent("download"), page.click("[data-act=statement-pdf] >> nth=0")]);
  const p1 = join(shots, "statement.pdf"); await mine.saveAs(p1);
  await goTo("admin-giving"); await expectText("Year-end statements"); await page.selectOption("#stmt-year", { index: 1 });
  const [all] = await Promise.all([page.waitForEvent("download"), page.click("[data-act=statements-all]")]);
  const p2 = join(shots, "statements-all.pdf"); await all.saveAs(p2);
  for (const f of [p1, p2]) if (!readFileSync(f).subarray(0, 5).toString().startsWith("%PDF")) throw new Error(`${f} is not a PDF`);
  await page.fill("form[data-form=give-settings] input[name=taxId]", "58-1234567"); await page.click("form[data-form=give-settings] button");
  // Text to give comes with texting: link Twilio (pretend, in the preview) and turn texting on.
  await goTo("admin-texting"); await page.click("[data-act=texting-link]");
  await page.fill("#scrim input[name=sid]", "AC" + "0123456789abcdef".repeat(2)); await page.fill("#scrim input[name=token]", "x".repeat(32)); await page.fill("#scrim input[name=from]", "(770) 555-0199");
  await sheetSubmit(); await sheetGone(); await page.check("[data-change=texting-enable]");
  await page.click("form[data-form=msg-routes] button.btn:not([type=button])");   // saves text to give with its keyword
  await goTo("give"); await expectText("Text to give");
  await page.click("[data-act=stripe-connect]").catch(() => {}); await goTo("give-riverside~75"); await page.waitForSelector("#give-btn:has-text('$75')");
});
await step("payment processors and a linked giving page", async () => {
  await goTo("admin-giving"); await expectText("Online payments"); await page.waitForSelector(".proc-list [data-p=square]"); await shot("46-giving-admin");
  await page.click("[data-act=processor-pick][data-p=stripe]"); await page.waitForSelector("#scrim .steps-list li >> nth=2");
  await page.fill("#scrim input[name=secret]", "sk_test_123"); await page.click("#scrim form button.btn.block");
  await page.waitForSelector("#scrim .err:has-text('your own website')"); await shot("47-connect-stripe");
  await page.click("[data-act=close-sheet]"); await sheetGone();
  await page.click("[data-act=processor-pick][data-p=paypal]"); await page.waitForSelector("#scrim input[name=clientId]"); await page.click("[data-act=close-sheet]"); await sheetGone();
  await page.click("[data-act=processor-pick][data-p=square]"); await page.waitForSelector("#scrim input[name=locationId]");
  await page.click("#scrim form button.btn.block"); await page.waitForSelector("#scrim .err:has-text('Fill in every box')"); await page.click("[data-act=close-sheet]"); await sheetGone();
  await page.selectOption("form[data-form=giving-link] select[name=service]", "pushpay");
  await page.fill("form[data-form=giving-link] input[name=url]", "pushpay.com/g/riverside"); await page.click("form[data-form=giving-link] button.btn:not([type=button])");
  await goTo("give"); await page.waitForSelector(".give-out:has-text('Give with Pushpay')");
  if ((await page.getAttribute(".give-out", "href")) !== "https://pushpay.com/g/riverside") throw new Error("giving link not made secure");
  if (await page.$("form[data-form=give]")) throw new Error("the test-mode form should give way to the church's giving page");
  await shot("48-give-link");
  await goTo("admin-giving"); await page.click("[data-act=giving-link-remove]"); await goTo("give"); await page.waitForSelector("form[data-form=give]");
});
await step("training checklist in the preview", async () => {
  await goTo("me"); await page.click("a.row[href='#training']"); await page.waitForSelector(".train-row");
  await goTo("connect"); await page.click("[data-act=prayer-new]"); await page.fill("#scrim textarea[name=text]", "Checklist prayer"); await sheetSubmit(); await sheetGone();
  await goTo("training"); await page.waitForSelector(".train-row.done >> text=Share a prayer request"); await shot("49-training");
});
await step("shared training church (browser-only here)", async () => {
  await goTo("church-riverside"); await goTo("admin-training"); await page.waitForSelector("form[data-form=training-create]");
  await page.click("form[data-form=training-create] button.btn.block"); await page.waitForSelector(".training-bar");
  await expectText("Invite link"); await shot("50-training-church");
  await goTo("home"); await expectText("Parking lot repaving");   // sample content
  await goTo("give"); await expectText("gifts here are pretend");
  await goTo("admin-giving"); await page.click("[data-act=processor-pick][data-p=square]"); await page.fill("#scrim input[name=token]", "anything");
  await page.click("#scrim form button.btn.block"); await page.waitForSelector(".proc-head .proc-mark.square");
  await goTo("admin-training"); await page.click("form[data-form=training-reset] button.btn"); await page.click("#scrim [data-act=training-reset-yes]");
  await page.waitForSelector("text=starts fresh");
  await goTo("admin-training"); await page.click("[data-act=training-delete]"); await page.click("#scrim [data-act=training-delete-yes]");
  await page.waitForFunction(() => !document.querySelector(".training-bar"));
  await goTo("church-riverside"); await goTo("admin-training"); await page.waitForSelector("form[data-form=training-create]");
});
await step("invite a friend by text or email", async () => {
  await goTo("home"); await page.click("[data-act=invite]"); await page.waitForSelector("#invite-sms");
  await page.fill("#invite-text", "Join me Sunday!");
  if (!/^sms:[?&]body=Join%20me%20Sunday!$/.test(await page.getAttribute("#invite-sms", "href"))) throw new Error("text message link is wrong");
  if (!/^mailto:\?subject=Join%20me%20at%20.+&body=Join%20me%20Sunday!$/.test(await page.getAttribute("#invite-mail", "href"))) throw new Error("email link is wrong");
  await page.click("[data-act=close-sheet]"); await sheetGone();
});
await step("lesson builder", async () => {
  // New lesson asks for the class, then a date on the class's calendar, then what to start from; a blank lesson needs a title.
  await goTo("docs-lesson"); await page.click("[data-act=new-doc]"); await page.waitForSelector("#scrim .lcal-day");
  const order = await page.evaluate(() => [...document.querySelectorAll("#scrim form > .field > span:first-child")].map((x) => x.textContent.trim().split(" ")[0]));
  if (order.join(",").indexOf("Class,Date,Start") !== 0) throw new Error(`New lesson should ask class, date, then start from: ${order}`);
  await sheetSubmit(); await page.waitForSelector("#scrim .err");
  await page.fill("#scrim input[name=title]", "God made everything"); await page.fill("#scrim input[name=passage]", "Genesis 1:1-5");
  await sheetSubmit(); await page.waitForSelector("text=Blocks"); await page.waitForFunction(() => document.body.textContent.includes("In the beginning"));
  await page.click('[data-act=dblock-new][data-type="question"]'); await page.fill("#scrim textarea[name=text]", "What did God make first?"); await sheetSubmit(); await sheetGone();
  await page.click("[data-act=doc-publish]");
});
await step("sample church shows the newest features", async () => {
  // The sample Family Library lesson fills itself in from the story, and the sample media library has photos.
  await goTo("build-riverside-doc-story"); await page.waitForFunction(() => document.body.textContent.includes("For parents"));
  const st = await page.evaluate(() => ({ v: __app.S.state.seedVersion, media: __app.S.list("mediaLibrary").length, pending: !!__app.S.get("docs", "riverside-doc-story").storyPending }));
  if (!st.v || st.media < 5 || st.pending) throw new Error(`sample data is missing the newest features: ${JSON.stringify(st)}`);
});
await step("lesson from a Bible story", async () => {
  // A new lesson that starts from the Family Library takes the story's title.
  // "Start from" is a search: each story shows its age editions and what it comes with before it's chosen.
  await goTo("docs-lesson"); await page.click("[data-act=new-doc]"); await page.waitForSelector('#scrim .sf-opt[data-value^="story:"]');
  await page.fill("#scrim input[name=sfq]", "Goliath"); await page.waitForSelector('#scrim .sf-opt[data-value="story:david"]'); await shot("23-story-search");
  const badges = await page.textContent('#scrim .sf-opt[data-value="story:david"] .sf-badges');
  if (!/Full lesson/.test(badges) || !/Ages 9–12/.test(badges) || !/Video/.test(badges)) throw new Error(`the story should show what it comes with: ${badges}`);
  // Picking a story builds the whole lesson with the story's title, straight into the editor.
  await page.click('#scrim .sf-opt[data-value="story:david"]');
  if (await page.isVisible("#scrim input[name=title]")) throw new Error("a library story brings its own title");
  await sheetSubmit(); await page.waitForFunction(() => location.hash.startsWith("#build-"));
  const built = await page.evaluate(() => { const d = __app.S.state.docs.find((x) => x.storyId === "david"); return d && { id: d.id, title: d.title, video: d.blocks.some((b) => b.type === "media" && b.url), craft: d.blocks.some((b) => b.label === "Craft"), coloring: d.blocks.some((b) => b.print) }; });
  if (built?.title !== "David and Goliath" || !built.video || !built.craft || !built.coloring) throw new Error(`the story should build the whole lesson: ${JSON.stringify(built)}`);
  // The plan screen can still rework it.
  await goTo(`storyplan-${built.id}~david`); await page.waitForSelector(".plan-list");
  if (!(await page.textContent('[data-act=story-len][aria-pressed="true"]')).includes("45")) throw new Error("lessons should default to 45 minutes");
  if (!(await page.textContent(".plan-list")).includes("12 min")) throw new Error("the 45-minute plan should give the craft 12 minutes");
  await page.click('[data-act=story-len][data-len="60"]'); await page.waitForFunction(() => document.querySelector(".plan-list").textContent.includes("15 min"));
  await page.click('[data-act=story-age][data-age="middle"]'); await page.waitForSelector('[data-act=story-age][data-age="middle"][aria-pressed="true"]'); await shot("24-story-plan");
  await page.uncheck('form[data-form=story-use] input[value="video"]'); await page.check('form[data-form=story-use] input[name=mode][value="replace"]');
  await page.click("form[data-form=story-use] button.btn"); await page.waitForFunction(() => location.hash.startsWith("#build-"));
  const doc = await page.evaluate(() => { const d = __app.S.state.docs.find((x) => x.storyId === "david"); return d && { title: d.title, passage: d.passage, types: d.blocks.map((b) => b.type), videos: d.blocks.filter((b) => b.type === "media" && b.url).length, text: JSON.stringify(d.blocks) }; });
  if (doc?.title !== "David and Goliath") throw new Error(`the story should name the lesson: ${doc?.title}`);
  if (!doc.text.includes("shepherd") || !doc.types.includes("question") || doc.videos) throw new Error(`the lesson should have the craft and questions, and no video: ${doc.types}`);
  if (!doc.text.includes("family-lib/david-older.webp")) throw new Error("ages 9–12 should use the older picture");
  await page.waitForFunction(() => document.body.textContent.includes("For parents"));
  // People without a story of their own offer their passages instead.
  await page.click('a[href^="#storylesson-"]'); await page.fill("#story-q", "Barnabas"); await page.waitForSelector("[data-act=story-passage]");
  await page.click("[data-act=story-passage]"); await page.waitForFunction(() => location.hash.startsWith("#build-"));
  if (!(await page.evaluate(() => __app.S.state.docs.find((x) => x.storyId === "david").passage)).startsWith("Acts")) throw new Error("a person's passage should become the lesson's passage");
  // Start from Lessons.church, with its public API standing in: program > study > lesson > version > outline.
  const lc = (body) => (r) => r.fulfill({ headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("https://api.lessons.church/programs/public", lc([{ id: "p1", name: "Kids Church", slug: "kids", age: "Elementary", shortDescription: "Weekly lessons" }]));
  await page.route("https://api.lessons.church/studies/public/program/p1", lc([{ id: "s1", name: "Heroes of Faith", slug: "heroes", lessonCount: 1 }]));
  await page.route("https://api.lessons.church/lessons/public/study/s1", lc([{ id: "l1", name: "Week 1", title: "Brave Esther", slug: "esther", verse: "Esther 4:14", bottomLine: "God puts us where we can help.", parentQuestion: "When did you help someone this week?" }]));
  await page.route("https://api.lessons.church/venues/public/lesson/l1", lc([{ id: "v1", name: "Elementary", sections: [{ id: "x2", name: "Large group", sort: 2, materials: "" }, { id: "x1", name: "Welcome game", sort: 1, materials: "Balloons, tape" }] }, { id: "v2", name: "Preschool", sections: [] }]));
  await page.click('a[href^="#lessonschurch-"]'); await page.click("[data-act=lc-program]"); await page.click("[data-act=lc-study]"); await page.click("[data-act=lc-lesson]");
  await page.waitForSelector("form[data-form=lc-use]"); await page.check('form[data-form=lc-use] input[name=mode][value=add]').catch(() => {});
  await page.click("form[data-form=lc-use] button.btn"); await page.waitForFunction(() => location.hash.startsWith("#build-"));
  const lcDoc = await page.evaluate(() => { const d = __app.S.state.docs.find((x) => x.lessonsChurch?.lessonId === "l1"); return d && d.blocks.map((b) => [b.type, b.label || b.title || "", b.text || b.ref || ""].join("|")); });
  if (!lcDoc || !lcDoc.some((b) => b.includes("lessons.church/kids/heroes/esther/")) || !lcDoc.some((b) => b.startsWith("keynote|") && b.includes("God puts us")) || lcDoc.findIndex((b) => b.includes("Welcome game")) > lcDoc.findIndex((b) => b.includes("Large group")) || !lcDoc.some((b) => b.includes("Balloons"))) throw new Error("Lessons.church outline: " + JSON.stringify(lcDoc));
});
await step("story video plays on the slide, and lessons delete", async () => {
  // The story's video is on the lesson's media block, and it plays on the presenter's main slide (muted there).
  const id = await page.evaluate(() => { const S = __app.S, { id: _, ...rest } = S.get("docs", "riverside-doc-story"); return S.add("docs", { ...structuredClone(rest), title: "Video check" }).id; });
  const url = await page.evaluate((id) => __app.S.get("docs", id).blocks.find((b) => b.type === "media" && b.url)?.url, id);
  if (!/youtube|vimeo/.test(url || "")) throw new Error(`the story lesson should carry a playable video link: ${url}`);
  await goTo(`present-doc-${id}`);
  for (let i = 0; i < 80 && !(await page.locator("#stage .slide-video:not([data-kids]) iframe").count()); i++) { await page.keyboard.press("ArrowRight"); await page.waitForTimeout(40); }
  const src = await page.getAttribute("#stage .slide-video:not([data-kids]) iframe", "src");
  if (!/autoplay=1/.test(src) || !/mute=1/.test(src)) throw new Error(`the video should autoplay, muted on the presenter's screen: ${src}`);
  // Delete from the list, after a confirmation.
  await goTo("docs-lesson");
  await page.click(`.doc-row [data-act=doc-delete-ask][aria-label="Delete Video check"]`); await page.waitForSelector("#scrim [data-act=doc-delete]");
  await page.click("#scrim [data-act=doc-delete]"); await page.waitForFunction((id) => !__app.S.get("docs", id), id);
  if (await page.locator('.doc-row [aria-label="Delete Video check"]').count()) throw new Error("the deleted lesson should leave the list");
});
await step("kids intro and credits open and close a children's lesson", async () => {
  // The intro plays first with the lesson's title and passage; the credits play last and name the lesson and teacher.
  await goTo("build-riverside-doc-story"); await page.waitForSelector(".kids-ends");
  await goTo("present-doc-riverside-doc-story"); await page.waitForSelector("#stage .kids-bookend iframe");
  const first = decodeURIComponent(await page.getAttribute("#stage .kids-bookend iframe", "src")).replace(/\+/g, " ");
  if (!first.includes("play=intro") || !first.includes("title=The lost sheep") || !first.includes("Luke 15:3-7") || !first.includes("mute=1")) throw new Error(`the first slide should be the intro with the title: ${first}`);
  for (let i = 0; i < 80 && !(await page.locator('#stage [data-title="Closing credits"] iframe').count()); i++) { await page.keyboard.press("ArrowRight"); await page.waitForTimeout(40); }
  const last = decodeURIComponent(await page.getAttribute('#stage [data-title="Closing credits"] iframe', "src")).replace(/\+/g, " ");
  if (!last.includes("play=outro") || !last.includes("TODAY'S LESSON : The lost sheep") || !/TEACHER : \S/.test(last)) throw new Error(`the last slide should be the credits: ${last}`);
  // The player itself takes the title (precompiled styles, no CDN), and a lesson can switch the intro off.
  const player = await page.context().newPage(); await player.goto(new URL("kids/intro.html?play=intro&title=Noah%27s%20Ark&ref=Genesis%206-9&mute=1&autoplay=0", page.url()).href);
  if ((await player.textContent("#ep-card-title")).trim() !== "Noah's Ark" || await player.locator("script[src*=tailwind]").count()) throw new Error("the kids player should show the lesson's title");
  await player.close();
  await goTo("build-riverside-doc-story"); await page.click("[data-act=kids-ends]");
  await page.waitForFunction(() => __app.S.get("docs", "riverside-doc-story").kidsBookends === false);
  await page.click("[data-act=kids-ends]"); await page.waitForFunction(() => __app.S.get("docs", "riverside-doc-story").kidsBookends === true);
});
await step("lessons leave out stage tools unless taught in the sanctuary", async () => {
  await goTo("present-doc-riverside-doc-story"); await page.waitForSelector("#stage");
  if (await page.locator('form[data-form=stage-msg], [data-act=pres-mode][data-mode="stage"], [data-route^="stage-"]').count()) throw new Error("a classroom lesson shouldn't show the stage tools");
  await page.evaluate(() => { __app.S.get("docs", "riverside-doc-story").stageTools = true; __app.S.save(); __app.render(); });
  await page.waitForSelector('form[data-form=stage-msg]');
  await page.evaluate(() => { delete __app.S.get("docs", "riverside-doc-story").stageTools; __app.S.save(); });
  // Sermons keep them.
  await goTo("present-service-riverside-svc-1"); await page.waitForSelector('form[data-form=stage-msg]');
});
await step("family page: coloring pages print, For parents goes home, parents see it", async () => {
  const blocks = await page.evaluate(() => __app.S.get("docs", "riverside-doc-story").blocks.map((b) => ({ type: b.type, show: b.show, home: !!b.home, print: !!b.print, title: b.title || b.caption || "" })));
  const coloring = blocks.find((b) => /^Coloring page/.test(b.title)), parents = blocks.find((b) => b.title === "For parents");
  if (!coloring || coloring.show || !coloring.print || !coloring.home) throw new Error(`the coloring page should be private, printable and sent home: ${JSON.stringify(coloring)}`);
  if (!parents || parents.show || !parents.home) throw new Error(`For parents should be private and sent home: ${JSON.stringify(parents)}`);
  // The builder shows the family page, and editing a block keeps the lesson's other settings.
  await goTo("build-riverside-doc-story"); await page.waitForSelector(".family-panel [data-act=family-edit]");
  await page.click(".family-panel [data-act=family-edit]");
  await page.fill("#scrim textarea[name=projects]", "Make a paper sheep and hide it for your family to find");
  await page.fill("#scrim textarea[name=links]", "Lost sheep song https://example.org/lost-sheep-song");
  await sheetSubmit(); await sheetGone();
  await page.click('[data-act=dblock-edit][data-i="1"]'); await sheetSubmit(); await sheetGone();
  if (await page.evaluate(() => __app.S.get("docs", "riverside-doc-story").kidsBookends === false)) throw new Error("saving a block shouldn't switch the kids intro off");
  // A parent of a child in the class sees it in the parent portal, with the coloring page to print.
  await page.evaluate(() => {
    const S = __app.S, me = S.me(), g = S.get("gatherings", S.get("docs", "riverside-doc-story").gatheringId);
    let kid = me.household.find((p) => p.kind === "child");
    if (!kid) { kid = { id: "kid-fam-test", name: "Ava", kind: "child", birth: "2018-04-02" }; me.household.push(kid); }
    if (!g.members.some((m) => m.childId === kid.id)) g.members.push({ userId: me.id, childId: kid.id, status: "member", joined: new Date().toISOString() });
    S.save();
  });
  await goTo("parents"); await page.waitForSelector('a[href="#familypage-riverside-doc-story"]');
  await page.click('a[href="#familypage-riverside-doc-story"]'); await page.waitForSelector(".fam-print");
  const text = await page.textContent("#app");
  for (const want of ["What we learned", "For parents", "Ask your child", "Take-home projects", "Make a paper sheep", "Print at home", "Read together", "Lost sheep song"]) if (!text.includes(want)) throw new Error(`the family page should include “${want}”`);
  await shot("25-family-page");
  // Printing builds a print page with the coloring page on it.
  await page.click(".fam-print [data-act=family-print]");
  await page.waitForFunction(() => [...document.querySelectorAll("iframe[srcdoc]")].some((f) => f.srcdoc.includes("coloring") || f.srcdoc.includes("<img")));
  // Printing mustn't leave the keyboard in the hidden print frame, where every key press would vanish.
  await page.waitForTimeout(1500);
  if (await page.evaluate(() => document.activeElement?.tagName === "IFRAME")) throw new Error("after printing, the keyboard should come back to the page");
});
await step("story backgrounds match the story on every slide", async () => {
  // The demo's Zacchaeus lesson uses the Zacchaeus pictures, in story order, with the words in each picture's open side.
  if (!(await page.evaluate(() => __app.S.can("build.lessons") && __app.S.can("present")))) { await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="admin"]'); await sheetGone(); }
  await goTo("build-riverside-doc-zacchaeus"); await page.waitForSelector(".bg-panel .bg-strip img");
  await goTo("present-doc-riverside-doc-zacchaeus"); await page.waitForSelector("#stage .slide");
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowLeft"); // from the first slide
  const seen = [];
  for (let i = 0; i < 40; i++) {
    const info = await page.evaluate(() => { const s = document.querySelector("#stage .slide"); const img = s?.querySelector(".slide-bg"); return { cls: s?.className || "", src: img?.getAttribute("src") || "" }; });
    if (info.src) seen.push(info);
    await page.keyboard.press("ArrowRight"); await page.waitForTimeout(30);
  }
  const scenes = [...new Set(seen.map((x) => x.src))];
  if (scenes.length < 4 || !scenes.every((x) => x.startsWith("family-lib/backgrounds/zacchaeus/"))) throw new Error(`the slides should walk through the Zacchaeus scenes: ${scenes.join(", ")}`);
  if (!seen.every((x) => /bgz-(left|right|center)/.test(x.cls) && /tone-(light|dark)/.test(x.cls))) throw new Error("each story picture should place the words and set their color");
  if (!seen.some((x) => /k-question/.test(x.cls) && x.src.endsWith("/08.jpg"))) throw new Error("questions should use the reflection scene");
  // One slide can take a different scene, and it keeps that scene's text placement.
  await goTo("slides-doc-riverside-doc-zacchaeus"); await page.click(".rows [data-act=slide-design] >> nth=0"); await page.waitForSelector("#scrim .bg-scene");
  await page.click('#scrim .bg-scene[data-url$="zacchaeus/03.jpg"]'); await sheetSubmit(); await sheetGone();
  const first = await page.evaluate(() => { const S = __app.S, d = S.get("docs", "riverside-doc-zacchaeus"); return Object.values(d.slideDesign || {})[0]?.bg; });
  if (!first?.endsWith("zacchaeus/03.jpg")) throw new Error(`the slide should keep the scene picked for it: ${first}`);
  // Another set, then off.
  await goTo("build-riverside-doc-zacchaeus"); await page.click(".bg-panel [data-act=bg-set-pick]"); await page.click('#scrim .bg-set[data-story="noah"]');
  await page.waitForFunction(() => __app.S.get("docs", "riverside-doc-zacchaeus").bgStory === "noah");
  await page.click('.bg-panel [data-act=bg-set-use][data-story=""]'); await page.waitForFunction(() => !__app.S.get("docs", "riverside-doc-zacchaeus").bgStory);
  // Start from shows which stories have pictures.
  await goTo("docs-lesson"); await page.click("[data-act=new-doc]"); await page.fill("#scrim input[name=sfq]", "Zacchaeus");
  await page.waitForSelector('#scrim .sf-opt[data-value="story:zacchaeus"]');
  if (!/Story pictures/.test(await page.textContent('#scrim .sf-opt[data-value="story:zacchaeus"]'))) throw new Error("Zacchaeus should show that it has story pictures");
  await page.keyboard.press("Escape");
});
await step("Phase 3 and 4 story pictures: all fifteen stories", async () => {
  // Every story in the background library matches a Family Library story; Joseph (no reflection scene) walks all nine.
  const sets = await page.evaluate(async () => (await (await fetch("family-lib/backgrounds.json")).json()).sets.map((x) => [x.story, x.scenes.length]));
  const lib = await page.evaluate(async () => (await (await fetch("family-lib/lessons.json")).json()).stories.map((x) => x.id));
  const missing = sets.filter(([id]) => !lib.includes(id));
  if (sets.length < 15 || missing.length) throw new Error(`each background set should match a story: ${sets.length} sets, unmatched ${missing}`);
  for (const id of ["red-sea", "samuel-hears-god", "jonah", "deborah", "friends-through-the-roof", "feeding-the-crowd", "joseph"]) if (!sets.some(([x, n]) => x === id && n === 9)) throw new Error(`${id} should have its nine scenes`);
  const id = await page.evaluate(() => { const S = __app.S, { id: _, ...rest } = S.get("docs", "riverside-doc-zacchaeus"); return S.add("docs", { ...structuredClone(rest), title: "Joseph check", bgStory: "joseph", storyId: "joseph", slideDesign: {}, date: "2027-03-07" }).id; });
  await goTo(`build-${id}`); await page.waitForSelector(".bg-panel .bg-strip img");
  if (await page.locator(".bg-panel .bg-strip figure").count() !== 9) throw new Error("the builder should show Joseph's nine scenes");
  await goTo(`present-doc-${id}`); await page.waitForSelector("#stage .slide"); for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowLeft");
  const seen = new Set();
  for (let i = 0; i < 40; i++) { const src = await page.evaluate(() => document.querySelector("#stage .slide .slide-bg")?.getAttribute("src") || ""); if (src) seen.add(src); await page.keyboard.press("ArrowRight"); await page.waitForTimeout(25); }
  if (seen.size < 4 || ![...seen].every((x) => x.startsWith("family-lib/backgrounds/joseph/"))) throw new Error(`the slides should walk Joseph's scenes: ${[...seen]}`);
  await page.evaluate((id) => __app.S.remove("docs", id), id);
});
await step("nothing runs off the side on a phone", async () => {
  // Screens that used to push the page sideways at phone width: lesson blocks, tab bars, long selects, the scheduler.
  const was = page.viewportSize(); await page.setViewportSize({ width: 375, height: 812 });
  try {
    for (const r of ["build-riverside-doc-zacchaeus", "build-riverside-doc-story", "teams", "schedule-matrix", "schedule-calendar", "rollcall", "admin-texting", "familypage-riverside-doc-story", "docs-lesson", "home", "admin"]) {
      await goTo(r); await page.waitForTimeout(150);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (extra > 0) throw new Error(`#${r} is ${extra}px wider than a phone screen`);
    }
    await goTo("teams");
    if (await page.evaluate(() => { const t = document.querySelector('.seg [aria-current="page"]'), bar = t?.closest(".seg"); if (!t) return false; const a = t.getBoundingClientRect(), b = bar.getBoundingClientRect(); return a.left < b.left - 1 || a.right > b.right + 1; })) throw new Error("the current tab should be in view");
  } finally { await page.setViewportSize(was); }
});
await step("lesson calendar: replace a lesson, unassigned drafts, library-only kids intro", async () => {
  // The calendar shows the picture of a lesson already planned; picking its day offers to replace it or pick again.
  const z = await page.evaluate(() => { const d = __app.S.get("docs", "riverside-doc-zacchaeus"); return { date: d.date, gid: d.gatheringId }; });
  await goTo("docs-lesson"); await page.click("[data-act=new-doc]"); await page.waitForSelector("#scrim .lcal-day");
  await page.selectOption("#scrim select[name=gatheringId]", z.gid);
  for (let i = 0; i < 4 && !(await page.locator(`#scrim .lcal-day[data-date="${z.date}"]`).count()); i++) await page.click('#scrim [data-act=lw-month][data-step="1"]');
  if (!(await page.locator(`#scrim .lcal-day.has[data-date="${z.date}"] img`).count())) throw new Error("a day with a lesson should show its picture");
  await page.click(`#scrim .lcal-day[data-date="${z.date}"]`); await page.waitForSelector("#scrim [data-act=lw-replace]");
  // Not choosing stops the save; Keep it clears the date.
  await page.fill("#scrim input[name=title]", "Jesus and Zacchaeus, take two"); await sheetSubmit(); await page.waitForSelector("#scrim .err");
  await page.click("#scrim [data-act=lw-replace]");
  if (!/saved as a draft with no date or time/.test(await page.textContent("#scrim .lw-clash"))) throw new Error("replacing should say the old lesson becomes an unassigned draft");
  await sheetSubmit(); await page.waitForFunction(() => location.hash.startsWith("#build-"));
  const after = await page.evaluate(() => { const d = __app.S.get("docs", "riverside-doc-zacchaeus"); return { date: d.date, time: d.time, g: d.gatheringId }; });
  if (after.date || after.time || after.g) throw new Error(`the replaced lesson should have no class, date or time: ${JSON.stringify(after)}`);
  // A blank lesson doesn't get the kids intro; a library one does.
  if (await page.locator(".kids-ends").count()) throw new Error("only Family Library lessons get the kids intro");
  // Opening the unassigned draft asks to assign it; assigning puts it back on a calendar.
  await goTo("docs-lesson"); await page.waitForSelector("text=Unassigned drafts");
  await goTo("build-riverside-doc-zacchaeus"); await page.waitForSelector("#scrim [data-act=doc-assign]");
  await page.click("#scrim [data-act=doc-assign]"); await page.waitForSelector("#scrim form[data-form=doc-assign] .lcal-day");
  await sheetSubmit(); await sheetGone();
  const back = await page.evaluate(() => { const d = __app.S.get("docs", "riverside-doc-zacchaeus"); return { date: d.date, g: d.gatheringId }; });
  if (!back.date || !back.g) throw new Error("assigning should give the lesson a class and date");
  if (!(await page.locator(".kids-ends").count())) throw new Error("the Family Library lesson keeps its kids intro");
});
await step("brand colors from the logo, banner pinch and lock, landing page colors", async () => {
  // A logo with navy, teal and a small gold cross on white: its brand colors are those three, not white or greys.
  await page.evaluate(() => {
    const cv = document.createElement("canvas"); cv.width = 400; cv.height = 140; const x = cv.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, 400, 140); x.fillStyle = "#0c2c4c"; x.beginPath(); x.arc(70, 70, 60, 0, 7); x.fill();
    x.fillStyle = "#14808a"; x.beginPath(); x.arc(70, 80, 38, 0, 7); x.fill(); x.fillStyle = "#e89a2c"; x.fillRect(64, 20, 12, 70); x.fillRect(48, 38, 44, 10);
    x.fillStyle = "#0c2c4c"; x.font = "bold 44px sans-serif"; x.fillText("RIVERSIDE", 140, 70);
    __app.S.updateChurch({ logo: cv.toDataURL("image/png") });
  });
  const was = page.viewportSize(); await page.setViewportSize({ width: 390, height: 844 });
  try {
    await goTo("admin-banner"); await page.waitForFunction(() => (__app.S.church().palette || []).length >= 3);
    const pal = await page.evaluate(() => __app.S.church().palette);
    const near = (hex, want) => { const a = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)), b = [1, 3, 5].map((k) => parseInt(want.slice(k, k + 2), 16)); return Math.hypot(...a.map((v, k) => v - b[k])) < 30; };
    if (!["#0c2c4c", "#14808a", "#e89a2c"].every((w) => pal.some((p) => near(p, w))) || pal.some((p) => /^#(f[0-9a-f]){3}$|^#(0[0-9a-f]){3}$/i.test(p))) throw new Error(`the logo's colors should be navy, teal and gold: ${pal}`);
    // The preview stays in view while the settings scroll.
    if (await page.evaluate(() => getComputedStyle(document.querySelector(".banner-preview-shell")).position) !== "sticky") throw new Error("the banner preview should stay in view on a phone");
    // Start from an unlocked banner (an earlier step locks pieces).
    await page.evaluate(() => { const b = __app.S.church().banner; if (b) { b.locked = false; (b.graphics || []).forEach((g) => { g.locked = false; }); if (b.text) b.text.locked = false; __app.S.save(); } });
    await page.click("[data-act=banner-discard]");
    await goTo("admin-banner"); await page.click('[data-act=banner-section][data-section="graphics"]');
    if (!(await page.locator('input[name="g0_color"][value="#e89a2c"], input[name="g0_color"]').evaluateAll((els) => els.some((e) => /^#e[0-9a-f]{5}$/i.test(e.value))))) throw new Error("graphics should offer the logo's colors");
    // Pinch a graphic in the preview to resize it.
    // Pinch the first graphic whose middle isn't under the words or logo.
    await page.evaluate(() => scrollTo(0, 0));
    const gi = await page.evaluate(() => [...document.querySelectorAll("#banner-preview .bn-graphic")].findIndex((g) => { const r = g.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === g; }));
    if (gi < 0) throw new Error("no graphic is free to pinch in the preview");
    const box = await page.locator("#banner-preview .bn-graphic").nth(gi).boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page), tp = (d) => [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }];
    const size0 = +(await page.inputValue(`input[name="g${gi}_size"]`));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: tp(12) });
    for (const d of [16, 22, 30]) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: tp(d) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    if (+(await page.inputValue(`input[name="g${gi}_size"]`)) <= size0) throw new Error(`pinching a graphic should make it bigger (${size0})`);
    // Lock it: its sliders stop, and dragging it doesn't move it.
    await page.click(".graphic-row >> nth=0 >> [data-act=banner-lock]");
    if (!(await page.isDisabled('input[name="g0_x"]'))) throw new Error("a locked graphic's sliders should be off");
    const x0 = await page.inputValue('input[name="g0_x"]'), b2 = await page.locator("#banner-preview .bn-graphic").first().boundingBox();
    await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2); await page.mouse.down(); await page.mouse.move(b2.x + 5, b2.y + 40, { steps: 5 }); await page.mouse.up();
    if (await page.inputValue('input[name="g0_x"]') !== x0) throw new Error("a locked graphic shouldn't move");
    // Text can take a logo color.
    await page.click('[data-act=banner-section][data-section="text"]');
    if (!(await page.locator('input[name=color][value^="#"]').count())) throw new Error("text should offer the logo's colors");
    await page.click("[data-act=banner-discard]");
    // Landing page: the accent and a tint from the logo.
    await goTo("admin-page"); await page.waitForSelector("form[data-form=landing-colors] [data-act=landing-accent]");
    await page.click("form[data-form=landing-colors] [data-act=landing-accent] >> nth=2");
    await page.click('form[data-form=landing-colors] input[name=tint] >> nth=1'); await page.click("form[data-form=landing-colors] button.btn");
    const lc = await page.evaluate(() => __app.S.church().landing);
    if (!lc.accent || !lc.tint) throw new Error(`landing colors should save: ${JSON.stringify(lc)}`);
    await goTo(`page-${await page.evaluate(() => __app.S.church().id)}`);
    if (!(await page.evaluate(() => getComputedStyle(document.querySelector(".public-page")).getPropertyValue("--brand").trim()))) throw new Error("the landing page should use its accent");
  } finally { await page.setViewportSize(was); }
});
await step("arrange a slide by hand, and put the footer in its own spot", async () => {
  // Edit slide: drag the words, resize them, zoom and move the story picture behind them.
  await page.evaluate(() => { const d = __app.S.get("docs", "riverside-doc-zacchaeus"); d.bgStory = "zacchaeus"; __app.S.save(); __app.render(); });
  await goTo("build-riverside-doc-zacchaeus");
  await page.waitForSelector(".bg-panel .bg-strip img", { state: "attached" }); // the story pictures have loaded
  await goTo("slides-doc-riverside-doc-zacchaeus"); await page.click(".rows [data-act=slide-design] >> nth=2"); await page.waitForSelector("#sa-stage .slide .slide-bg");
  await page.evaluate(() => document.querySelector("#sa-stage").scrollIntoView({ block: "center" })); await page.waitForTimeout(400);
  const st = await page.locator("#sa-stage").boundingBox(), mid = [st.x + st.width / 2, st.y + st.height / 2];
  await page.mouse.move(...mid); await page.mouse.down(); await page.mouse.move(mid[0] + 40, mid[1] + 20, { steps: 5 }); await page.mouse.up();
  await page.keyboard.down("Control"); await page.mouse.wheel(0, -120); await page.keyboard.up("Control"); await page.waitForTimeout(350);
  if (await page.isDisabled('[data-act=sa-mode][data-mode="photo"]')) throw new Error("this slide's story picture should be adjustable");
  await page.click('[data-act=sa-mode][data-mode="photo"]'); await page.mouse.move(...mid);
  await page.keyboard.down("Control"); await page.mouse.wheel(0, -200); await page.keyboard.up("Control"); await page.waitForTimeout(350);
  await page.click("#scrim form[data-form=slide-design] > button.btn"); await sheetGone();
  const design = await page.evaluate(() => Object.values(__app.S.get("docs", "riverside-doc-zacchaeus").slideDesign || {}).find((x) => x.words));
  if (!design?.words?.x || !(design.words.s > 1) || !(design.bgFit?.z > 1)) throw new Error(`the slide should keep its arranged words and photo: ${JSON.stringify(design)}`);
  // The presentation shows it that way.
  await goTo("present-doc-riverside-doc-zacchaeus"); await page.waitForSelector("#stage"); for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowLeft");
  for (let i = 0; i < 40 && !(await page.locator("#stage .slide.words-moved").count()); i++) { await page.keyboard.press("ArrowRight"); await page.waitForTimeout(30); }
  const shown = await page.evaluate(() => { const sl = document.querySelector("#stage .slide.words-moved"); return sl ? sl.className + " | " + (sl.querySelector(".slide-bg")?.getAttribute("style") || "no picture") : "none"; });
  if (!/scale\(/.test(shown)) throw new Error(`the slide should show its zoomed photo: ${shown}`);
  // Footer: drag the words to their own spot and pinch them bigger.
  await page.evaluate(() => { const f = __app.S.church().screenFooter || {}; __app.S.updateChurch({ screenFooter: { ...f, slides: true, website: true, text: "Wi-Fi: Guest" } }); });
  await goTo("admin-screenfooter"); await page.waitForSelector("#sfoot-preview .stage .sfoot-text");
  await page.evaluate(() => document.querySelector("#sfoot-preview .stage").scrollIntoView({ block: "center" })); await page.waitForTimeout(400);
  const t = await page.locator("#sfoot-preview .stage .sfoot-text").boundingBox();
  // Drag the words to the middle of the slide.
  const sb = await page.locator("#sfoot-preview .stage").first().boundingBox();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2); await page.mouse.down(); await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2, { steps: 6 }); await page.mouse.up();
  await page.keyboard.down("Control"); await page.mouse.wheel(0, -150); await page.keyboard.up("Control"); await page.waitForTimeout(300);
  await page.click("form[data-form=screen-footer] .btns .btn");
  const f = await page.evaluate(() => __app.S.church().screenFooter);
  if (f.position !== "custom" || !(f.textZoom > 1) || Math.abs(f.textAt.x - 50) > 6 || Math.abs(f.textAt.y - 50) > 6) throw new Error(`the footer should keep its own spot: ${JSON.stringify(f)}`);
  await page.evaluate(() => { const f = __app.S.church().screenFooter; __app.S.updateChurch({ screenFooter: { ...f, slides: false, position: "bottom-right" } }); });
});
await step("What's new only lists what this person can open", async () => {
  const asRole = (r) => page.evaluate((r) => { const S = __app.S, c = S.church(); if (r === "primary") c.ownerId = S.me().id; else { if (c.ownerId === S.me().id) c.ownerId = "u-dana"; S.membership(c.id).roleId = r; } delete S.state.whatsNewClosed; S.save(); __app.render(); }, r);
  // The card shows in the demo and training; here we check the rows it would list.
  const rows = () => page.evaluate(() => __app.whatsNewFor().map((x) => "#" + x[4]));
  try {
    await asRole("primary"); await goTo("home");
    const all = await rows();
    if (!all.includes("#admin-appearance") || !all.includes("#docs-lesson")) throw new Error(`the owner should see every update: ${all}`);
    // A member sees none of the leaders' tools.
    await asRole("member"); await goTo("home");
    const member = await rows();
    if (member.some((r) => /admin-|docs-|medialib/.test(r))) throw new Error(`a member shouldn't see tools they can't open: ${member}`);
    // Every row a member does see opens for them (no redirect).
    for (const r of member) { await goTo(r.slice(1)); if (await page.evaluate(() => location.hash) !== r) throw new Error(`${r} didn't open for a member`); }
    // A teacher sees lessons but not the church's appearance.
    await asRole("teacher"); await goTo("home");
    const teacher = await rows();
    if (!teacher.includes("#docs-lesson") || teacher.includes("#admin-appearance")) throw new Error(`a teacher should see lessons but not appearance: ${teacher}`);
  } finally { await asRole("primary"); }
});
await step("classes admin", async () => {
  await goTo("admin-gatherings"); await page.click("[data-act=admin-edit]:not([data-id])");
  await page.fill("#scrim input[name=name]", "Kindergarten, 11:00"); await page.check('#scrim input[name=days][value="0"]'); await page.fill("#scrim input[name=time]", "11:00");
  await page.fill("#scrim input[name=room]", "Room 106"); await page.fill("#scrim input[name=ageMin]", "5"); await page.fill("#scrim input[name=ageMax]", "6");
  await page.check('#scrim input[name=leaders][value="u-linda"]'); await sheetSubmit(); await sheetGone(); await expectText("Kindergarten, 11:00");
  await page.click("[data-act=admin-edit]:not([data-id])"); await page.fill("#scrim input[name=name]", "Baptism class"); await page.check('#scrim input[name=kind][value=once]', { force: true }); await sheetSubmit();
  await page.waitForSelector("#scrim .err"); await page.fill("#scrim input[name=date]", "2026-12-12"); await sheetSubmit(); await sheetGone();
});
await step("qr make and scan", async () => {
  await goTo("qr"); await page.selectOption("select[name=target]", "register-gathering-riverside-pre9"); await page.waitForSelector("#qr-card svg"); await shot("15-qr");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-act=qr-png]")]);
  const file = join(shots, "qr.png"); await dl.saveAs(file);
  await goTo("scan"); await page.setInputFiles("input[data-change=scan-file]", file);
  await page.waitForFunction(() => location.hash === "#gathering-riverside-pre9", null, { timeout: 8000 });
});
await step("admin content and roster", async () => {
  for (const k of ["news", "events", "sermons", "plans"]) { await goTo(`admin-${k}`); await page.click(`[data-act=admin-edit][data-kind=${k}] >> nth=1`); await sheetSubmit(); await sheetGone(); }
  for (const k of ["checkin", "giving", "prayer", "cards", "people"]) await goTo(`admin-${k}`);
  await goTo("live"); await goTo("ministry"); await shot("16-ministry");
});
await step("guided church registration and reusable setup checklist", async () => {
  const previous = await page.evaluate(() => __app.S.state.current);
  let created;
  try {
    await goTo("start");
    await page.getByRole("link", { name: "Use setup wizard" }).click();
    await page.locator("[data-guided-registration]").waitFor();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Enter your church's name." }).waitFor();
    await page.fill("input[name=name]", "Wizard Test Church");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.fill("input[name=locName0]", "Main campus");
    await page.fill("input[name=locAddress0]", "100 Main Street");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.uncheck('input[value="giving"][name="setupTopic"]');
    await page.check('input[value="printers"][name="setupTopic"]');
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    const checklist = page.locator("#setup-checklist");
    await checklist.getByRole("heading", { name: "Wizard Test Church setup checklist" }).waitFor();
    await checklist.getByRole("link", { name: "QZ Tray download" }).first().waitFor();
    if (await checklist.getByRole("heading", { name: "Giving", exact: true }).count()) throw new Error("An excluded feature is in the checklist");
    await page.evaluate(() => {
      window.print = () => {
        const printed = document.querySelector("#print-setup-checklist");
        window.__printedSetup = printed?.textContent.includes("Wizard Test Church");
        window.dispatchEvent(new Event("afterprint"));
      };
    });
    await page.getByRole("button", { name: "Print or save as PDF" }).click();
    if (!(await page.evaluate(() => window.__printedSetup))) throw new Error("Print did not receive the selected checklist");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download checklist" }).click()]);
    if (download.suggestedFilename() !== "wizard-test-church-setup-checklist.html") throw new Error("Unexpected checklist download name");
    if (!readFileSync(await download.path(), "utf8").includes("https://qz.io/download/")) throw new Error("Provider link missing from downloaded checklist");
    await page.getByRole("button", { name: "Create church account" }).click();
    await page.getByRole("heading", { name: "Church setup wizard" }).waitFor();
    created = await page.evaluate(() => __app.S.state.current);
    if (await page.evaluate(() => __app.S.on("giving"))) throw new Error("Giving was enabled despite being excluded");
    await page.getByRole("link", { name: /Giving Open setup guide/ }).click();
    await page.getByRole("link", { name: "Stripe" }).waitFor();
    await page.getByRole("button", { name: "Add to checklist" }).click();
    await page.locator('[data-change="setup-complete"]').first().check();
    await page.getByRole("button", { name: "Enable feature for members" }).click();
    await goTo("admin-setupchecklist");
    await checklist.getByRole("heading", { name: "Giving", exact: true }).waitFor();
    if (!(await checklist.textContent()).includes("☑ Create giving funds")) throw new Error("Completed step missing from checklist");
    if (!(await page.evaluate(() => __app.S.on("giving")))) throw new Error("Feature did not enable");
  } finally {
    await page.evaluate(({ previous, created }) => {
      const { S } = __app;
      if (created) {
        delete S.state.churches[created];
        S.state.memberships = S.state.memberships.filter((m) => m.churchId !== created);
      }
      S.setCurrent(previous);
    }, { previous, created });
    await goTo("home");
  }
});
await step("register a church", async () => {
  await goTo("start"); await page.fill("input[name=name]", "Grace Point Church");
  await page.fill("input[name=locName0]", "Downtown"); await page.fill("input[name=locCode0]", "DT");
  await page.click("[data-act=add-start-loc]"); await page.fill("input[name=locName1]", "Westside"); await page.fill("input[name=locCode1]", "dt");
  await page.click("form[data-form=start-church] button.btn:not([type=button])"); await page.waitForSelector("form[data-form=start-church] .err");
  await page.fill("input[name=locCode1]", "WEST"); await page.check('input[name=locVis1][value=private]', { force: true });
  await page.click("form[data-form=start-church] button.btn:not([type=button])"); await page.waitForSelector("text=Getting started");
  await expectText("Primary: Wes Parker (you)");
  for (const h of ["home", "word", "plans", "notes", "events", "connect", "classes", "groups", "directory", "give", "history", "checkin", "live", "alerts", "me", "chat", "parents", "admin-roles", "admin-locations", "admin-page"]) await goTo(h);
  await shot("17-new-church");
});
await step("approvals: requests notify everyone who can approve; volunteers can be pre-approved", async () => {
  await goTo("home"); await page.click("[data-act=open-switcher]"); await page.click('#scrim [data-id="riverside"]'); await page.waitForSelector(".home-top");
  // Act as different people at Riverside, and put things back afterwards.
  const before = await page.evaluate(() => { const S = __app.S, c = S.church(); return { owner: c.ownerId, role: S.membership(c.id).roleId }; });
  const asRole = (r) => page.evaluate((r) => { const S = __app.S, c = S.church(); if (r === "primary") c.ownerId = S.me().id; else { if (c.ownerId === S.me().id) c.ownerId = "u-dana"; S.membership(c.id).roleId = r; } S.save(); __app.render(); }, r);
  await asRole("primary"); await goTo("admin-approvals"); await expectText("Review every request"); await shot("60-approvals");
  if (!(await page.isChecked('input[name=pre][value=none]'))) throw new Error("volunteer requests should be reviewed by default");
  // A member asks to join a team: it's a request, and everyone who schedules teams hears about it.
  await asRole("member");
  const me = await page.evaluate(() => __app.S.me().id);
  await goTo("serving"); const team = await page.getAttribute("[data-act=team-join]", "data-team");
  await page.click(`[data-act=team-join][data-team="${team}"]`); await page.waitForSelector("#scrim form[data-form=team-request]");
  if (!(await page.isChecked("#scrim input[name=notifyApprovers]"))) throw new Error("notifying approvers should be on by default");
  await page.fill("#scrim input[name=note]", "I can run slides"); await shot("61-team-request"); await sheetSubmit(); await sheetGone();
  await expectText("Requested");
  // That request becomes someone else's (a person who can't approve it), and this person sends one of their own.
  const other = await page.evaluate((t) => { const S = __app.S; const free = S.members().map((m) => m.userId).filter((u) => u !== S.me().id && S.user(u) && !S.list("teamMembers").some((m) => m.team === t && m.userId === u));
    return free.find((u) => !S.role("riverside", u)?.perms?.["schedule.teams"]) || free[0]; }, team);
  if (!other) throw new Error("no other member to send the request as");
  await page.evaluate(([t, o]) => { const S = __app.S; S.list("teamMembers").find((m) => m.team === t && m.userId === S.me().id && m.status === "requested").userId = o; S.save(); __app.render(); }, [team, other]);
  await page.click(`[data-act=team-join][data-team="${team}"]`); await page.waitForSelector("#scrim form[data-form=team-request]"); await sheetSubmit(); await sheetGone();
  const asked = await page.evaluate(() => __app.S.state.notifications.filter((n) => /wants to serve/.test(n.title)).map((n) => n.userId));
  const schedulers = await page.evaluate(() => __app.S.members().map((m) => m.userId).filter((u) => __app.S.role("riverside", u)?.perms?.["schedule.teams"]));
  if (!asked.length || asked.includes(me) || schedulers.some((u) => u !== me && !asked.includes(u))) throw new Error(`not every scheduler was notified: ${asked} vs ${schedulers}`);
  // Joining a group whose leader approves: the leaders (and class managers) hear about it, unless the box is unticked.
  const groupAsks = () => page.evaluate(() => __app.S.state.notifications.filter((n) => /Request to join Couples/.test(n.title)).length), asksBefore = await groupAsks();
  await goTo("gathering-riverside-couples"); await page.click("[data-act=g-register]"); await page.waitForSelector("#scrim input[name=notifyApprovers]");
  if (!(await page.$("#scrim input[name=who]:checked"))) await page.check("#scrim input[name=who] >> nth=0");
  await page.uncheck("#scrim input[name=notifyApprovers]"); await sheetSubmit(); await sheetGone();
  if ((await groupAsks()) !== asksBefore) throw new Error("approvers were notified though the box was unticked");
  // A teacher's room request goes to everyone who manages rooms. (Teachers manage classes and groups here, so becoming
  // one approves this person's own waiting group request: nobody approves their own request by hand.)
  const toldBefore = await page.evaluate((u) => __app.S.state.notifications.filter((n) => n.userId === u && /Approved automatically/.test(n.body)).length, me);
  const groupAsked = () => page.evaluate((u) => __app.S.get("gatherings", "riverside-couples").members.filter((m) => m.userId === u && m.status === "requested").length, me);
  if (!(await groupAsked())) throw new Error("a member's request to join the group should wait");
  await asRole("teacher");
  await goTo("rooms"); await page.click("[data-act=room-request] >> nth=0"); await page.fill("#scrim input[name=title]", "Teachers' prayer");
  await page.fill("#scrim input[name=date]", await page.evaluate(() => __app.isoAdd(__app.today(), 9)));
  await page.fill("#scrim input[name=start]", "06:00"); await page.fill("#scrim input[name=end]", "06:45");
  if (!(await page.isChecked("#scrim input[name=notifyApprovers]"))) throw new Error("the room request should notify approvers by default");
  await sheetSubmit(); await sheetGone();
  const roomAsked = await page.evaluate(() => __app.S.state.notifications.filter((n) => /Room request/.test(n.title) && /Teachers' prayer/.test(n.body)).length);
  if (!roomAsked) throw new Error("nobody heard about the room request");
  // Now this person can approve all three kinds of request. Their own waiting requests (the team, the group and the room)
  // are approved automatically, and they're told. Someone else's request still waits for them.
  const mine = () => page.evaluate(([t, u]) => { const S = __app.S; return {
    team: S.list("teamMembers").find((m) => m.team === t && m.userId === u)?.status || "on",
    group: S.get("gatherings", "riverside-couples").members.some((m) => m.userId === u && m.status === "requested") ? "requested" : "in",
    room: S.list("bookings").find((b) => b.title === "Teachers' prayer")?.status,
    told: S.state.notifications.filter((n) => n.userId === u && /Approved automatically/.test(n.body)).length }; }, [team, me]);
  const waiting = await mine();
  if (waiting.team !== "requested" || waiting.room !== "requested") throw new Error(`the requests should be waiting first: ${JSON.stringify(waiting)}`);
  await asRole("primary"); await page.waitForTimeout(150);
  const after = await mine();
  if (after.team !== "on" || after.group !== "in" || after.room !== "approved") throw new Error(`an approver's own requests weren't approved automatically: ${JSON.stringify(after)}`);
  if (after.told - toldBefore !== 3) throw new Error(`the approver wasn't told about each automatic approval (${after.told - toldBefore})`);
  // A new request from someone who can approve it never waits: a group that approves each request just registers them,
  await goTo("gathering-riverside-couples");
  while (await page.$("[data-act=g-unregister]")) { await page.click("[data-act=g-unregister]"); await page.waitForTimeout(150); }
  await expectText("you're in as soon as you register"); await page.click("[data-act=g-register]"); await page.waitForSelector("#scrim form[data-form=g-register]");
  if (await page.$("#scrim input[name=notifyApprovers]")) throw new Error("an approver was offered to notify approvers about their own sign-up");
  if (!(await page.$("#scrim input[name=who]:checked"))) await page.check("#scrim input[name=who] >> nth=0");
  await sheetSubmit(); await sheetGone(); await expectText("Registered");
  if ((await mine()).group !== "in" || !(await page.evaluate((u) => __app.S.get("gatherings", "riverside-couples").members.some((m) => m.userId === u), me))) throw new Error("an approver's own sign-up had to wait");
  // and a room is booked on the spot.
  await goTo("rooms"); await page.click("[data-act=room-request] >> nth=0"); await page.waitForSelector("#scrim form");
  if (!/booked as soon as you save/.test(await page.textContent("#scrim"))) throw new Error("the room form doesn't say an approver's booking is immediate");
  await shot("62b-approver-books"); await page.click("#scrim [data-act=close-sheet]"); await sheetGone();
  // Approve the other person's volunteer request; they hear back and are on the team.
  await goTo("admin"); await expectText("waiting"); await goTo("teams"); await expectText("Asking to serve"); await expectText("I can run slides"); await shot("62-asking-to-serve");
  await page.click("[data-act=team-approve]"); await page.waitForTimeout(150);
  if (!(await page.evaluate(([u, t]) => __app.S.list("teamMembers").some((m) => m.team === t && m.userId === u && !m.status), [other, team]))) throw new Error("approving didn't put them on the team");
  if (!(await page.evaluate(([u, t]) => __app.S.state.notifications.some((n) => n.userId === u && n.title === `You're on the ${t} team`), [other, team]))) throw new Error("the volunteer wasn't told");
  // Pre-approve chosen people: now this person joins a team straight away.
  await goTo("admin-approvals"); await page.check('input[name=pre][value=some]'); await page.check(`input[name=people][value="${me}"]`);
  await page.click("form[data-form=approvals-save] button.btn"); await page.waitForTimeout(150);
  await asRole("member");
  await goTo("serving"); const team2 = await page.getAttribute("[data-act=team-join]", "data-team"); await page.click(`[data-act=team-join][data-team="${team2}"]`); await page.waitForTimeout(150);
  if (await page.$("#scrim form[data-form=team-request]")) throw new Error("a pre-approved person still had to ask");
  if (!(await page.evaluate(([u, t]) => __app.S.list("teamMembers").some((m) => m.team === t && m.userId === u && !m.status), [me, team2]))) throw new Error("the pre-approved person isn't on the team");
  await asRole("primary"); await goTo("admin-approvals"); await page.check('input[name=pre][value=none]'); await page.click("form[data-form=approvals-save] button.btn"); await page.waitForTimeout(150);
  await page.evaluate((b) => { const S = __app.S, c = S.church(); c.ownerId = b.owner; S.membership(c.id).roleId = b.role; S.save(); __app.render(); }, before);
});
await step("screens: schedules, the remote, screen health and playing without internet", async () => {
  // A schedule: every day, all day, the hallway playlist on the lobby screen.
  await goTo("devices"); await page.waitForSelector("text=Screen health");
  await page.click('[data-act=device-open][data-id="dev-lobby"]'); await page.click("#scrim [data-act=dev-sched-add]");
  await page.evaluate(() => { const f = document.querySelector("#scrim form"); for (let k = 0; k < 7; k++) f.querySelector(`[name=sch0_d${k}]`).checked = true; f.querySelector("[name=sch0_from]").value = "00:00"; f.querySelector("[name=sch0_to]").value = "23:59"; f.querySelector("[name=sch0_pl]").value = "sign-hall"; });
  await page.click("#scrim form .btns .btn:not(.danger)"); await sheetGone();
  const health = await page.textContent("section:has(h2:has-text('Screen health'))");
  if (!/Lobby screen\s*Playing Upstairs hallway, on its schedule/.test(health.replace(/\s+/g, " "))) throw new Error(`the lobby screen should play the hallway playlist on its schedule: ${health.replace(/\s+/g, " ").slice(0, 200)}`);
  // The remote: play the lobby playlist for an hour, skip, pause, then back to the schedule.
  await goTo("screenremote-dev-lobby"); await page.waitForSelector(".remote-btns");
  await page.selectOption("form[data-form=remote-play] select[name=playlistId]", "sign-lobby"); await page.click("form[data-form=remote-play] .btn");
  await page.waitForFunction(() => __app.S.get("devices", "dev-lobby").control?.playlistId === "sign-lobby");
  const c1 = await page.textContent(".remote-count"); await page.click("[data-act=remote][data-do=next]"); await page.waitForTimeout(150);
  if (await page.textContent(".remote-count") === c1) throw new Error("Next should move the screen on");
  await page.click("[data-act=remote][data-do=pause]");
  if (!(await page.evaluate(() => __app.S.get("devices", "dev-lobby").control?.pausedAt))) throw new Error("Pause should pause the screen");
  await page.click("text=Back to the schedule");
  if (await page.evaluate(() => __app.S.get("devices", "dev-lobby").control)) throw new Error("Back to the schedule should clear the remote's changes");
  await page.evaluate(() => { __app.S.get("devices", "dev-lobby").settings.schedule = []; __app.S.save(); });
  // Playing without internet: the service worker saves a screen's pictures and serves them offline.
  const ok = await page.evaluate(async () => {
    if (!navigator.serviceWorker) return "no service worker";
    const reg = await navigator.serviceWorker.ready; const sw = navigator.serviceWorker.controller || reg.active;
    const urls = ["icons/icon-192.png", "family-lib/backgrounds/zacchaeus/01.jpg"].map((u) => new URL(u, location.href).href);
    const res = await new Promise((done) => { const ch = new MessageChannel(); ch.port1.onmessage = (e) => done(e.data); sw.postMessage({ type: "ofc-cache", urls }, [ch.port2]); setTimeout(() => done(null), 8000); });
    const keys = (await (await caches.open("our-faithful-screen-media")).keys()).map((r) => r.url);
    return JSON.stringify({ res, keys: keys.length });
  });
  if (!/"saved":2/.test(ok)) throw new Error(`a screen's pictures should be saved for offline: ${ok}`);
  if (await page.evaluate(() => !!navigator.serviceWorker.controller)) {
    await page.context().setOffline(true);
    const off = await page.evaluate(async () => { try { const r = await fetch("family-lib/backgrounds/zacchaeus/01.jpg"); return r.ok ? (await r.blob()).size : r.status; } catch (e) { return String(e); } });
    await page.context().setOffline(false);
    if (!(off > 1000)) throw new Error(`a saved picture should load without internet: ${off}`);
  }
});

await step("a video, website or file on the display", async () => {
  if (!(await page.evaluate(() => !!window.__app))) { await page.goto(base + "?debug#home"); await page.waitForSelector("#app"); }
  const key = await page.evaluate(() => { const S = __app.S; S.setCurrent("riverside"); S.state.churches.riverside.ownerId = S.me().id; S.save(); const p = S.list("services").sort((a, b) => b.date.localeCompare(a.date))[0]; return `service-${p.id}`; });
  const d = await ctx.newPage(); await d.setViewportSize({ width: 1280, height: 720 }); await d.goto(base + `#display-${key}`); await d.waitForSelector(".display");
  await goTo(`present-${key}`); await page.waitForSelector("[data-act=pres-media]");
  // A video link: YouTube plays in its own player.
  await page.click("[data-act=pres-media]"); await page.fill('#scrim form:nth-of-type(1) input[name=url]', "https://youtu.be/dQw4w9WgXcQ"); await page.click("#scrim form:nth-of-type(1) button");
  await d.waitForSelector('iframe.media-fill[src^="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"]'); await expectText("On the display:");
  // The slides can move underneath without restarting what's playing.
  const frame = await d.$eval("iframe.media-fill", (f) => f.dataset.mediaId); await page.keyboard.press("ArrowRight"); await page.waitForTimeout(300);
  if ((await d.$eval("iframe.media-fill", (f) => f.dataset.mediaId)) !== frame) throw new Error("moving a slide restarted the video");
  // A website.
  await page.click("[data-act=pres-media]"); await page.fill('#scrim form:nth-of-type(2) input[name=url]', "example.org/welcome"); await page.click("#scrim form:nth-of-type(2) button");
  await d.waitForSelector('iframe.media-fill[sandbox][src="https://example.org/welcome"]');
  await page.click("[data-act=pres-media]"); await page.fill('#scrim form:nth-of-type(2) input[name=url]', "not a site"); await page.click("#scrim form:nth-of-type(2) button"); await page.waitForSelector("#scrim .err"); await page.click("#scrim [data-act=close-sheet]"); await sheetGone();
  // A picture from this device reaches the display.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.click("[data-act=pres-media]"); await page.setInputFiles("#scrim input[type=file]", { name: "welcome.png", mimeType: "image/png", buffer: png });
  await d.waitForSelector('img.media-fill[src^="data:image/jpeg"]'); await expectText("welcome.png");
  await d.screenshot({ path: join(shots, "78-display-media.png") }); await shot("79-presenter-media");
  // A display opened afterwards asks for the file and gets it.
  const late = await ctx.newPage(); await late.goto(base + `#display-${key}`); await late.waitForSelector(".display");
  await page.keyboard.press("ArrowLeft"); await late.waitForSelector('img.media-fill[src^="data:image/jpeg"]', { timeout: 8000 }); await late.close();
  // Back to the slides.
  await page.click("[data-act=pres-media-off]"); await d.waitForSelector(".display .slide");
  if (await d.$(".media-fill")) throw new Error("the media stayed on the display");
  await d.close(); await goTo("home");
});
await step("attendance, dates, campaigns, email and the activity log", async () => {
  if (!(await page.evaluate(() => !!window.__app))) { await page.goto(base + "?debug#home"); await page.waitForSelector("#app"); }
  // A service that started five minutes ago, and this person as the primary account holder.
  const other = await page.evaluate(() => { const S = __app.S; S.setCurrent("riverside"); const c = S.church(); c.ownerId = S.me().id; sessionStorage.removeItem("our-faithful-presence-asked"); S.state.prefs.askPresence = true;
    const t = new Date(Date.now() - 5 * 60e3), l = c.locations[0]; l.services = [{ day: __app.zp(t).dow, time: __app.hhmmOf(t), label: "Test gathering" }, ...l.services.filter((x) => x.label !== "Test gathering")];
    S.state.presence = []; S.save(); return S.members().map((m) => S.user(m.userId)).find((u) => u && u.id !== S.me().id); });
  // Opening the app during the service asks whether you're here.
  await goTo("me"); await goTo("home"); await page.waitForSelector("#scrim [data-act=presence-yes]", { timeout: 4000 }); await shot("80-presence-prompt");
  await page.click("#scrim [data-act=presence-yes]"); await sheetGone();
  if ((await page.evaluate(() => __app.S.list("presence").filter((p) => p.userId === __app.S.me().id && p.via === "self").length)) !== 1) throw new Error("the person wasn't marked as here");
  await goTo("me"); await goTo("home"); await page.waitForTimeout(1100); if (await page.$("#scrim")) throw new Error("asked again after answering");
  // Your own card, and a greeter scanning someone else's.
  await goTo("here"); await page.waitForSelector(".my-card svg"); await expectText("You're marked as here"); await shot("81-my-attendance");
  await goTo(`here-${other.id}`); await expectText("is marked as here."); await page.evaluate(() => __app.render()); await page.waitForTimeout(90); await expectText("was already marked");
  // Ticking people off a list, and the report.
  await goTo("rollcall"); await expectText("2 of "); await page.locator(".roll-list input:not(:checked)").first().click(); await expectText("3 of "); await shot("82-rollcall");
  await page.evaluate((id) => { const S = __app.S; S.add("presence", { userId: id, name: "x", serviceKey: "2026-01-04T10:00@riverside-main", date: "2026-01-04", locationId: "riverside-main", via: "list", at: "2026-01-04T10:00:00Z" });
    const p = S.list("presence").find((x) => x.userId === id && x.date > "2026-02"); if (p) S.remove("presence", p.id); }, other.id);
  await goTo("reports-attendance"); await page.waitForSelector('[data-act=report-csv][data-id=away]'); await expectText("Not seen in 4 weeks"); await expectText(other.name); await shot("83-attendance-report");
  // Dates: your own, and the dashboard shows what's coming.
  await goTo("dates"); const soon = await page.evaluate(() => `1985-${__app.isoAdd(__app.today(), 3).slice(5)}`);
  await page.fill("form[data-form=date-add] input[name=date]", soon); await page.click("form[data-form=date-add] button"); await expectText("Birthday"); await shot("84-my-dates");
  await goTo("dashboard"); await expectText("Birthdays and milestones");
  // A pledge campaign: made by staff, pledged to from Give, shown on the dashboard.
  await goTo("admin-campaigns"); await page.click("[data-act=campaign-edit]"); await page.fill("#scrim input[name=name]", "New roof"); await page.fill("#scrim input[name=goal]", "20000"); await page.click("#scrim form button.btn"); await sheetGone(); await expectText("New roof");
  await goTo("give"); await page.click('.campaign:has-text("New roof") [data-act=pledge]'); await page.fill("#scrim input[name=amount]", "1200"); await page.click("#scrim form button.btn"); await sheetGone(); await expectText("Your pledge: $1,200"); await shot("85-give-campaign");
  await goTo("admin-campaigns"); await expectText("pledged by 1 person"); await page.waitForSelector('[data-act=report-csv][data-id=pledges]'); await shot("86-admin-campaigns");
  await goTo("dashboard"); await expectText("Pledge campaigns");
  // Email to a group (practice here: nothing is sent, but it's logged).
  await goTo("admin-email"); await expectText("Everyone ("); await page.fill("form[data-form=email-send] input[name=subject]", "Workday Saturday"); await page.fill("form[data-form=email-send] textarea", "Bring gloves."); await shot("87-email");
  await page.click("form[data-form=email-send] button"); await expectText("Workday Saturday");
  if (!(await page.evaluate(() => __app.emailAudiences().some(([k]) => k === "away")))) throw new Error("no 'not seen in 4 weeks' audience");
  // The activity log has what just happened.
  await goTo("admin-activity"); await page.waitForSelector('[data-act=report-csv][data-id=activity]'); await expectText("Started the campaign New roof"); await expectText("Pledged to New roof"); await expectText("Emailed"); await shot("88-activity");
  // A member without the permissions sees none of the staff screens.
  await page.evaluate(() => { const S = __app.S, c = S.church(); c.ownerId = "someone-else"; const m = S.membership(c.id, S.me().id); m._was = m.roleId; m.roleId = c.roles.find((r) => r.rank <= 10 || r.id === "member").id; S.save(); });
  await goTo("home");
  for (const [h, mark] of [["admin-activity", "newest first"], ["admin-email", "Each person gets their own copy"], ["admin-campaigns", "Set a goal for a fund"], ["rollcall", "marked as here."]]) { await goTo(h); await page.waitForTimeout(120); if ((await text()).includes(mark)) throw new Error(`a member reached #${h}`); }
  await page.evaluate(() => { const S = __app.S, c = S.church(); c.ownerId = S.me().id; const m = S.membership(c.id, S.me().id); m.roleId = m._was; delete m._was; S.save(); });
  await goTo("home");
});
await step("campus map, first-time visitors and the welcome message", async () => {
  if (!(await page.evaluate(() => !!window.__app))) { await page.goto(base + "?debug#home"); await page.waitForSelector("#app"); }
  await page.evaluate(() => { const S = __app.S; S.setCurrent("riverside"); const c = S.church(); c.ownerId = S.me().id; const l = c.locations[0]; l.map = null; delete c.welcome; S.save(); });
  // Drawing the map: add places, name one, resize it, drag it.
  await goTo("admin-map"); await page.waitForSelector("svg.campus-map.editing");
  await page.click('[data-act=map-add][data-type=worship]'); await page.waitForSelector("form.map-edit"); await page.fill("form.map-edit input[name=name]", "Sanctuary");
  await page.click('[data-act=map-size][data-d="w+"]'); await page.fill("form.map-edit input[name=note]", "Services meet here."); await page.click("form.map-edit button.btn:not(.ghost):not(.danger)");
  await page.click('[data-act=map-add][data-type=restroom]'); await page.click("form.map-edit button.btn:not(.ghost):not(.danger)");
  const before = await page.evaluate(() => { const it = __app.S.church().locations[0].map.items[1]; return { id: it.id, x: it.x, y: it.y }; });
  await page.evaluate(() => window.scrollTo(0, 0)); await page.locator("svg.campus-map").scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -120));
  const box = await page.locator(`[data-place="${before.id}"] rect`).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 10, box.y + box.height / 2 + 120, { steps: 6 }); await page.mouse.up();
  const after = await page.evaluate((id) => { const it = __app.S.church().locations[0].map.items.find((i) => i.id === id); return { x: it.x, y: it.y }; }, before.id);
  if (after.y <= before.y) throw new Error(`dragging didn't move the place (${before.y} -> ${after.y})`);
  await page.click('svg.campus-map rect:first-child', { position: { x: 4, y: 4 } }).catch(() => {}); await shot("89-map-builder");
  const san = await page.evaluate(() => __app.S.church().locations[0].map.items[0]); if (san.name !== "Sanctuary" || san.w !== 11) throw new Error("the place wasn't saved as edited");
  // A visitor finds a place.
  await goTo(`map-${await page.evaluate(() => __app.S.church().locations[0].id)}`); await page.waitForSelector("svg.campus-map:not(.editing)"); await expectText("Find a place");
  await page.fill("[data-input=map-find]", "rest"); await page.waitForFunction(() => document.querySelectorAll("#map-list .row").length === 1);
  await page.fill("[data-input=map-find]", ""); await page.locator("#map-list .row", { hasText: "Sanctuary" }).click(); await expectText("Services meet here."); await page.waitForSelector(".campus-map .place.on"); await shot("90-map");
  await goTo("home"); await expectText("Campus map");
  // Settings for the welcome: a bad link is refused, a good one saves.
  await goTo("admin-welcome"); await page.fill("form[data-form=welcome-save] textarea[name=links]", "Bad one | javascript:alert(1)"); await page.click("form[data-form=welcome-save] button.btn:not(.ghost)"); await page.waitForSelector("form[data-form=welcome-save] .err");
  await page.fill("form[data-form=welcome-save] input[name=title]", "Hello from {church}"); await page.fill("form[data-form=welcome-save] textarea[name=links]", "Plan your visit | #visit\nOur website | https://example.org");
  await page.click("[data-act=welcome-preview]"); await page.waitForSelector("#scrim"); await page.waitForFunction(() => document.querySelector("#scrim")?.textContent.includes("Hello from Riverside Community Church")); await page.click("#scrim [data-act=close-sheet]"); await sheetGone();
  await page.click("form[data-form=welcome-save] button.btn:not(.ghost)"); await shot("91-welcome-settings");
  // Someone joins: asked if it's their first visit, fills in the card, lands on Plan your visit with the welcome.
  await page.evaluate(() => { const S = __app.S, c = S.church(); c.ownerId = "someone-else"; S.state.memberships = S.state.memberships.filter((m) => !(m.churchId === c.id && m.userId === S.me().id)); S.state.cards = S.state.cards.filter((x) => !x.firstVisit); sessionStorage.setItem("our-faithful-presence-asked", JSON.stringify(["x"])); S.me().prefs && (S.me().prefs.askPresence = false); S.save(); });
  await goTo("church-riverside"); await page.evaluate(() => __app.render()); await page.click("[data-act=join-church]");
  await page.waitForSelector('#scrim [data-act=join-with-status][data-status="first"]', { timeout: 5000 }); await shot("92-first-visit-question"); await page.click('#scrim [data-act=join-with-status][data-status="first"]');
  await page.waitForSelector("form[data-form=visitor-card]"); await page.fill("form[data-form=visitor-card] input[name=phone]", "(770) 555-0100"); await page.fill("form[data-form=visitor-card] input[name=adults]", "Sam"); await page.fill("form[data-form=visitor-card] textarea[name=children]", "Ella, 7\nNoah, 4");
  await shot("93-visitor-card"); await page.click("form[data-form=visitor-card] button.btn:not(.ghost)");
  await page.waitForFunction(() => location.hash === "#visit"); await page.waitForFunction(() => { const t = document.querySelector("#scrim")?.textContent || ""; return t.includes("Hello from Riverside Community Church") && t.includes("Our website"); }); await shot("94-welcome-message");
  await page.click("#scrim [data-act=close-sheet]"); await sheetGone(); await expectText("Plan your visit"); await shot("95-plan-your-visit");
  const card = await page.evaluate(() => { const S = __app.S, c = S.list("cards").find((x) => x.firstVisit); return c && { reason: c.reason, kids: c.children.length, fu: S.list("followups").some((f) => f.cardId === c.id || (f.personId === S.me().id && f.status !== "closed")) }; });
  if (!card || card.reason !== "First-time visitor" || card.kids !== 2 || !card.fu) throw new Error(`visitor card wrong: ${JSON.stringify(card)}`);
  await page.evaluate(() => { const S = __app.S; S.church().ownerId = S.me().id; S.save(); }); await goTo("home");
});
await step("dashboard and detailed reports", async () => {
  if (!(await page.evaluate(() => !!window.__app))) { await page.goto(base + "?debug#home"); await page.waitForSelector("#app"); }
  const asRole = (r) => page.evaluate((r) => { const S = __app.S, c = S.state.churches.riverside; if (r === "primary") c.ownerId = S.me().id; else { if (c.ownerId === S.me().id) c.ownerId = "u-dana"; S.membership(c.id).roleId = r; } S.save(); __app.render(); }, r);
  const before = await page.evaluate(() => { __app.S.setCurrent("riverside"); return JSON.stringify(__app.S.state); });
  const widgets = () => page.evaluate(() => [...document.querySelectorAll(".dash-widget")].map((w) => w.dataset.widget));
  await asRole("primary"); await goTo("admin"); await page.click('a.row[href="#dashboard"]'); await page.waitForSelector(".dash-widget");
  let w = await widgets();
  for (const k of ["numbers", "attention", "attendance", "giving", "newcomers", "events", "serving", "groups"]) if (!w.includes(k)) throw new Error(`the dashboard is missing ${k}: ${w}`);
  for (const t of ["Members", "Average attendance", "Given this month", "Needs attention", "People each week", "Given each month", "Coming up"]) await expectText(t);
  if (await page.evaluate(() => [...document.querySelectorAll(".dash-widget .stat-tile b")].some((b) => /NaN|undefined/.test(b.textContent)))) throw new Error("a dashboard number didn't work out");
  await shot("75-dashboard");
  // Each person arranges their own: hide one widget, move another to the top.
  await page.click("[data-act=dash-edit]"); await page.waitForSelector("#scrim .dash-edit"); await shot("76-dashboard-customize");
  await page.uncheck('#scrim input[data-id="giving"]');
  for (let i = 0; i < 8; i++) { const up = await page.$('#scrim [data-act=dash-move][data-id="events"][data-dir="-1"]:not([disabled])'); if (!up) break; await up.click(); await page.waitForTimeout(60); }
  await page.click("#scrim [data-act=dash-done]"); await sheetGone();
  w = await widgets();
  if (w[0] !== "events" || w.includes("giving")) throw new Error(`customizing didn't stick: ${w}`);
  await page.reload(); await page.waitForSelector(".dash-widget");
  if ((await widgets())[0] !== "events") throw new Error("the dashboard layout wasn't remembered");
  // The report pages: each has numbers, a table and a download.
  for (const [tab, heading, table] of [["people", "Everyone", "people"], ["groups", "All classes and groups", "groups"], ["serving", "Times scheduled", "serving"], ["events", "All events", "events"], ["giving", "By giver", "givers"]]) {
    await goTo(`reports-${tab}`); await page.waitForSelector(`[data-act=report-csv][data-id="${table}"]`).catch(() => { throw new Error(`the ${tab} report didn't open, or has no download`); });
    if (!(await page.$$eval(".mini-table tbody tr", (r) => r.length))) throw new Error(`the ${tab} report has no rows`);
    if (/NaN|undefined/.test(await page.textContent("#main"))) throw new Error(`the ${tab} report shows a broken value`);
    if (tab === "people" || tab === "giving") await shot(`77-report-${tab}`);
  }
  await goTo("reports"); await expectText("Overview"); await page.click('.report-tabs a[href="#reports-people"]'); await page.waitForSelector('[data-act=report-csv][data-id="people"]');
  // Someone who can't see giving gets no giving widget and no giving report; a member gets no dashboard.
  await page.evaluate(() => { const r = __app.S.church().roles.find((x) => x.id === "staff"); r.perms["view.giving"] = false; r.perms["view.reports"] = true; });
  await asRole("staff"); await goTo("dashboard"); await page.waitForSelector(".dash-widget");
  if ((await widgets()).includes("giving") || (await text()).includes("Given this month")) throw new Error("someone without the giving permission sees giving on the dashboard");
  await goTo("reports-giving"); await page.waitForTimeout(150); if (await page.$('[data-act=report-csv][data-id="givers"]')) throw new Error("someone without the giving permission opened the giving report");
  await asRole("member"); await goTo("dashboard"); await page.waitForTimeout(150);
  if (await page.$(".dash-widget")) throw new Error("a member can open the dashboard");
  await page.evaluate((s) => { __app.S.state = JSON.parse(s); __app.S.save(); location.hash = "home"; __app.render(); }, before);
});
await step("media library and Find media", async () => {
  // Openverse stands in for the outside photo sites, which the test can't reach.
  const jpg = readFileSync(join(root, "app", "demo", "bible-autumn.jpg")), cors = { "access-control-allow-origin": "*" };
  await page.route("https://api.openverse.org/**", (r) => r.fulfill({ headers: cors, contentType: "application/json", body: JSON.stringify({ results: [{ id: "t1", url: "https://cdn.example.org/t1.jpg", thumbnail: "https://cdn.example.org/t1-t.jpg", title: "Test sunrise", creator: "Ana", license: "cc0", provider: "flickr", foreign_landing_url: "https://flickr.example/t1" }] }) }));
  await page.route("https://cdn.example.org/**", (r) => r.fulfill({ headers: cors, contentType: "image/jpeg", body: jpg }));
  await goTo("ministryres"); await expectText("Ministry-to-Children"); await expectText("Lessons.church"); await expectText("Church Online Platform");
  await goTo("admin"); await expectText("Ministry resources");
  await goTo("medialib"); await expectText("Free photo and video sites"); await expectText("MotionBolt"); await expectText("Live Church Captions");
  await page.click("[data-act=medialib-find]"); await page.click('#media-finder [data-act=mf-tab][data-tab="photos"]');
  await page.fill("#mf-q", "sunrise"); await page.press("#mf-q", "Enter"); await page.click("#media-finder .mf-tile");
  await page.waitForSelector("#media-finder", { state: "hidden" }); await page.waitForSelector(".lib-item:has-text('Test sunrise')"); await shot("90-media-library");
  await page.unroute("https://api.openverse.org/**"); await page.unroute("https://cdn.example.org/**");
});
await step("deactivating a church account", async () => {
  if (!(await page.evaluate(() => !!window.__app))) { await page.goto(base + "?debug#home"); await page.waitForSelector("#app"); }
  const asRole = (r) => page.evaluate((r) => { const S = __app.S, c = S.state.churches.riverside; if (r === "primary") c.ownerId = S.me().id; else { if (c.ownerId === S.me().id) c.ownerId = "u-dana"; S.membership(c.id).roleId = r; } S.save(); __app.render(); }, r);
  const church = () => page.evaluate(() => { const S = __app.S, c = S.state.churches.riverside; return c ? { status: c.deactivation?.status || "active", d: c.deactivation || {}, seen: !!S.church("riverside"), listed: S.churches().some((x) => x.id === "riverside") } : null; });
  const before = await page.evaluate(() => { __app.S.setCurrent("riverside"); return JSON.stringify(__app.S.state); });
  const me = await page.evaluate(() => __app.S.me().id), name = "Riverside Community Church";
  const confirm = async (button) => {   // the verification sheet: the name typed out and the box ticked
    await page.click("[data-act=deact-start]"); await page.waitForSelector("#scrim form[data-form=deact-confirm]");
    const warn = await page.textContent("#scrim [role=alert]");
    if (!/will no longer be visible to all other users, and it will be removed from the list of available churches/.test(warn)) throw new Error("the warning doesn't say the church is hidden and removed from the list");
    await sheetSubmit(); await page.waitForSelector("#scrim .err");
    if ((await church()).status === "deactivated") throw new Error("deactivated without typing the name");
    await page.fill("#scrim input[name=confirmName]", "riverside community church "); await sheetSubmit(); await page.waitForTimeout(120);
    if (!/Tick the box/.test(await page.textContent("#scrim"))) throw new Error("it didn't ask for the box to be ticked");
    await page.check("#scrim input[name=understand]");
    if (!(await page.textContent("#scrim button.btn.danger")).includes(button)) throw new Error(`the button should say "${button}"`);
    await sheetSubmit(); await sheetGone();
  };
  // Nobody has the privilege to start with, and an administrator can't give it out.
  await asRole("admin");
  if (await page.evaluate(() => __app.S.can("church.deactivate"))) throw new Error("administrators shouldn't have the privilege by default");
  await goTo("admin"); if ((await text()).includes("Deactivate church account")) throw new Error("an admin without the privilege sees the option");
  await goTo("admin-deactivate"); await expectText("Only the primary account holder");
  await goTo("role-staff"); if (!(await page.isDisabled('input[name=p][value="church.deactivate"]'))) throw new Error("an admin can hand out the deactivate privilege");
  // The primary account holder gives it to administrators.
  await asRole("primary"); await goTo("role-admin"); await page.check('input[name=p][value="church.deactivate"]'); await page.click("form[data-form=role-save] button.btn"); await page.waitForTimeout(120);
  // An administrator asks. Nothing changes; the primary account holder is told.
  await asRole("admin"); await goTo("admin"); await expectText("Deactivate church account"); await goTo("admin-deactivate");
  await expectText("will no longer be visible to all other users"); await expectText("removed from the list of available churches"); await expectText("has to approve it"); await shot("70-deactivate-admin");
  await confirm("Send the request");
  await expectText("Waiting for"); await expectText("Take back the request");
  let c = await church();
  if (c.status !== "requested" || c.d.requestedBy !== me || !c.listed) throw new Error(`an admin's request should wait for the primary: ${JSON.stringify(c)}`);
  if (!(await page.evaluate(() => __app.S.state.notifications.some((n) => n.userId === "u-dana" && /asked to deactivate Riverside/.test(n.title))))) throw new Error("the primary account holder wasn't told about the request");
  // The primary sees it on Home and in Admin, and declines. The admin hears back.
  await asRole("primary"); await goTo("home"); await expectText("asked to deactivate Riverside Community Church"); await goTo("admin"); await expectText("A request is waiting for your decision");
  await goTo("admin-deactivate"); await expectText("Nothing changes unless you approve it"); await shot("71-deactivate-request"); await page.click("[data-act=deact-decline]"); await page.waitForTimeout(150);
  if ((await church()).status !== "active") throw new Error("declining didn't clear the request");
  if (!(await page.evaluate((u) => __app.S.state.notifications.some((n) => n.userId === u && /stays active/.test(n.title)), me))) throw new Error("the admin wasn't told the request was declined");
  // Asked again; this time the primary approves, after the same verification.
  await asRole("admin"); await goTo("admin-deactivate"); await confirm("Send the request");
  await asRole("primary"); await goTo("admin-deactivate"); await page.click("[data-act=deact-start]"); await page.waitForSelector("#scrim form"); await shot("72-deactivate-verify"); await page.click("#scrim [data-act=close-sheet]"); await sheetGone();
  await confirm("Deactivate Riverside Community Church");
  await page.waitForFunction(() => /is deactivated/.test(document.querySelector("#app").textContent)); await shot("73-deactivated");
  c = await church();
  const days = Math.round((new Date(c.d.purgeAt) - Date.now()) / 86400e3);
  if (c.status !== "deactivated" || days < 364 || days > 366) throw new Error(`deactivating should keep the data for a year: ${JSON.stringify(c)}`);
  await expectText("Reactivate Riverside Community Church"); await expectText("days left");
  // The primary can't wander back into it, and it's gone from the list of churches.
  await goTo("home"); await expectText("is deactivated"); await goTo("admin"); await expectText("is deactivated");
  await goTo("churches"); await expectText("Deactivated");
  if (await page.$('#church-list a[href="#church-riverside"]')) throw new Error("a deactivated church is still in the list of churches");
  // Everyone else: the church is gone, and they land on the list of churches.
  await asRole("member"); await goTo("home"); await page.waitForTimeout(120);
  c = await church();
  if (c.seen || c.listed) throw new Error("a member can still see the deactivated church");
  if ((await text()).includes("Riverside Community Church")) throw new Error("the deactivated church still shows for a member");
  await expectText("Find your church"); await expectText("Cornerstone Bible Fellowship");
  // Reminders at the set marks, once each, with the way back.
  await asRole("primary");
  await page.evaluate(() => { __app.S.state.churches.riverside.deactivation.purgeAt = new Date(Date.now() + 28.5 * 86400e3).toISOString(); __app.render(); __app.render(); });
  const reminders = () => page.evaluate(() => __app.S.state.notifications.filter((n) => /^n-deact-riverside-/.test(n.id)).map((n) => `${n.title} -> ${n.link}`));
  let rem = await reminders();
  if (rem.length !== 1 || !/will be deleted in 29 days -> #reactivate-riverside/.test(rem[0])) throw new Error(`expected one reminder at the 30-day mark: ${JSON.stringify(rem)}`);
  await page.evaluate(() => { __app.S.state.churches.riverside.deactivation.purgeAt = new Date(Date.now() + 6.5 * 86400e3).toISOString(); __app.render(); });
  if ((rem = await reminders()).length !== 2) throw new Error(`expected a second reminder at the 7-day mark: ${JSON.stringify(rem)}`);
  // From another church, Home keeps saying so, and leads back.
  await page.evaluate(() => { const S = __app.S; if (!S.membership("cornerstone")) S.state.memberships.push({ churchId: "cornerstone", userId: S.me().id, roleId: "member", locations: [], listed: true, joined: new Date().toISOString() }); S.setCurrent("cornerstone"); location.hash = "home"; __app.render(); });
  await page.waitForSelector('a.alert[href="#reactivate-riverside"]'); await expectText("Riverside Community Church is deactivated"); await shot("74-deactivated-alert");
  await page.click('a.alert[href="#reactivate-riverside"]'); await page.waitForFunction(() => /7 days left/.test(document.querySelector("#app").textContent));
  // Reactivating brings it back for everyone.
  await page.click("[data-act=deact-reactivate]"); await page.waitForSelector("#scrim [data-act=deact-reactivate-yes]"); await page.click("#scrim [data-act=deact-reactivate-yes]"); await sheetGone();
  c = await church();
  if (c.status !== "active" || !c.listed) throw new Error(`reactivating didn't bring the church back: ${JSON.stringify(c)}`);
  await asRole("member"); await goTo("home"); if (!(await church()).seen) throw new Error("a member can't see the reactivated church");
  // A year on with no reactivation: the church and everything in it are removed.
  await asRole("primary"); await goTo("admin-deactivate"); await confirm("Deactivate Riverside Community Church");
  const gone = await page.evaluate(() => { const S = __app.S; S.state.churches.riverside.deactivation.purgeAt = new Date(Date.now() - 1000).toISOString(); __app.render();
    return { church: !!S.state.churches.riverside, records: __app.RECORD_KINDS.reduce((n, k) => n + (S.state[k] || []).filter((r) => r.churchId === "riverside").length, 0), members: S.state.memberships.filter((m) => m.churchId === "riverside").length, others: Object.keys(S.state.churches).length }; });
  if (gone.church || gone.records || gone.members || !gone.others) throw new Error(`after a year the church's data should be gone: ${JSON.stringify(gone)}`);
  await page.evaluate((s) => { __app.S.state = JSON.parse(s); __app.S.save(); location.hash = "home"; __app.render(); }, before);
});
await step("basic role is limited", async () => {
  await goTo("home"); await page.click("[data-act=open-switcher]"); await page.click('#scrim [data-id="riverside"]'); await page.waitForSelector(".home-top");
  await goTo("me"); await page.click("[data-act=demo-role]"); await page.click('#scrim [data-act=demo-role-set][data-id="member"]');
  await goTo("admin"); await expectText("doesn't include this");
  await goTo("docs-sermon"); if ((await page.evaluate(() => location.hash)) !== "#me" && (await page.evaluate(() => location.hash)) !== "#ministry") { /* redirected */ }
});
await step("persists after reload", async () => {
  await page.reload(); await page.waitForSelector("#app");
  await goTo("household"); await expectText("Ellie");
});
await step("dark mode", async () => {
  await page.emulateMedia({ colorScheme: "dark" }); await goTo("home"); await shot("18-dark");
});

await step("backend sync round trip", async () => {
  // Runs the Supabase adapter against an in-memory stand-in for the database: what it writes, it must read back the same,
  // and right after reading nothing should look changed.
  await page.goto(base + "?debug#home"); await page.waitForSelector("#app");
  const r = await page.evaluate(async () => {
    const { S, Backend, RECORD_KINDS, SPLIT } = window.__app;
    const before = JSON.parse(JSON.stringify(S.state));
    Backend.user = { id: S.me().id, email: "test@example.com" };
    const db = {};
    Backend.rows().forEach((row) => (db[row.table] ||= []).push(JSON.parse(row.json)));
    const query = (rows) => { let out = rows.slice(); const q = { select: () => q, order: () => q, eq: (k, v) => { out = out.filter((x) => x[k] === v); return q; }, in: (k, vs) => { out = out.filter((x) => vs.includes(x[k])); return q; },
      range: async (a, b) => ({ data: out.slice(a, b + 1), error: null }), maybeSingle: async () => ({ data: out[0] || null }), single: async () => ({ data: out[0] || null }) }; return q; };
    Backend.client = { from: (t) => query(db[t] || []), rpc: async () => ({ data: [] }) };
    await Backend.pull(before.current);
    const after = S.state, diffs = [];
    const mine = Backend.loaded;
    for (const k of RECORD_KINDS) { const a = before[k].filter((x) => mine.has(x.churchId)).length, b = after[k].length; if (a !== b) diffs.push(`${k}: ${a} then ${b}`); }
    for (const [k, spec] of Object.entries(SPLIT)) before[k].filter((x) => mine.has(x.churchId)).forEach((x) => { const y = after[k].find((z) => z.id === x.id); if ((x[spec.field] || []).length !== (y?.[spec.field] || []).length) diffs.push(`${k} ${x.id} ${spec.field}`); });
    Object.values(before.churches).forEach((c) => { const d = after.churches[c.id]; if (!d || (mine.has(c.id) && d.roles.length !== c.roles.length) || d.locations.length !== c.locations.length || d.funds?.length !== c.funds?.length) diffs.push(`church ${c.id}`); });
    if (after.memberships.length !== before.memberships.length) diffs.push("memberships");
    const changed = Backend.rows().filter((row) => Backend.snap.get(row.key) !== row.json).map((row) => row.key);
    return { diffs, changed: changed.slice(0, 5), rows: Backend.snap.size };
  });
  if (r.diffs.length) throw new Error(`round trip lost data: ${r.diffs.slice(0, 6).join("; ")}`);
  if (r.changed.length) throw new Error(`rows look changed right after loading: ${r.changed.join(", ")}`);
  if (r.rows < 500) throw new Error(`only ${r.rows} rows`);
});

await step("google tv app opens pairing", async () => {
  // A fresh TV (its own storage), as the Our Faithful Screens app opens it.
  const tv = await browser.newContext({ viewport: { width: 1280, height: 720 }, userAgent: "Mozilla/5.0 (Linux; Android 12; BRAVIA 4K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36 OurFaithfulScreens/1.0.0" });
  const p = await tv.newPage();
  p.on("pageerror", (e) => errors.push(`tv pageerror: ${e.message}`));
  await p.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await p.goto(base); await p.waitForSelector(".pair-form"); await p.waitForTimeout(600);
  if (!(await p.evaluate(() => location.hash === "#pair" && document.documentElement.classList.contains("on-tv")))) throw new Error("TV didn't open pairing");
  if (!(await p.evaluate(() => document.activeElement?.matches(".pair-input")))) throw new Error("pairing code box isn't focused for the remote");
  await p.screenshot({ path: join(shots, "tv-pair.png") });
  await tv.close();
});

await step("church web addresses", async () => {
  const visit = async (url, opts = {}) => {
    const cx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    if (opts.config) await cx.addInitScript((c) => { window.OUR_FAITHFUL_CONFIG = c; }, opts.config);
    const p = await cx.newPage();
    p.on("pageerror", (e) => errors.push(`web address pageerror: ${e.message}`));
    await p.route(/^https?:\/\/(?!localhost|[a-z0-9-]+\.localhost)/, (r) => r.abort());
    await p.goto(url); await p.waitForSelector("#app > *"); await p.waitForTimeout(400);
    return { p, cx };
  };
  // The path, and the path with a slash (config.js and the icons still load from the root).
  for (const path of ["riverside-marietta", "Riverside-Marietta/"]) {
    const { p, cx } = await visit(siteBase + path);
    const t = await p.textContent("#app");
    if (!t.includes("Riverside Community Church") || !(await p.$(".public-page"))) throw new Error(`/${path} should open Riverside's landing page`);
    if ((await p.evaluate(() => location.pathname + location.hash)) !== "/app/#site-riverside-marietta") throw new Error(`/${path} should open the app at the church's page`);
    if (path === "riverside-marietta") await p.screenshot({ path: join(shots, "web-address.png") });
    await cx.close();
  }
  // Nothing there: a friendly page, not the app's sign-up.
  { const { p, cx } = await visit(siteBase + "no-such-church");
    if (!(await p.textContent("#app")).includes("There's no church at this address")) throw new Error("an unknown address should say so");
    await cx.close(); }
  // The app's own pages aren't church addresses.
  { const { p, cx } = await visit(base + "#churches");
    if (await p.$(".site-missing")) throw new Error("the app's root shouldn't look for a church"); await cx.close(); }
  // A church subdomain (riverside-marietta.localhost stands in for riverside-marietta.ourfaithfulchurch.com).
  { const port = new URL(base).port;
    const { p, cx } = await visit(`http://riverside-marietta.localhost:${port}/`, { config: { siteDomain: "localhost" } });
    if (!(await p.textContent("#app")).includes("Riverside Community Church")) throw new Error("the church subdomain should open its landing page");
    const join = await p.getAttribute(".public-page .home-bar a.btn", "href");
    if (!join?.startsWith(`http://localhost:${port}/app/#church-`)) throw new Error(`joining from a subdomain should go to the app's address, got ${join}`);
    // Anything else goes to the app's address.
    await Promise.all([p.waitForURL(`http://localhost:${port}/app/#give`), p.evaluate(() => { location.hash = "give"; })]);
    await cx.close(); }
  // Account details: the address shows as it's typed, a reserved name is refused, and a new address keeps the old one working.
  // An admin at Riverside for this part (earlier steps may have left the tester in a limited role); put back after.
  const role = await page.evaluate(() => {
    const S = __app.S, me = S.me().id; S.state.current = "riverside";
    let m = S.state.memberships.find((x) => x.churchId === "riverside" && x.userId === me);
    if (!m) { m = { churchId: "riverside", userId: me, roleId: "member", locations: [], joined: new Date().toISOString() }; S.state.memberships.push(m); }
    const was = m.roleId, admin = S.state.churches.riverside.roles.find((r) => r.id === "admin");
    m.roleId = admin.id; S.save(); return was;
  });
  await page.evaluate(() => __app.render());
  await goTo("admin-account");
  const was = await page.inputValue('input[name="handle"]');
  await page.fill('input[name="handle"]', "admin"); await page.waitForTimeout(50);
  if (!/kept for/.test(await page.textContent("[data-handle-preview]"))) throw new Error("a reserved address should be flagged as it's typed");
  await page.click('form[data-form="admin-account"] button.btn:not([type=button])'); await page.waitForTimeout(150);
  if ((await page.evaluate(() => __app.S.state.churches.riverside.handle)) !== was) throw new Error("a reserved address shouldn't save");
  await page.fill('input[name="handle"]', "riverside-test"); await page.waitForTimeout(50);
  if (!(await page.textContent("[data-handle-preview]")).includes("ourfaithfulchurch.com/riverside-test")) throw new Error("the preview should show the new address");
  await page.click('form[data-form="admin-account"] button.btn:not([type=button])'); await page.waitForTimeout(200);
  const saved = await page.evaluate(() => { const c = __app.S.state.churches.riverside; return { handle: c.handle, old: c.oldHandles }; });
  if (saved.handle !== "riverside-test" || !saved.old?.includes(was)) throw new Error(`expected the new address with the old one kept, got ${JSON.stringify(saved)}`);
  // The old address, in this same browser, opens the page and shows the new address.
  const old = await ctx.newPage(); await old.goto(siteBase + was); await old.waitForSelector(".public-page");
  if ((await old.evaluate(() => location.hash)) !== "#site-riverside-test") throw new Error("the old address should show the new one");
  await old.close();
  await goTo("admin-page"); await page.waitForSelector(".web-address .web-address-url"); await shot("web-address-admin");
  // Put it back for anything after.
  await goTo("admin-account"); await page.fill('input[name="handle"]', was);
  await page.click('form[data-form="admin-account"] button.btn:not([type=button])'); await page.waitForTimeout(150);
  await page.evaluate((was) => { const S = __app.S; S.state.memberships.find((x) => x.churchId === "riverside" && x.userId === S.me().id).roleId = was; S.save(); }, role);
});

await step("nfc tags", async () => {
  // An admin at Riverside for this step; put back after.
  const role = await page.evaluate(() => {
    const S = __app.S, me = S.me().id; S.state.current = "riverside";
    let m = S.state.memberships.find((x) => x.churchId === "riverside" && x.userId === me);
    if (!m) { m = { churchId: "riverside", userId: me, roleId: "member", locations: [], joined: new Date().toISOString() }; S.state.memberships.push(m); }
    const was = m.roleId; m.roleId = "admin"; S.save(); return was;
  });
  await page.evaluate(() => __app.render());
  // Ministry tools lists it.
  await goTo("ministry"); await page.waitForSelector('a.row[href="#nfc"]');
  await goTo("nfc"); await expectText("A tag opens a link when a phone touches it");
  // A tag link for giving, from the link library.
  await goTo("nfc-library"); await page.waitForSelector(".nfc-lib-row");
  await page.click('.nfc-lib-row:has-text("Give") [data-act=nfc-new]'); await page.waitForSelector("#scrim form[data-form=nfc-save]");
  if ((await page.inputValue("#scrim input[name=label]")) !== "Give") throw new Error("the library should fill in the name");
  await page.fill("#scrim input[name=code]", "Give Test"); await page.click("#scrim form[data-form=nfc-save] button.btn:not([type=button])");
  await page.waitForSelector('.nfc-row[data-tag="give-test"]');
  const t = await page.evaluate(() => __app.S.state.tagLinks.find((x) => x.code === "give-test"));
  if (t?.target !== "give-riverside") throw new Error(`the tag link should open giving, got ${t?.target}`);
  // A code already in use is refused.
  await page.click("[data-act=nfc-new]"); await page.waitForSelector("#scrim form[data-form=nfc-save]");
  await page.fill("#scrim input[name=code]", "give-test"); await page.click("#scrim form[data-form=nfc-save] button.btn:not([type=button])");
  await page.waitForSelector("#scrim .err:has-text('taken')"); await page.click("#scrim [data-act=close-sheet]"); await sheetGone();
  // This browser can't write tags: it says how, with the link to copy.
  await page.click('.nfc-row[data-tag="give-test"] [data-act=nfc-write]'); await page.waitForSelector("#scrim .nfc-url-box");
  await page.click("#scrim [data-act=close-sheet]"); await sheetGone();
  await shot("nfc-tags");
  // Tapping the tag: ourfaithfulchurch.com/t/give-test opens giving and counts the tap.
  const tap = await ctx.newPage(); await tap.goto(siteBase + "t/give-test");
  await tap.waitForFunction(() => location.hash === "#give-riverside" && location.pathname === "/app/");
  await tap.close();
  // Nothing there: says so.
  const none = await ctx.newPage(); await none.goto(siteBase + "t/no-such-tag"); await none.waitForSelector(".site-missing");
  if (!(await none.textContent("#app")).includes("This tag isn't set up")) throw new Error("an unknown tag should say so"); await none.close();
  // Repointing: the same tag now opens events.
  // The tap was saved in the other tab; pick it up here.
  await page.evaluate(() => { __app.S.load(); __app.render(); }); await goTo("nfc");
  await page.click('.nfc-row[data-tag="give-test"] [data-act=nfc-edit]'); await page.waitForSelector("#scrim form[data-form=nfc-save]");
  await page.selectOption("#scrim select[name=target]", "events-riverside"); await page.click("#scrim form[data-form=nfc-save] button.btn:not([type=button])");
  await page.waitForSelector('.nfc-row[data-tag="give-test"]:has-text("Events calendar")');
  if (!(await page.textContent('.nfc-row[data-tag="give-test"] .nfc-taps')).includes("1")) throw new Error("the tap should be counted");
  const tap2 = await ctx.newPage(); await tap2.goto(siteBase + "t/give-test"); await tap2.waitForFunction(() => location.hash === "#events-riverside"); await tap2.close();
  // Ordering: the supplier list, then the files for GoToTags.
  await goTo("nfc-order"); await page.waitForSelector(".nfc-supplier");
  await expectText("50 of each design"); await expectText("$1.25 a tag at 50");
  // Seritag in pounds, with what to check first; Tap.Giving's minimum is for the whole order.
  await expectText("£4.57 a tag at 50"); await expectText("Shipping to the US isn't listed");
  await expectText("100 tags an order"); await expectText("Ready-made");
  await page.screenshot({ path: join(shots, "nfc-suppliers.png"), fullPage: true });
  // Tap Tag's ready-made signs: pick a tag link to paste at checkout.
  await page.click('[data-act=nfc-order-start][data-id="taptag-chairs"]'); await page.waitForSelector(".nfc-pick");
  if (!(await page.textContent(".nfc-builder .nfc-url-box")).includes("/t/give-test")) throw new Error("the ready-made signs should show the tag link to paste");
  await page.click("[data-act=nfc-order-back]"); await page.waitForSelector(".nfc-supplier");
  await page.click('[data-act=nfc-order-start][data-id=gototags]'); await page.waitForSelector(".nfc-builder");
  await page.fill('input[data-input=nfc-qty]', "100"); await page.waitForTimeout(600);
  await expectText("100 tags"); await expectText("$95.00 before");
  await page.fill("form[data-form=nfc-design] input[name=headline]", "Tap to give"); await page.waitForTimeout(100);
  if (!(await page.textContent("#nfc-preview svg")).includes("Tap to give")) throw new Error("the preview should show the headline");
  await page.selectOption("form[data-form=nfc-design] select[name=size]", "square-50"); await page.waitForSelector("#nfc-preview svg");
  if (!(await page.isChecked("form[data-form=nfc-design] input[name=qr]")) || !(await page.$("#nfc-preview svg svg"))) throw new Error("a 50 mm sticker should get the QR code");
  const [art] = await Promise.all([page.waitForEvent("download"), page.click("[data-act=nfc-files][data-kind=svg]")]);
  const svg = readFileSync(await art.path(), "utf8");
  if (!/width="54mm"/.test(svg) || !svg.includes("Tap to give") || !svg.includes("crispEdges")) throw new Error("the artwork should be 50 mm with bleed, the headline and a QR code");
  // The same artwork as a print-ready PDF (real size, with the trim box) and a 300 dpi PNG.
  const [pdf] = await Promise.all([page.waitForEvent("download"), page.click("[data-act=nfc-files][data-kind=pdf]")]);
  const pdfText = readFileSync(await pdf.path(), "latin1");
  if (!pdfText.startsWith("%PDF-1.4") || !/\/MediaBox \[0 0 153\.071 153\.071\]/.test(pdfText) || !/\/TrimBox/.test(pdfText) || !pdfText.includes("(Tap to give) Tj")) throw new Error("the PDF should be the 54 mm sticker with its trim box and headline");
  if ((pdfText.match(/ re\n/g) || []).length < 100) throw new Error("the PDF should draw the QR code as squares");
  const [png] = await Promise.all([page.waitForEvent("download"), page.click("[data-act=nfc-files][data-kind=png]")]);
  const pngBytes = readFileSync(await png.path());
  if (pngBytes.readUInt32BE(0) !== 0x89504e47 || pngBytes.readUInt32BE(16) !== 638) throw new Error(`the PNG should be 54 mm at 300 dpi (638 px), got ${pngBytes.readUInt32BE(16)}`);
  const [csv] = await Promise.all([page.waitForEvent("download"), page.click("[data-act=nfc-files][data-kind=csv]")]);
  const rows = readFileSync(await csv.path(), "utf8");
  if (!rows.includes('"100"') || !rows.includes(`${siteBase}t/give-test`)) throw new Error(`the encoding file should list the tag link at the site's root: ${rows}`);
  await shot("nfc-order");
  // Deleting takes a second tap.
  await goTo("nfc"); await page.click('.nfc-row[data-tag="give-test"] [data-act=nfc-delete]');
  await page.waitForSelector('.nfc-row[data-tag="give-test"] [data-act=nfc-delete]:has-text("Tap again")');
  await page.click('.nfc-row[data-tag="give-test"] [data-act=nfc-delete]');
  await page.waitForFunction(() => !document.querySelector('.nfc-row[data-tag="give-test"]'));
  await page.evaluate((was) => { const S = __app.S; S.state.memberships.find((x) => x.churchId === "riverside" && x.userId === S.me().id).roleId = was; S.save(); }, role);
});

await step("website: every picture is there, and each game's button shows that game", async () => {
  const w = await tab(1440, 900);
  try {
    await w.route(/fonts\.googleapis|gstatic/, (r) => r.abort());
    await w.goto(siteBase + "?home"); await w.waitForSelector("#games");
    await w.evaluate(async () => { for (const img of document.images) { img.loading = "eager"; } });
    const broken = await w.evaluate(async () => {
      const urls = [...document.images].map((i) => i.src);
      ["quiz", "scramble", "order", "who", "fake", "board"].forEach((k) => urls.push(new URL(`img/app-game-${k}-tv.webp`, location.href).href, new URL(`img/app-game-${k}-phone.webp`, location.href).href));
      const bad = [];
      for (const u of urls) { const r = await fetch(u); if (!r.ok) bad.push(u); }
      return bad;
    });
    if (broken.length) throw new Error("missing pictures: " + broken.join(", "));
    await w.click("#gt-who");
    if (!(await w.evaluate(() => document.getElementById("game-tv").src.endsWith("app-game-who-tv.webp") && document.getElementById("game-phone").src.endsWith("app-game-who-phone.webp") && /Guess early/.test(document.getElementById("game-blurb").textContent) && document.getElementById("gt-who").getAttribute("aria-selected") === "true"))) throw new Error("Who Am I? should show its pictures");
    await w.keyboard.press("ArrowRight");
    if (!(await w.evaluate(() => document.activeElement.id === "gt-fake" && document.getElementById("game-tv").src.endsWith("app-game-fake-tv.webp")))) throw new Error("the arrow keys should move to the next game");
    for (const id of ["music", "safety", "graphics"]) if (!(await w.$("#" + id))) throw new Error("missing section " + id);
  } finally { await w.close(); }
});

await step("website at the root sends app links on", async () => {
  const open = async (url, { storage } = {}) => {
    const cx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    if (storage) await cx.addInitScript((s) => { if (location.pathname === "/") for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage);
    const p = await cx.newPage(); p.on("pageerror", (e) => errors.push(`website pageerror: ${e.message}`));
    await p.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
    await p.goto(url); await p.waitForTimeout(500); return { p, cx };
  };
  // The website itself, fitting a phone.
  { const { p, cx } = await open(siteBase);
    if (!(await p.textContent("h1")).includes("Everything your church does")) throw new Error("the root should be the website");
    const wide = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth ? [document.documentElement.scrollWidth, ...[...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest(".days")).slice(0, 4).map((e) => `${e.tagName}.${e.className}`)].join(" ") : "");
    if (wide) throw new Error(`the website shouldn't scroll sideways on a phone: ${wide}`);
    if ((await p.getAttribute(".hero-cta a.btn", "href")) !== "app/?demo") throw new Error("the hero should lead with Try the demo");
    if ((await p.getAttribute('.hero-cta a.btn:has-text("Register your church")', "href")) !== "app/#start") throw new Error("Register your church should open registration in the app");
    await p.screenshot({ path: join(shots, "website.png") }); await cx.close(); }
  // Ad tags stay on the website; ?home always does.
  for (const q of ["?utm_source=google&gclid=abc", "?home"]) { const { p, cx } = await open(siteBase + q);
    if (new URL(p.url()).pathname !== "/") throw new Error(`${q} should stay on the website`); await cx.close(); }
  // Old links into the app: a #screen, the TV app's ?tv=1, a printed QR code.
  for (const [from, to] of [["#event-riverside-e1", "/app/#event-riverside-e1"], ["?tv=1", "/app/?tv=1#pair"], ["?demo#home", "/app/#home"]]) {
    const { p, cx } = await open(siteBase + from); const u = new URL(p.url());
    if (u.pathname + u.search + u.hash !== to) throw new Error(`${from} should go to ${to}, went to ${u.pathname + u.search + u.hash}`); await cx.close(); }
  // Someone signed in goes straight to the app, unless they asked for the website.
  { const { p, cx } = await open(siteBase, { storage: { "sb-abc-auth-token": "{}" } });
    if (new URL(p.url()).pathname !== "/app/") throw new Error("someone signed in should go to the app"); await cx.close(); }
  // The app's footer links back to the website.
  await goTo("home"); const back = await page.getAttribute(".page-foot .pf-sign a", "href");
  if (back !== `${siteBase}?home`) throw new Error(`the app's sign-off should link to the website, got ${back}`);
  if ((await page.getAttribute(".page-foot .pf-links a", "href")) !== `${siteBase}privacy/`) throw new Error("the app should link to the privacy policy");
  // The privacy policy, and the website saying what it costs.
  { const { p, cx } = await open(siteBase + "privacy/");
    if (!(await p.textContent("h1")).includes("Privacy policy") || !(await p.textContent("main")).includes("privacy@ourfaithfulchurch.com")) throw new Error("the privacy policy should be at /privacy/");
    if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("the privacy policy shouldn't scroll sideways on a phone");
    await cx.close(); }
  { const { p, cx } = await open(siteBase + "?home");
    if (!(await p.textContent("#faq")).includes("What does it cost?")) throw new Error("the website should say what it costs"); await cx.close(); }
});

await step("graphics", async () => {
  const role = await page.evaluate(() => {
    const S = __app.S, me = S.me().id; S.state.current = "riverside";
    // An earlier step's "Test gathering" starts five minutes before the run; on a Sunday it would join the service times.
    S.state.churches.riverside.locations.forEach((l) => { l.services = (l.services || []).filter((x) => x.label !== "Test gathering"); });
    let m = S.state.memberships.find((x) => x.churchId === "riverside" && x.userId === me);
    if (!m) { m = { churchId: "riverside", userId: me, roleId: "member", locations: [], joined: new Date().toISOString() }; S.state.memberships.push(m); }
    const was = m.roleId; m.roleId = "admin"; S.save(); return was;
  });
  await page.evaluate(() => __app.render());
  await goTo("ministry"); await page.waitForSelector('a.row[href="#graphics"]');
  await goTo("graphics"); await expectText("Social posts, slides, lobby screens and flyers");
  // A Sunday invite fills in the service times and the address from the church's locations.
  await page.click('[data-act=gfx-new][data-start=sunday]'); await page.waitForSelector("#gfx-canvas");
  const g = await page.evaluate(() => __app.S.state.graphics.at(-1));
  if (!/Sundays 9 AM and 11 AM/.test(g.details)) throw new Error(`service times should fill in, got ${JSON.stringify(g.details)}`);
  if (!g.details.includes("Riverbend")) throw new Error(`the address should fill in, got ${JSON.stringify(g.details)}`);
  // The preview is drawn (not a blank canvas), and typing changes the saved design.
  await page.waitForFunction(() => { const c = document.querySelector("#gfx-canvas"); if (!c || c.width < 100) return false; const d = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data; return d[3] > 0; });
  await page.fill(".gfx-controls textarea[name=headline]", "Come home for Christmas");
  await page.waitForFunction(() => __app.S.state.graphics.at(-1).headline === "Come home for Christmas");
  // Every layout has a thumbnail; switching layout and size redraws.
  await page.waitForFunction(() => [...document.querySelectorAll("canvas[data-gfx-layout]")].every((c) => c.width > 10));
  await page.click('.gfx-layout:has(input[value=band])'); await page.waitForFunction(() => __app.S.state.graphics.at(-1).layout === "band");
  await page.click('.gfx-chip:has(input[value=flyer])'); await page.waitForFunction(() => __app.S.state.graphics.at(-1).format === "flyer");
  // Arranging: drag the words on the preview, resize them, lock them, and a locked piece won't move.
  await page.click('.gfx-layout:has(input[value=center])'); await page.waitForFunction(() => __app.S.state.graphics.at(-1).layout === "center");
  await page.waitForFunction(() => document.querySelector("#gfx-canvas")?.width > 100);
  const drag = async (fx, fy, dx, dy) => {
    const r = await page.locator("#gfx-canvas").boundingBox(); const x = r.x + r.width * fx, y = r.y + r.height * fy;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 }); await page.mouse.move(x + dx, y + dy, { steps: 3 }); await page.mouse.up();
  };
  const textBox = await page.evaluate(() => { const g = __app.S.state.graphics.at(-1), b = __app.gfxBoxes().find((x) => x.key === "text"); return { fx: (b.x + b.w / 2) / 1275, fy: (b.y + b.h / 2) / 1650 }; });
  await drag(textBox.fx, textBox.fy, 0, 40);
  await page.waitForFunction(() => __app.S.state.graphics.at(-1).place?.text?.y > 0);
  const moved = await page.evaluate(() => __app.S.state.graphics.at(-1).place.text);
  await page.waitForSelector('.gfx-pieces .row.sel [data-act=gfx-pick][data-key=text]');
  await page.fill('.gfx-sel-tools input[name=selSize]', "140"); await page.waitForFunction(() => __app.S.state.graphics.at(-1).place.text.s === 1.4);
  await page.click('[data-act=gfx-lock][data-key=text]'); await page.waitForFunction(() => __app.S.state.graphics.at(-1).place.text.locked);
  await drag(moved.x, moved.y, 0, 60);
  if ((await page.evaluate(() => __app.S.state.graphics.at(-1).place.text.y)) !== moved.y) throw new Error("a locked piece moved");
  await page.click('[data-act=gfx-lock][data-key=text]'); await page.click('[data-act=gfx-place-auto][data-key=text]');
  await page.waitForFunction(() => !__app.S.state.graphics.at(-1).place?.text);
  // Colors: the words' color, then a background from the photo's own colors.
  await page.click('[data-gfx-colors=ink] [data-act=gfx-color][data-color="#ffffff"]'); await page.waitForFunction(() => __app.S.state.graphics.at(-1).colors?.ink === "#ffffff");
  await page.evaluate(() => { const f = document.querySelector(".gfx-controls"), i = f.elements.photo; i.value = "demo/campus-cross.jpg"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForSelector('[data-gfx-colors=bg] .gfx-from[data-from=photo] [data-act=gfx-color]');
  const pc = await page.getAttribute('[data-gfx-colors=bg] .gfx-from[data-from=photo] [data-act=gfx-color]', "data-color");
  await page.click(`[data-gfx-colors=bg] .gfx-from[data-from=photo] [data-act=gfx-color][data-color="${pc}"]`);
  await page.waitForFunction((c) => __app.S.state.graphics.at(-1).colors?.bg === c, pc);
  if (await page.isVisible(".gfx-controls .img-colors")) throw new Error("the photo's colors shouldn't be offered as church colors here");
  // An added graphic: its own color, then dragged.
  await page.click('[data-act=gfx-graphic-add][data-builtin=dove]');
  await page.waitForFunction(() => __app.S.state.graphics.at(-1).graphics?.length === 1);
  const gid = await page.evaluate(() => __app.S.state.graphics.at(-1).graphics[0].id);
  await page.click(`[data-gfx-colors="g:${gid}"] [data-act=gfx-color][data-color="#111111"]`);
  await page.waitForFunction(() => __app.S.state.graphics.at(-1).graphics[0].color === "#111111");
  await drag(0.5, 0.35, 60, 0); await page.waitForFunction(() => __app.S.state.graphics.at(-1).graphics[0].x > 0.55);
  await page.click('[data-act=gfx-lock-all]'); await page.waitForFunction(() => __app.S.state.graphics.at(-1).locked);
  await page.click('[data-act=gfx-lock-all]');
  // Logo: remove its background into a see-through copy for this graphic.
  await page.evaluate(() => { const S = __app.S; S.updateChurch({ logo: "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#ffffff"/><circle cx="100" cy="50" r="35" fill="#1d4ed8"/></svg>') }); });
  await page.evaluate(() => __app.render());
  await page.check('.gfx-controls input[name=logo]'); await page.waitForSelector("[data-act=gfx-logo-clean]");
  await page.click("[data-act=gfx-logo-clean]"); await page.waitForSelector('#scrim form[data-form="banner-logo-copy"] img[data-logo-result]:not([hidden])');
  await page.click('#scrim form[data-form="banner-logo-copy"] button[type=submit]');
  await page.waitForFunction(() => { const g = __app.S.state.graphics.at(-1); return g.logoId === "own" && /^data:image\//.test(g.logoSrc); });
  await page.waitForSelector('[data-gfx-colors=bg] .gfx-from[data-from=logo] [data-act=gfx-color]');
  // The see-through copy shows see-through in every layout: no white plate behind it on the color band.
  for (const lay of ["band", "center", "left", "frame", "split", "verse"]) {
    await page.click(`.gfx-layout:has(input[value=${lay}])`); await page.waitForFunction((l) => __app.S.state.graphics.at(-1).layout === l, lay);
    const px = await page.waitForFunction(() => {
      const b = __app.gfxBoxes().find((x) => x.key === "logo"), cv = document.querySelector("#gfx-canvas"); if (!b || !cv?.width) return null;
      const k = cv.width / 1275, d = cv.getContext("2d").getImageData(Math.round((b.x + 3) * k), Math.round((b.y + 3) * k), 1, 1).data; return [...d.slice(0, 3)];
    }).then((h) => h.jsonValue());
    if (px.every((v) => v > 228)) throw new Error(`${lay}: the logo's corner is white (${px}), so its background still shows`);
  }
  await shot("graphics-editor");
  // A flyer PDF is one letter page holding a 300 dpi picture.
  const pdf = await page.evaluate(async () => { const b = await __app.gfxPdf(__app.S.state.graphics.at(-1)); const t = new TextDecoder("latin1").decode(await b.arrayBuffer()); return { head: t.slice(0, 8), box: /MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(t)?.slice(1), w: /\/Width (\d+)/.exec(t)?.[1], end: t.trimEnd().endsWith("%%EOF") }; });
  if (pdf.head !== "%PDF-1.4" || pdf.box?.join() !== "612.000,792.000" || pdf.w !== "2550" || !pdf.end) throw new Error(`flyer PDF: ${JSON.stringify(pdf)}`);
  // PNG download at full size.
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-act=gfx-export][data-kind=png]')]);
  if (!/\.png$/.test(dl.suggestedFilename())) throw new Error(`download name ${dl.suggestedFilename()}`);
  // Save to the library, then add to a lobby screen playlist.
  await page.click("[data-act=gfx-library]");
  await page.waitForFunction(() => __app.S.state.mediaLibrary.some((m) => m.title === "Sunday invite" && /^data:image\/jpeg/.test(m.url)));
  const before = await page.evaluate(() => __app.S.list("signage")[0].slides.length);
  await page.click("[data-act=gfx-signage]"); await page.click("#scrim [data-act=gfx-signage-add]");
  await page.waitForFunction((n) => __app.S.list("signage")[0].slides.length === n + 1 && __app.S.list("signage")[0].slides.at(-1).type === "image", before);
  // From an event page: Make a graphic starts with the event's title, date and a sign-up QR code.
  const ev = await page.evaluate(() => __app.S.list("events").find((e) => e.signup && new Date(e.start) > new Date()));
  await goTo(`event-${ev.id}`); await page.click("[data-act=gfx-from]"); await page.waitForSelector("#gfx-canvas");
  const eg = await page.evaluate(() => __app.S.state.graphics.at(-1));
  if (eg.headline !== ev.title || eg.qr !== `register-event-${ev.id}` || eg.source?.id !== ev.id) throw new Error(`event graphic: ${JSON.stringify({ h: eg.headline, qr: eg.qr })}`);
  // A verse fills in from the Bible.
  await goTo("graphics"); await page.click('[data-act=gfx-new][data-start=verse]'); await page.waitForSelector("#gfx-canvas");
  await page.fill(".gfx-controls input[name=ref]", "John 11:35"); await page.click("[data-act=gfx-verse]");
  await page.waitForFunction(() => /Jesus wept/.test(__app.S.state.graphics.at(-1).body));
  // The list shows the saved ones with drawn thumbnails; Free templates lists the outside sites.
  await goTo("graphics"); await page.waitForFunction(() => document.querySelectorAll("canvas[data-gfx-thumb]").length >= 3 && [...document.querySelectorAll("canvas[data-gfx-thumb]")].every((c) => c.width > 10));
  await shot("graphics-list");
  await goTo("graphics-templates"); await page.waitForSelector('a.row[href*="jammedia.design"]'); await page.waitForSelector('a.row[href*="canva.com"]');
  // Every starter, in a few sizes, drawn side by side for a look (graphics-samples.png).
  const samples = await page.evaluate(async () => {
    const A = __app, ev = A.S.list("events").find((e) => e.image) || A.S.list("events")[0], out = [];
    for (const [k, f, photo] of [["sunday", "post"], ["event", "slide"], ["series", "slide"], ["give", "story"], ["prayer", "portrait"], ["welcome", "slide", "demo/campus-cross.jpg"], ["verse", "post"], ["blank", "flyer"]]) {
      const d = { ...A.gfxStart(k, k === "event" ? ev.id : ""), format: f }; if (photo) d.photo = photo;
      out.push((await A.gfxCanvas(d, { width: f === "slide" ? 560 : 300 })).toDataURL("image/png"));
    }
    return out;
  });
  const sp = await ctx.newPage(); await sp.setViewportSize({ width: 1400, height: 600 });
  await sp.setContent(`<body style="margin:0;background:#777;display:flex;flex-wrap:wrap;gap:10px;padding:10px">${samples.map((u) => `<img src="${u}" style="height:315px">`).join("")}</body>`);
  await sp.screenshot({ path: join(shots, "graphics-samples.png"), fullPage: true }); await sp.close();
  // Delete asks first.
  await goTo(`graphic-${eg.id}`); await page.click("[data-act=gfx-delete]"); await page.click("#scrim [data-act=gfx-delete-yes]");
  await page.waitForFunction((id) => !__app.S.state.graphics.some((x) => x.id === id) && location.hash === "#graphics", eg.id);
  await page.evaluate((was) => { const S = __app.S, m = S.state.memberships.find((x) => x.churchId === "riverside" && x.userId === S.me().id); m.roleId = was; S.save(); }, role);
});

await step("canva: link the church's account, open a graphic in Canva, bring designs back", async () => {
  const role = await page.evaluate(() => {
    const A = __app, S = A.S, me = S.me().id; S.state.current = "riverside";
    const m = S.state.memberships.find((x) => x.churchId === "riverside" && x.userId === me), was = m.roleId; m.roleId = "admin";
    delete S.church().canva; S.save();
    window.__canva = { calls: [], win: { closed: false, close() { this.closed = true; }, location: {}, document: { body: {} } } };
    window.open = () => window.__canva.win;
    A.CanvaApi.upload = async (file, path) => { __canva.calls.push(["upload", path, file.type]); return "demo/campus-cross.jpg"; };
    A.CanvaApi.call = async (op, body = {}) => {
      __canva.calls.push([op, body]);
      if (op === "start") return { url: `${location.pathname}${location.search}#graphics-canva-linked` };
      if (op === "open") return { designId: body.designId || "DTEST1", editUrl: "https://www.canva.com/api/design/tok1/edit?target_state=x" };
      if (op === "designs") return { items: [{ id: "DTEST2", title: "Easter series", thumb: "", width: 1920, height: 1080, pages: 3, updated: 1764000000 }], continuation: null };
      if (op === "export") return { url: "demo/campus-cross.jpg", title: "Easter series", pages: 1 };
      return { ok: true };
    };
    return was;
  });
  const toastSays = (x) => page.waitForFunction((t) => document.querySelector("#toast")?.textContent.includes(t), x, { timeout: 8000 });
  const calls = (op) => page.evaluate((o) => __canva.calls.filter((c) => c[0] === o), op);
  try {
    // Not linked: someone who manages the church sees how to link it. In a preview, nothing connects.
    await goTo("graphics"); await page.waitForSelector(".canva-panel [data-act=canva-link]"); await expectText("Design in Canva too");
    await page.click("[data-act=canva-link]"); await toastSays("Nothing connects in this preview");
    // Live: linking goes to Canva and comes back to Graphics.
    await page.evaluate(() => { __app.CanvaApi.live = true; });
    await page.click("[data-act=canva-link]"); await toastSays("Canva is linked. Open a graphic in Canva");
    await page.waitForFunction(() => location.hash === "#graphics");
    if ((await calls("start"))[0]?.[1].returnTo?.endsWith("#graphics") !== true) throw new Error("linking should come back to Graphics");
    // The server marks the church as linked.
    await page.evaluate(() => { __app.S.church().canva = { name: "Riverside Media", linkedAt: new Date().toISOString() }; __app.S.save(); __app.render(); });
    await page.waitForSelector(".canva-panel [data-act=canva-browse]"); await expectText("Linked to Riverside Media");
    await shot("canva-linked");
    // Open a graphic in Canva: it goes up as a picture the same size, and the design is remembered.
    const gid = await page.evaluate(() => __app.S.add("graphics", { ...__app.gfxStart("sunday"), format: "portrait", updatedAt: new Date().toISOString() }).id);
    await goTo(`graphic-${gid}`); await page.click("[data-act=canva-open]");
    await page.waitForFunction(() => __canva.win.location.href?.includes("canva.com/api/design"));
    const open = (await calls("open"))[0][1], up = (await calls("upload"))[0];
    if (open.width !== 1080 || open.height !== 1350 || open.graphicId !== gid || open.imageUrl !== "demo/campus-cross.jpg" || up[2] !== "image/png") throw new Error(`opened wrong: ${JSON.stringify({ open, up })}`);
    await page.waitForSelector("[data-act=canva-pull]"); await expectText("Edit in Canva");
    if ((await page.evaluate((id) => __app.S.get("graphics", id).canva?.designId, gid)) !== "DTEST1") throw new Error("the design should be remembered");
    // Again: the same design, and no new upload.
    await page.click("[data-act=canva-open]"); await page.waitForFunction(() => __canva.calls.filter((c) => c[0] === "open").length === 2);
    const again = (await calls("open"))[1][1];
    if (again.designId !== "DTEST1" || again.imageUrl || (await calls("upload")).length !== 1) throw new Error("opening again should go to the same design");
    // Bring it back: the design becomes the graphic's picture.
    await page.click("[data-act=canva-pull]"); await toastSays("Brought back from Canva");
    const g = await page.evaluate((id) => __app.S.get("graphics", id), gid);
    if (g.layout !== "picture" || g.photo !== "demo/campus-cross.jpg" || g.canva.before?.layout !== "center") throw new Error(`not brought back: ${JSON.stringify({ layout: g.layout, photo: g.photo, canva: g.canva })}`);
    await page.waitForSelector('.gfx-layout input[value=picture]:checked');
    // Return in the Canva editor brings the design back onto its graphic.
    await page.evaluate((id) => { location.hash = `#canvaback-${id}-DTEST9`; }, gid);
    await page.waitForFunction((id) => location.hash === `#graphic-${id}` && __app.S.get("graphics", id).canva?.designId === "DTEST9", gid);
    // Bring in any design: it becomes a new graphic in the closest size.
    await goTo("graphics"); await page.click("[data-act=canva-browse]"); await page.waitForSelector("#scrim .canva-design");
    await page.waitForFunction(() => document.querySelector("#scrim")?.textContent.includes("3 pages, brings in the first")); await shot("canva-bring-in");
    await page.fill("#scrim [data-form=canva-search] input", "easter"); await page.press("#scrim [data-form=canva-search] input", "Enter");
    await page.waitForFunction(() => __canva.calls.some((c) => c[0] === "designs" && c[1].query === "easter"));
    await page.waitForSelector("#scrim .canva-design"); await page.click("#scrim .canva-design");
    await page.waitForFunction(() => { const g = __app.S.list("graphics").find((x) => x.canva?.designId === "DTEST2"); return g && location.hash === `#graphic-${g.id}`; });
    const made = await page.evaluate(() => __app.S.list("graphics").find((x) => x.canva?.designId === "DTEST2"));
    if (made.layout !== "picture" || made.title !== "Easter series" || made.format !== "slide") throw new Error(`brought in wrong: ${JSON.stringify(made)}`);
    // Unlink.
    await goTo("graphics"); await page.click("[data-act=canva-unlink]"); await page.click("#scrim [data-act=canva-unlink-yes]");
    await page.waitForSelector(".canva-panel [data-act=canva-link]");
    if (await page.evaluate(() => !!__app.S.church().canva)) throw new Error("should be unlinked");
    await goTo(`graphic-${gid}`); if (await page.$("[data-act=canva-open]")) throw new Error("no Canva buttons once unlinked");
  } finally {
    await page.evaluate((was) => { const A = __app, S = A.S; A.CanvaApi.live = null; delete S.church().canva; const m = S.state.memberships.find((x) => x.churchId === "riverside" && x.userId === S.me().id); m.roleId = was; S.save(); }, role);
  }
});

await step("delete my account", async () => {
  // Without a server (this preview), it says there's nothing to delete and how to ask by email.
  await goTo("delete-account"); await expectText("there's no account on a server to delete"); await expectText("privacy@ourfaithfulchurch.com");
  // Signed in to a live server (a stand-in that answers like delete_my_account()).
  const cx = await browser.newContext({ viewport: { width: 390, height: 844 } }), p = await cx.newPage();
  p.on("pageerror", (e) => errors.push(`delete account pageerror: ${e.message}`));
  await p.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await p.goto(base + "?debug#welcome"); await p.fill("input[name=name]", "Sam Delete"); await p.fill("input[name=email]", "sam@example.com");
  // Wait for the welcome form to finish, not a fixed time: on a busy machine half a second wasn't always enough, and the
  // app then sent this page back to the welcome screen, which has no Delete link.
  await p.click("form[data-form=welcome] button"); await p.waitForFunction(() => __app.S.me()?.name === "Sam Delete");
  await p.evaluate(() => { const S = __app.S, me = S.me().id; S.state.prefs ||= {}; S.state.prefs.askPresence = false; S.state.current = "riverside";
    if (!S.state.memberships.some((m) => m.churchId === "riverside" && m.userId === me)) S.state.memberships.push({ churchId: "riverside", userId: me, roleId: "member", locations: [], joined: new Date().toISOString() });
    S.state.recurring ||= []; S.state.recurring.push({ id: "rec-del", churchId: "riverside", by: me, amount: 25, frequency: "monthly", active: true }); S.save();
    // Anything else the app asks the server just never answers, so this device keeps its sample church.
    const chain = new Proxy(function () {}, { get: (t, k) => (k === "then" ? () => {} : chain), apply: () => chain });
    window.__rpc = { error: { message: "You're the primary account holder of Somewhere. Make someone else the primary account holder, or deactivate the church, before deleting your account." } };
    Object.assign(__app.Backend, { on: true, ready: true, user: { id: me, email: "sam@example.com", user_metadata: { password_set: true } }, client: { rpc: async (name) => { window.__called = name; return window.__rpc; }, from: () => chain, channel: () => chain, removeChannel: () => {}, auth: { signOut: async () => ({ error: null }) } } });
    __app.Backend.signOut = async () => ({}); __app.render(); });
  await p.evaluate(() => { location.hash = "me"; }); await p.waitForSelector('a.row[href="#delete-account"]');
  await p.evaluate(() => { location.hash = "delete-account"; }); await p.waitForSelector(".delete-account");
  // A recurring gift running: it says to stop it first, and the button is off.
  if (!(await p.textContent(".delete-blockers")).includes("recurring gift")) throw new Error("a running recurring gift should be named");
  if (!(await p.isDisabled('form[data-form="delete-account"] button.danger'))) throw new Error("deleting should wait until the recurring gift is stopped");
  await p.screenshot({ path: join(shots, "delete-account.png"), fullPage: true });
  await p.evaluate(() => { __app.S.state.recurring.find((r) => r.id === "rec-del").active = false; __app.S.save(); __app.render(); });
  await p.waitForFunction(() => !document.querySelector(".delete-blockers"));
  // Not typed: asks for DELETE. The server says no: shows why.
  await p.click('form[data-form="delete-account"] button.danger'); await p.waitForSelector("form[data-form=delete-account] .err:has-text('Type DELETE')");
  await p.fill("form[data-form=delete-account] input[name=confirm]", "delete"); await p.click('form[data-form="delete-account"] button.danger');
  await p.waitForSelector("form[data-form=delete-account] .err:has-text('primary account holder of Somewhere')");
  if ((await p.evaluate(() => window.__called)) !== "delete_my_account") throw new Error("it should ask the server to delete the account");
  // The server deletes it: the device forgets the account and the website confirms.
  await p.evaluate(() => { window.__rpc = { data: { kept: 1, removed: 4 }, error: null }; });
  await p.fill("form[data-form=delete-account] input[name=confirm]", "DELETE");
  await Promise.all([p.waitForURL(/\/delete-account\/\?done$/), p.click('form[data-form="delete-account"] button.danger')]);
  await p.waitForSelector("#done:not([hidden])");
  const left = await p.evaluate(() => Object.keys(localStorage).filter((k) => /^our-faithful-v1/.test(k)));
  if (left.length) throw new Error(`this device should forget the deleted account: ${left}`);
  await cx.close();
});

await browser.close(); server.close();
if (errors.length) { console.error(`FAILED (${errors.length})\n` + errors.join("\n")); process.exit(1); }
console.log("All screens rendered without errors. Screenshots in .shots/");
