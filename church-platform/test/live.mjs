// Runs the built app the way the published site runs: under a sub-path (/Apps/, like GitHub Pages) and connected to
// Supabase. Supabase itself is simulated here (sign-in codes and an in-memory copy of the tables), so this checks the
// app's own live-mode wiring: signing in, a new account, registering a church, data surviving a reload, signing out.
// It doesn't check the real project's security rules or server functions; SETUP.md step 12 lists those checks.
// Run: node build.mjs && node test/live.mjs   (needs Playwright, and npm to fetch supabase-js the first time)
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { tmpdir } from "node:os";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(process.env.PLAYWRIGHT_DIR || "/opt/npm-tools/node_modules", "playwright")); }
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..", "dist"), shots = join(here, "..", ".shots");
mkdirSync(shots, { recursive: true });

// The app loads supabase-js from jsDelivr; serve the same version from npm instead.
const backendSrc = readFileSync(join(here, "..", "src", "js", "70-backend.js"), "utf8");
const version = backendSrc.match(/supabase-js@([\d.]+)/)[1];
const cache = join(tmpdir(), `supabase-js-${version}`), bundle = join(cache, "supabase.esm.js");
if (!existsSync(bundle)) {
  mkdirSync(cache, { recursive: true });
  execSync(`npm install --silent --prefix "${cache}" @supabase/supabase-js@${version} esbuild`, { stdio: "inherit" });
  execSync(`"${join(cache, "node_modules", ".bin", "esbuild")}" "${join(cache, "node_modules", "@supabase", "supabase-js")}" --bundle --format=esm --platform=browser --outfile="${bundle}" --log-level=warning`, { stdio: "inherit" });
}
const config = readFileSync(join(root, "config.js"), "utf8");
const supabaseUrl = (config.match(/supabaseUrl:\s*"([^"]+)"/) || [])[1];
if (!supabaseUrl) { console.log("dist/config.js doesn't name a Supabase project, so there's no live mode to test."); process.exit(0); }
const supaHost = new URL(supabaseUrl).host;

const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (!path.startsWith("/Apps/")) { res.writeHead(404); return res.end(); }
  const p = join(root, path.slice(6).replace(/^$|\/$/, "index.html"));
  if (!p.startsWith(root) || !existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p));
}).listen(0);
const base = `http://localhost:${server.address().port}/Apps/`;

// ----- A small stand-in for Supabase: auth codes, and tables kept in memory -----
const db = {};
const keys = { records: ["kind", "id"], memberships: ["church_id", "user_id"], roles: ["church_id", "key"], profile_private: ["user_id"], families: ["user_id"], push_subscriptions: ["endpoint"] };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const uid = "11111111-2222-4333-8444-555555555555", exp = Math.floor(Date.now() / 1000) + 3600;
const user = { id: uid, aud: "authenticated", role: "authenticated", email: "tester@example.com", email_confirmed_at: new Date().toISOString(), app_metadata: { provider: "email" }, user_metadata: {}, created_at: new Date().toISOString() };
const users = { [uid]: user }, passwords = {};
// People's accounts by email. tester@example.com doesn't exist until the test creates it with "I'm new here".
const accounts = {};
function account(email, create) {
  if (!accounts[email] && create) {
    const u = email === user.email ? user : { ...user, id: `aaaaaaaa-0000-4000-8000-${String(Object.keys(users).length).padStart(12, "0")}`, email, user_metadata: {} };
    users[u.id] = u; accounts[email] = { user: u, password: null };
  }
  return accounts[email] || null;
}
const body = (req) => { try { return JSON.parse(req.postData() || "{}"); } catch { return {}; } };
const payCalls = [];   // what the app asked the checkout function for
const sessionFor = (u) => ({ access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: u.id, exp, role: "authenticated", aud: "authenticated", email: u.email })}.x`, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: `r-${u.id}`, user: u });
const session = sessionFor(user);
const caller = (req) => { try { return users[JSON.parse(Buffer.from((req.headers().authorization || "").split(".")[1] || "", "base64url").toString()).sub] || null; } catch { return null; } };
// What the device-pair server function does: a new account for the device, with a device membership.
function pairDevice(code) {
  const dev = (db.records || []).find((r) => r.kind === "devices" && r.data.code === code);
  if (!dev) return [404, { error: "That code didn't work." }];
  const id = `dddddddd-0000-4000-8000-${String(Object.keys(users).length).padStart(12, "0")}`, email = `device-${dev.id}@devices.our-faithful.invalid`;
  users[id] = { ...user, id, email }; passwords[email] = { id, password: "pw" };
  (db.profiles ||= []).push({ id, name: dev.data.name });
  (db.profile_private ||= []).push({ user_id: id, data: { current: dev.church_id } });
  (db.memberships ||= []).push({ church_id: dev.church_id, user_id: id, role_key: `device:${dev.data.type}`, locations: "all", listed: false });
  Object.assign(dev, { owner: id, data: { ...dev.data, status: "paired", deviceUser: id, code: null, pairedAt: new Date().toISOString(), lastSeen: new Date().toISOString() } });
  return [200, { email, password: "pw", deviceId: dev.id }];
}
const filterRows = (rows, params) => {
  for (const [col, v] of params) {
    if (["select", "order", "offset", "limit", "on_conflict", "columns"].includes(col)) continue;
    if (v.startsWith("eq.")) rows = rows.filter((r) => String(r[col]) === v.slice(3));
    else if (v.startsWith("in.(")) { const set = v.slice(4, -1).split(",").map((x) => x.replace(/^"|"$/g, "")); rows = rows.filter((r) => set.includes(String(r[col]))); }
  }
  return rows;
};
const calls = new Set();
let supaCalls = 0;   // every request the app makes to Supabase
const rpcCalls = [], lifecycleCalls = [], hiddenChurches = new Set();   // deactivating a church: what was asked of the server, and churches the rules now hide
let pairCalls = 0, refuseDevices = false;   // pairing requests seen; and a switch that makes the database refuse device records
async function supabase(route) {
  supaCalls++;
  const req = route.request(), u = new URL(req.url()), m = req.method();
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
  if (m === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
  const json = (status, body, extra = {}) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json", ...extra }, body: body === undefined ? "" : JSON.stringify(body) });
  const p = u.pathname; calls.add(`${m} ${p.replace(/\/rest\/v1\//, "/")}`);
  if (p === "/auth/v1/otp") { const b = body(req); return account(b.email, b.create_user !== false) ? json(200, {}) : json(422, { code: "otp_disabled", error_code: "otp_disabled", msg: "Signups not allowed for otp" }); }
  if (p === "/auth/v1/verify") { const a = account(body(req).email, false); return a ? json(200, sessionFor(a.user)) : json(403, { code: "otp_expired", msg: "Token has expired or is invalid" }); }
  if (p === "/auth/v1/token") {
    if (u.searchParams.get("grant_type") !== "password") return json(200, session);
    const b = body(req), a = accounts[b.email], d = passwords[b.email];
    if (a && a.password && a.password === b.password) return json(200, sessionFor(a.user));
    if (d && d.password === b.password) return json(200, sessionFor(users[d.id]));
    return json(400, { code: "invalid_credentials", error_code: "invalid_credentials", msg: "Invalid login credentials" });
  }
  if (p === "/auth/v1/user" && m === "PUT") {
    const who = caller(req), b = body(req); if (!who) return json(401, { msg: "not signed in" });
    const a = accounts[who.email]; if (b.password) { if (a && a.password === b.password) return json(422, { code: "same_password", msg: "New password should be different from the old password." }); if (a) a.password = b.password; }
    if (b.data) who.user_metadata = { ...who.user_metadata, ...b.data };
    return json(200, who);
  }
  if (p === "/auth/v1/user") return json(200, caller(req) || user);
  if (p === "/auth/v1/logout") return route.fulfill({ status: 204, headers: cors });
  if (p === "/rest/v1/rpc/reset_training_church") { const c = body(req).c; db.records = (db.records || []).filter((r) => r.church_id !== c); return json(200, null); }
  if (p === "/rest/v1/rpc/church_deactivation") {
    // The server's side of deactivating, as schema.sql does it for the primary account holder.
    const b = body(req), c = (db.churches || []).find((x) => x.id === b.c), who = caller(req) || user, now = new Date().toISOString();
    rpcCalls.push(b);
    if (!c) return json(400, { message: "Church not found" });
    if (c.owner_id !== who.id) return json(400, { message: "Only the primary account holder can deactivate the church account" });
    const d = b.action === "deactivate" ? { status: "deactivated", by: who.id, at: now, purgeAt: new Date(Date.now() + 365 * 86400e3).toISOString(), ...(b.note ? { reason: b.note } : {}) }
      : b.action === "reactivate" ? { status: "active", reactivatedAt: now } : null;
    if (!d) return json(400, { message: "Unknown action" });
    c.data = { ...c.data, deactivation: d };
    return json(200, d);
  }
  if (p === "/functions/v1/church-lifecycle") { lifecycleCalls.push(body(req)); return json(200, { email: "sent", emailReady: true }); }
  if (p.startsWith("/rest/v1/rpc/")) return json(200, []);
  if (p === "/functions/v1/device-pair") { const b = JSON.parse(req.postData() || "{}"); if (b.action === "pair") { pairCalls++; await new Promise((r) => setTimeout(r, 250)); const [status, body] = pairDevice(String(b.code).toUpperCase()); return json(status, body); } return json(200, { ok: true }); }
  if (p === "/functions/v1/payments-setup") {
    const b = body(req), church = (db.churches || []).find((c) => c.id === b.churchId);
    if (b.action === "options") return json(200, { stripeConnect: false, providers: ["stripe", "paypal", "square"] });
    if (b.action === "connect") {
      if (b.provider !== "paypal" || b.keys?.clientId !== "pp-client" || b.keys?.secret !== "pp-secret") return json(400, { error: "PayPal didn't accept that Client ID and Secret. Copy them again from your app under Apps and Credentials." });
      church.data = { ...church.data, payments: { provider: "paypal", ready: true, mode: "test", account: "", methods: ["paypal"], recurring: true } };
      return json(200, { payments: church.data.payments });
    }
    if (b.action === "disconnect") { delete church.data.payments; return json(200, { ok: true }); }
  }
  if (p === "/functions/v1/checkout") { payCalls.push(body(req)); const b = body(req); return json(200, { url: `${b.origin}?paid=${b.kind}&checkout=co_live1&token=PAYPALORDER` }); }
  if (p === "/functions/v1/pay-confirm") {
    const b = body(req), last = payCalls.at(-1);
    if (b.checkout !== "co_live1" || !last) return json(404, { error: "Payment not found" });
    (db.records ||= []).push({ kind: "gifts", id: "paypal_CAP1", church_id: last.churchId, owner: uid, data: { by: uid, name: "Test Person", fundId: last.ref, amount: last.lines[0].amount, frequency: last.frequency, method: last.method, at: new Date().toISOString(), status: "paid", provider: "paypal" } });
    return json(200, { status: "paid", kind: "gift" });
  }
  if (p.startsWith("/functions/v1/")) return json(200, { ok: true });
  if (!p.startsWith("/rest/v1/")) return json(404, { message: "not simulated" });
  const table = p.slice(9), rows = (db[table] ||= []), params = [...u.searchParams];
  if (m === "GET") {
    // The security rules hide a deactivated church, and membership of it, from everyone but its primary account holder.
    const seen = table === "churches" ? rows.filter((r) => !hiddenChurches.has(r.id)) : table === "memberships" || table === "records" || table === "roles" ? rows.filter((r) => !hiddenChurches.has(r.church_id)) : rows;
    const out = filterRows(seen, params), off = +(u.searchParams.get("offset") || 0), lim = u.searchParams.get("limit");
    const page = lim ? out.slice(off, off + +lim) : out.slice(off);
    if ((req.headers().accept || "").includes("vnd.pgrst.object")) return page.length === 1 ? json(200, page[0]) : json(406, { code: "PGRST116", details: `The result contains ${page.length} rows`, message: "JSON object requested, multiple (or no) rows returned" });
    return json(200, page, { "content-range": `${off}-${off + page.length - 1}/*` });
  }
  if (m === "POST") {
    if (refuseDevices && table === "records" && [].concat(JSON.parse(req.postData() || "[]")).some((r) => r.kind === "devices")) return json(403, { code: "42501", message: "new row violates row-level security policy" });
    const body = [].concat(JSON.parse(req.postData() || "[]")), cols = (u.searchParams.get("on_conflict") || (keys[table] || ["id"]).join(",")).split(",");
    for (const r of body) { const at = rows.findIndex((x) => cols.every((c) => String(x[c]) === String(r[c])));
      // Like the database's guard: a browser's copy of the settings never changes the deactivation record.
      if (table === "churches" && r.data) { const kept = at >= 0 ? rows[at].data?.deactivation : undefined; r.data = { ...r.data }; delete r.data.deactivation; if (kept) r.data.deactivation = kept; }
      if (at >= 0) rows[at] = { ...rows[at], ...r }; else rows.push(r); }
    return json(201, (req.headers().prefer || "").includes("return=representation") ? body : undefined);
  }
  if (m === "PATCH") { const body = JSON.parse(req.postData() || "{}"); filterRows(rows, params).forEach((r) => Object.assign(r, body)); return json(204); }
  if (m === "DELETE") { const gone = new Set(filterRows(rows, params)); db[table] = rows.filter((r) => !gone.has(r)); return json(204); }
  return json(405, { message: "method not simulated" });
}

const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined) });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
// Playwright tries the newest route first, so the catch-all goes in first: nothing leaves this machine.
await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
await ctx.route(/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: readFileSync(bundle) }));
await ctx.route((url) => url.host === supaHost, supabase);
const page = await ctx.newPage();
page.setDefaultTimeout(+process.env.STEP_TIMEOUT || 10000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|WebSocket|realtime/i.test(m.text())) errors.push(`console: ${m.text()}`); });
let failed = 0;
const shot = (name) => page.screenshot({ path: join(shots, `live-${name}.png`) });
async function step(name, fn) {
  try { await fn(); console.log(`ok   ${name}`); }
  catch (e) { failed++; console.log(`FAIL ${name}: ${e.message.split("\n")[0]}`); await shot(`fail-${name.replace(/\W+/g, "-")}`).catch(() => {}); }
}
const appText = () => page.textContent("#app");
// The opening summary has its own smoke test. Dismiss it when it blocks actions in these flows.
const openingSummary = page.getByRole("dialog", { name: "Your pending items" });
const dismissOpeningSummary = () => openingSummary.getByRole("button", { name: "Dismiss" }).click();
await page.addLocatorHandler(openingSummary, dismissOpeningSummary);

await step("opens at /Apps/ and asks: new here, or have an account?", async () => {
  await page.goto(base + "?debug");
  await page.waitForSelector(".signin-choice");
  if (await page.$("form[data-form=welcome]")) throw new Error("shows the browser-only welcome form");
  if (!(await page.title()).includes("Our Faithful")) throw new Error(`title is ${await page.title()}`);
  await shot("1-signin");
});
await step("app files load under the sub-path", async () => {
  for (const f of ["manifest.webmanifest", "icons/icon-192.png", "sw.js", "config.js", "bible/BSB-nt.json"]) { const r = await page.request.get(base + f); if (!r.ok()) throw new Error(`${f}: ${r.status()}`); }
  const scope = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then((r) => r.scope), new Promise((ok) => setTimeout(() => ok("not ready"), 8000))]));
  if (!scope.endsWith("/Apps/")) throw new Error(`service worker scope: ${scope}`);
});
await step("device pairing opens without signing in", async () => {
  await page.click("a[href='#pair']"); await page.waitForSelector("form[data-form=pair]");
  await page.goBack(); await page.waitForSelector(".signin-choice");
});
await step("creates an account: email code, then name and password", async () => {
  await page.click("[data-act=signin-mode][data-mode=new]");
  await page.fill("form[data-form=signin-email] input[name=email]", "Tester@Example.com "); await page.click("form[data-form=signin-email] button.btn");
  await page.waitForSelector("form[data-form=signin-code]"); await shot("2-code");
  await page.fill("form[data-form=signin-code] input[name=code]", "123456"); await page.click("form[data-form=signin-code] button.btn");
  await page.waitForSelector("form[data-form=account-setup]"); // then a name and a password
  await page.fill("form[data-form=account-setup] input[name=name]", "Test Person");
  await page.fill("form[data-form=account-setup] input[name=password]", "grace and peace");
  await page.fill("form[data-form=account-setup] input[name=password2]", "grace and pease"); await page.click("form[data-form=account-setup] button.btn");
  await page.waitForSelector("text=The two passwords don't match");
  await page.fill("form[data-form=account-setup] input[name=password2]", "grace and peace"); await shot("2b-setup");
  await page.click("form[data-form=account-setup] button.btn");
  await page.waitForFunction(() => /church/i.test(document.querySelector("#app").textContent) && !document.querySelector("form[data-form=account-setup], form[data-form=welcome]"));
  if (accounts["tester@example.com"]?.password !== "grace and peace" || !user.user_metadata.password_set) throw new Error("the password wasn't saved");
  await shot("3-churches");
});
await step("registers a church and it saves to the database", async () => {
  await page.evaluate(() => { location.hash = "start"; });
  await page.fill("input[name=name]", "Test Fellowship"); await page.fill("input[name=locName0]", "Main"); await page.fill("input[name=locCode0]", "MAIN");
  await page.click("form[data-form=start-church] button.btn:not([type=button])"); await page.waitForSelector("text=Getting started");
  await page.waitForFunction(() => true); await page.waitForTimeout(1500); // sync runs shortly after a change
  if (!(db.churches || []).some((c) => /Test Fellowship/.test(JSON.stringify(c)))) {
    const st = await page.evaluate(async () => { const B = __app.Backend; let err = null; try { B.pushing = false; await B.flush(); } catch (e) { err = String(e.stack || e).slice(0, 500); } return { ready: B.ready, on: B.on, user: !!B.user, snap: B.snap?.size, rows: (() => { try { return B.rows().length; } catch (e) { return "rows threw: " + e.message; } })(), err }; });
    throw new Error(`church not saved; tables: ${Object.keys(db).join(", ")}; ${JSON.stringify(st)}`);
  }
  if (!(db.memberships || []).some((m) => m.user_id === uid)) throw new Error("membership not saved");
  if (!(db.profiles || []).some((p) => p.id === uid && /Test Person/.test(JSON.stringify(p)))) throw new Error("profile name not saved");
  await shot("4-church");
});
await step("adds an announcement, which survives a reload", async () => {
  await page.evaluate(() => { location.hash = "admin-news"; }); await page.waitForTimeout(400);
  const add = await page.$("[data-act=admin-new], [data-act=news-new], button:has-text('Add')"); if (!add) throw new Error("no add button on the announcements screen");
  await add.click(); await page.waitForSelector("#scrim form");
  await page.fill("#scrim input[name=title]", "Coffee after the service");
  const announcementBody = "Join us in the lobby. ".repeat(8) + "The full details end here.";
  await page.fill("#scrim textarea[name=body]", announcementBody);
  await page.check("#scrim input[name=push]");
  await page.click("#scrim form button.btn:not([type=button]):not(.danger)"); await page.waitForSelector("#scrim", { state: "detached" }); await page.waitForTimeout(1500);
  const announcement = (db.records || []).find((r) => r.kind === "news" && r.data.title === "Coffee after the service");
  if (!announcement) throw new Error("announcement not saved");
  const link = `#news-${announcement.id}`;
  const notification = () => (db.records || []).find((r) => r.kind === "notifications" && r.owner === uid && r.data.link === link);
  if (!notification() || notification().data.announcementId !== announcement.id) throw new Error("announcement notification needs a specific link and ID");
  await page.evaluate(() => { location.hash = "home"; });
  await page.waitForURL(/#home$/);
  await page.removeLocatorHandler(openingSummary);
  try {
    await page.reload();
    await page.waitForSelector(".home-top", { timeout: 15000 });
    if (!(await appText()).includes("Coffee after the service")) throw new Error("announcement missing after reload");
    if (!(await appText()).includes("Test Fellowship")) throw new Error("church missing after reload");
    await shot("5-after-reload");
    // An announcement opened from the pending-items sheet must save both read markers.
    await openingSummary.getByRole("link", { name: /Coffee after the service/ }).click();
  } finally {
    await page.addLocatorHandler(openingSummary, dismissOpeningSummary);
  }
  await page.getByText(/The full details end here/).waitFor();
  await page.evaluate(() => __app.Backend.push());
  const prefs = (db.profile_private || []).find((p) => p.user_id === uid)?.data;
  if (!prefs?.seen?.includes(announcement.id) || !notification().data.read) throw new Error("opening the announcement did not save both read markers");
  await page.reload();
  await page.getByText(/The full details end here/).waitFor();
  // Read ones move to Earlier notifications.
  await page.evaluate(() => { location.hash = "alerts-earlier"; });
  const announcementRow = page.locator(`.inbox-row[data-key="news:${link.replace("#news-", "")}"]`);
  await announcementRow.waitFor();
  if (await announcementRow.evaluate((el) => el.classList.contains("unread"))) throw new Error("announcement showed as new after signing back into the app");
});
await step("Bible highlights and notes save to the account", async () => {
  await page.evaluate(() => { location.hash = "bible-john-3-16"; }); await page.waitForSelector("#v16", { timeout: 15000 });
  await page.click("#v16"); await page.click("[data-act=bible-hl][data-c=yellow]"); await page.waitForSelector("#v16.hl-yellow");
  await page.click("#v16"); await page.click(".bible-actions [data-act=bible-note]"); await page.fill("#scrim textarea[name=text]", "For God so loved.");
  await page.click("#scrim form button.btn:not([type=button])"); await page.waitForSelector("#scrim", { state: "detached" }); await page.waitForTimeout(1500);
  const priv = (db.profile_private || []).find((r) => r.user_id === uid)?.data || {};
  if (priv.highlights?.["42.3.16"] !== "yellow" || priv.verseNotes?.["42.3.16-16"]?.text !== "For God so loved.") throw new Error("highlights and notes weren't saved to the account");
  // After a reload the note comes back from the account; wait for it rather than a fixed pause (a busy machine is slower).
  await page.goto(base + "?debug#notes"); await page.reload();
  await page.waitForFunction(() => document.querySelector("#app")?.textContent.includes("For God so loved."), null, { timeout: 15000 })
    .catch(() => { throw new Error("the Bible note is missing after a reload"); });
});
// For checking the real security rules: the rows the app wrote, as it would send them to Supabase.
if (process.env.DUMP_DB) (await import("node:fs")).writeFileSync(process.env.DUMP_DB, JSON.stringify({ uid, db }, null, 1));
await step("pairs a presentation screen as a device", async () => {
  await page.evaluate(() => { location.hash = "devices"; }); await page.click("[data-act=device-new]");
  await page.locator("#scrim input[name=type][value=display]").evaluate((el) => el.click());
  await page.click("#scrim form button.btn:not([type=button])"); await page.waitForSelector("#scrim .pair-code");
  const code = (await page.textContent("#scrim .pair-code")).trim();
  // The code is only shown once the database has it, so it works the moment it's on screen.
  if (!(db.records || []).some((r) => r.kind === "devices" && r.data.code === code)) throw new Error("the pairing code was shown before the device was saved to the database");
  if (!(await page.$("#scrim .pair-qr")) || /practice code/.test(await page.textContent("#scrim"))) throw new Error("the live pairing sheet should offer the QR code, not call it practice");
  await page.click("#scrim [data-act=close-sheet]");
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx2.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await ctx2.route(/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: readFileSync(bundle) }));
  await ctx2.route((url) => url.host === supaHost, supabase);
  const tv = await ctx2.newPage(); tv.on("pageerror", (e) => errors.push(`device: ${e.message}`));
  await tv.goto(base + `#pair-${code}`); await tv.waitForSelector("form[data-form=pair]"); await tv.click("form[data-form=pair] button.btn");
  await tv.waitForSelector(".display .slide", { timeout: 15000 });
  if ((await tv.evaluate(() => location.hash)) !== "#display-follow") throw new Error(`device went to ${await tv.evaluate(() => location.hash)}`);
  await tv.evaluate(() => { location.hash = "admin"; }); await tv.waitForTimeout(400);
  if ((await tv.evaluate(() => location.hash)) !== "#display-follow") throw new Error("the device left its screen");
  await tv.screenshot({ path: join(shots, "live-6-device.png") });
  await page.waitForTimeout(300); await page.reload(); await page.evaluate(() => { location.hash = "devices"; }); await page.waitForTimeout(800);
  if (!/Online/.test(await appText())) throw new Error("the admin doesn't see the device online");
  // The device stays signed in: with its session gone (a power cut mid-renewal, storage cleared), it signs itself back in.
  const dropSession = () => tv.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("sb-")).forEach((k) => localStorage.removeItem(k)));
  await dropSession(); await tv.reload();
  await tv.waitForSelector(".display .slide", { timeout: 15000 });
  if ((await tv.evaluate(() => location.hash)) !== "#display-follow") throw new Error(`after losing its session the device went to ${await tv.evaluate(() => location.hash)}`);
  // Removed under Screens and devices (its account is gone): it asks for a new code instead of trying forever.
  Object.keys(passwords).filter((e) => e.startsWith("device-")).forEach((e) => delete passwords[e]);
  await dropSession(); await tv.reload();
  await tv.waitForFunction(() => location.hash === "#pair", null, { timeout: 15000 });
  if (!/removed or set up again/.test(await tv.textContent("#app"))) throw new Error("the removed device doesn't say why it needs a code");
  if (await tv.evaluate(() => localStorage.getItem("our-faithful-device-signin"))) throw new Error("the removed device kept its saved sign-in");
  await ctx2.close();
});
await step("pairs a room display", async () => {
  await page.evaluate(() => { location.hash = "admin-rooms"; }); await page.waitForSelector("[data-act=room-info][data-loc]");
  await page.click("[data-act=room-info][data-loc] >> nth=0"); await page.waitForSelector("#scrim form[data-form=room-info]");
  await page.fill("#scrim input[name=name]", "Room 12"); await page.fill("#scrim input[name=number]", "12"); await page.fill("#scrim input[name=where]", "Upstairs, by the library");
  await page.click("#scrim form button.btn:not([type=button])"); await page.waitForSelector("#scrim", { state: "detached" }); await page.waitForTimeout(1200);
  const loc = (db.locations || []).find((l) => (l.data.rooms || []).includes("Room 12"));
  if (loc?.data.roomInfo?.["Room 12"]?.where !== "Upstairs, by the library") throw new Error("the room's details weren't saved");
  await page.click('[data-act=room-info][data-room$="Room%2012"]'); await page.click("#scrim [data-act=device-new][data-type=room]");
  await page.click("#scrim form button.btn:not([type=button])"); await page.waitForSelector("#scrim .pair-code");
  const code = (await page.textContent("#scrim .pair-code")).trim(); await page.waitForTimeout(1200); await page.click("#scrim [data-act=close-sheet]");
  const dev = (db.records || []).find((r) => r.kind === "devices" && r.data.code === code);
  if (dev?.data.type !== "room" || dev.data.settings.room !== "Room 12" || dev.location_id !== loc.id) throw new Error("the room display wasn't saved with its room");
  const ctx3 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx3.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await ctx3.route(/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: readFileSync(bundle) }));
  await ctx3.route((url) => url.host === supaHost, supabase);
  const tv = await ctx3.newPage(); tv.on("pageerror", (e) => errors.push(`room display: ${e.message}`));
  await tv.goto(base + `#pair-${code}`); await tv.click("form[data-form=pair] button.btn");
  await tv.waitForSelector(".room-hint", { timeout: 15000 });
  if ((await tv.evaluate(() => location.hash)) !== "#display-room") throw new Error(`the room display went to ${await tv.evaluate(() => location.hash)}`);
  if (!/Room 12/.test(await tv.textContent(".room-hint"))) throw new Error("the room display doesn't name its room");
  await tv.screenshot({ path: join(shots, "live-7-room-display.png") });
  await ctx3.close();
});
await step("a pairing code isn't shown until the device is saved", async () => {
  refuseDevices = true;
  await page.evaluate(() => { location.hash = "devices"; }); await page.click("[data-act=device-new]");
  await page.locator("#scrim input[name=type][value=display]").evaluate((el) => el.click());
  await page.fill("#scrim input[name=name]", "Balcony screen");
  await page.click("#scrim form button.btn:not([type=button])"); await page.waitForSelector("#scrim [role=alert]");
  if (await page.$("#scrim .pair-code")) throw new Error("a code was shown for a device the database refused");
  if (!/couldn't be saved yet/.test(await page.textContent("#scrim"))) throw new Error("the sheet doesn't say the device wasn't saved");
  await shot("6b-device-not-saved");
  refuseDevices = false;
  await page.click("#scrim [data-act=device-code]"); await page.waitForSelector("#scrim .pair-code");
  const code = (await page.textContent("#scrim .pair-code")).trim();
  if (!(db.records || []).some((r) => r.kind === "devices" && r.data.code === code)) throw new Error("trying again didn't save the device");
  await page.click("#scrim [data-act=close-sheet]");
});
const deviceContext = async (w = 1280, h = 720) => {
  const c = await browser.newContext({ viewport: { width: w, height: h } });
  await c.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await c.route(/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: readFileSync(bundle) }));
  await c.route((url) => url.host === supaHost, supabase);
  return c;
};
const waitingCode = (name) => (db.records || []).find((r) => r.kind === "devices" && r.data.name === name && r.data.status !== "paired")?.data.code;
await step("a wrong code says what to check, and a double tap pairs the device once", async () => {
  const c = await deviceContext(), tv = await c.newPage(); tv.on("pageerror", (e) => errors.push(`pairing device: ${e.message}`));
  await tv.goto(base + "#pair"); await tv.waitForSelector("form[data-form=pair]");
  if (/practice/.test(await tv.textContent("form[data-form=pair]"))) throw new Error("the live pairing screen talks about practice codes");
  await tv.fill("input[name=code]", "ZZZZZZ"); await tv.click("form[data-form=pair] button.btn"); await tv.waitForSelector("form[data-form=pair] .pair-help");
  if (!/demo, in training or in a preview/.test(await tv.textContent(".pair-help"))) throw new Error("a failed code doesn't explain practice codes");
  await tv.screenshot({ path: join(shots, "live-6c-pair-failed.png") });
  const code = waitingCode("Balcony screen"); if (!code) throw new Error("no code waiting for the balcony screen");
  pairCalls = 0;
  await tv.fill("input[name=code]", code);
  await tv.evaluate(() => { const f = document.querySelector("form[data-form=pair]"); f.requestSubmit(); f.requestSubmit(); f.requestSubmit(); });
  await tv.waitForSelector(".display .slide", { timeout: 15000 });
  if (pairCalls !== 1) throw new Error(`three quick taps sent ${pairCalls} pairing requests`);
  await c.close();
});
await step("a browser left in training pairs with a real code and becomes the device", async () => {
  // The church adds another screen. The browser it's set up on is in training, with a person's sign-in left over too.
  await page.evaluate(() => { location.hash = "devices"; }); await page.click("[data-act=device-new]");
  await page.locator("#scrim input[name=type][value=display]").evaluate((el) => el.click());
  await page.fill("#scrim input[name=name]", "Fellowship hall screen");
  await page.click("#scrim form button.btn:not([type=button])"); await page.waitForSelector("#scrim .pair-code");
  const code = (await page.textContent("#scrim .pair-code")).trim(); await page.click("#scrim [data-act=close-sheet]");
  const person = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("sb-")));
  const c = await deviceContext(), tv = await c.newPage(); tv.on("pageerror", (e) => errors.push(`training device: ${e.message}`));
  await tv.goto(base + "?training#pair"); await tv.waitForSelector("form[data-form=pair]");
  await tv.evaluate((entries) => entries.forEach(([k, v]) => localStorage.setItem(k, v)), person);
  if (!/A code from your church's real account works here too/.test(await tv.textContent("form[data-form=pair]"))) throw new Error("in training, the pairing screen doesn't say a real code works");
  await tv.fill("input[name=code]", code); await tv.click("form[data-form=pair] button.btn");
  await tv.waitForSelector(".display .slide", { timeout: 20000 });
  if ((await tv.evaluate(() => location.hash)) !== "#display-follow") throw new Error(`the device went to ${await tv.evaluate(() => location.hash)}`);
  const left = await tv.evaluate(() => ({ sandbox: localStorage.getItem("our-faithful-sandbox"), signin: !!localStorage.getItem("our-faithful-device-signin"), who: JSON.parse(Object.entries(localStorage).find(([k]) => /^sb-.*auth-token$/.test(k))?.[1] || "{}").user?.email || "" }));
  if (left.sandbox || !left.signin) throw new Error(`pairing didn't leave training and keep the device's sign-in: ${JSON.stringify(left)}`);
  if (!/@devices\./.test(left.who)) throw new Error(`the browser is signed in as ${left.who || "nobody"}, not as the device`);
  const dev = (db.records || []).find((r) => r.kind === "devices" && r.data.name === "Fellowship hall screen");
  if (dev?.data.status !== "paired") throw new Error("the database doesn't show the screen as paired");
  await tv.screenshot({ path: join(shots, "live-6d-paired-from-training.png") });
  await c.close();
});
await step("in training, a device's code is marked as practice", async () => {
  const c = await deviceContext(390, 844), p = await c.newPage(); p.on("pageerror", (e) => errors.push(`training admin: ${e.message}`));
  await p.goto(base + "?training&debug#devices"); await p.waitForSelector("[data-act=device-new]", { timeout: 15000 });
  await p.click("[data-act=device-new]"); await p.locator("#scrim input[name=type][value=display]").evaluate((el) => el.click());
  await p.click("#scrim form button.btn:not([type=button])"); await p.waitForSelector("#scrim .pair-code");
  const text = await p.textContent("#scrim");
  if (!/practice code/.test(text) || !/leave training, sign in to your church/.test(text) || await p.$("#scrim .pair-qr")) throw new Error("in training, the pairing sheet doesn't say the code is practice-only");
  if (!(await p.$("#scrim [data-act=sandbox-exit]"))) throw new Error("the practice sheet doesn't offer to leave training");
  await p.screenshot({ path: join(shots, "live-6e-practice-code.png") });
  await c.close();
});
const freshPage = async () => {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await c.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await c.route(/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: readFileSync(bundle) }));
  await c.route((url) => url.host === supaHost, supabase);
  const p = await c.newPage(); p.on("pageerror", (e) => errors.push(`link page: ${e.message}`)); return p;
};
await step("connects PayPal from Admin, Giving", async () => {
  await page.evaluate(() => { location.hash = "admin-giving"; }); await page.waitForSelector(".proc-list");
  await page.click("[data-act=processor-pick][data-p=paypal]"); await page.waitForSelector("form[data-form=processor-connect]");
  await page.fill("#scrim input[name=clientId]", "pp-client"); await page.fill("#scrim input[name=secret]", "wrong secret");
  await page.click("form[data-form=processor-connect] button.btn.block"); await page.waitForSelector("#scrim .err:has-text(\"didn't accept\")");
  await page.fill("#scrim input[name=secret]", "pp-secret"); await page.click("form[data-form=processor-connect] button.btn.block");
  await page.waitForSelector(".proc-head .proc-mark.paypal"); await page.waitForSelector("text=Test mode"); await shot("9-paypal-connected");
});
await step("gives through PayPal and comes back to a thank-you", async () => {
  await page.evaluate(() => { location.hash = "give"; }); await page.waitForSelector("#give-btn");
  if (await page.$("input[name=method][type=radio]")) throw new Error("PayPal has one way to pay; no choice should show");
  await page.waitForSelector("text=You'll finish on PayPal's secure page"); await shot("10-give-paypal");
  await page.click("[data-act=give-preset][data-n='100']"); await page.locator("input[name=frequency][value=monthly]").evaluate((el) => el.click());
  await page.click("#give-btn");
  await page.waitForSelector("text=Thank you!", { timeout: 15000 });
  const sent = payCalls.at(-1);
  if (sent.kind !== "gift" || sent.lines[0].amount !== 100 || sent.method !== "paypal" || sent.frequency !== "monthly" || !/\/Apps\/$/.test(sent.origin)) throw new Error(`checkout got ${JSON.stringify(sent)}`);
  if (await page.evaluate(() => location.search.includes("checkout"))) throw new Error("the address still has the checkout in it");
  await shot("11-paid");
  await page.evaluate(() => { location.hash = "history"; }); await page.waitForSelector("#main .row:has-text('PayPal')");
});
await step("cancelling at PayPal comes back to the Give screen", async () => {
  await page.goto(base + "?unpaid=gift&to=give&token=PAYPALORDER"); await page.waitForSelector("#give-btn", { timeout: 15000 });
  await page.waitForSelector("text=Payment was cancelled");
  if ((await page.evaluate(() => location.hash)) !== "#give") throw new Error("didn't go back to Give");
});
let trainingId = "";
await step("creates a shared training church from a copy of the real one", async () => {
  await page.goto(base + "?debug#admin"); await page.waitForSelector("a[href='#admin-training']", { timeout: 15000 });
  await page.click("a[href='#admin-training']"); await page.waitForSelector("form[data-form=training-create]");
  await page.locator("input[name=source][value=copy]").evaluate((el) => el.click());
  await page.click("form[data-form=training-create] button.btn.block");
  await page.waitForSelector(".training-bar", { timeout: 15000 }); await page.waitForTimeout(1200);
  const t = (db.churches || []).find((c) => c.data?.training);
  if (!t) throw new Error("no training church in the database");
  trainingId = t.id;
  const real = db.churches.find((c) => c.id === t.data.training.of);
  if (real?.data?.trainingChurch !== t.id) throw new Error("the real church doesn't point to its training church");
  if (t.data.defaults?.roleId !== "admin") throw new Error("people who join should be able to practise everything");
  const copied = (db.records || []).filter((r) => r.church_id === t.id && r.kind === "news");
  if (!copied.some((r) => /Coffee after the service/.test(r.data.title))) throw new Error("the announcement wasn't copied");
  if (copied.some((r) => (db.records || []).some((x) => x !== r && x.kind === r.kind && x.id === r.id))) throw new Error("copied records reused the real church's IDs");
  if ((db.records || []).some((r) => r.church_id === t.id && ["gifts", "prayers", "event_regs"].includes(r.kind))) throw new Error("personal records were copied");
  await shot("16-training-church");
});
await step("a teammate joins the training church and the team sees each other's changes", async () => {
  const p = await freshPage(); await p.goto(base);
  await p.click("[data-act=signin-mode][data-mode=new]");
  await p.fill("form[data-form=signin-email] input[name=email]", "teammate@example.com"); await p.click("form[data-form=signin-email] button.btn");
  await p.fill("form[data-form=signin-code] input[name=code]", "123456"); await p.click("form[data-form=signin-code] button.btn");
  await p.fill("form[data-form=account-setup] input[name=name]", "Terry Teammate"); await p.fill("input[name=password]", "practice makes"); await p.fill("input[name=password2]", "practice makes");
  await p.click("form[data-form=account-setup] button.btn"); await p.waitForFunction(() => !document.querySelector("form[data-form=account-setup]"));
  await p.evaluate(() => { location.hash = "churches"; }); await p.waitForSelector("#church-list");
  if (/Training/.test(await p.textContent("#church-list"))) throw new Error("the training church shows in Find your church");
  await p.evaluate((id) => { location.hash = `church-${id}`; }, trainingId); await p.click("[data-act=join-church]", { timeout: 15000 });
  await p.waitForSelector(".training-bar", { timeout: 15000 });
  for (let i = 0; i < 30 && !(db.memberships || []).some((x) => x.church_id === trainingId && x.user_id !== uid); i++) await p.waitForTimeout(200);   // saved a moment later
  const m = (db.memberships || []).find((x) => x.church_id === trainingId && x.user_id !== uid);
  if (m?.role_key !== "admin") throw new Error(`the teammate joined as ${m?.role_key}`);
  await p.evaluate(() => { location.hash = "connect"; }); await p.click("[data-act=prayer-new]");
  await p.fill("#scrim textarea[name=text]", "Terry's practice prayer"); await p.click("#scrim form button.btn:not([type=button])");
  await p.waitForSelector("text=Terry's practice prayer"); await p.waitForTimeout(1200);
  await p.context().close();
  await page.reload(); await page.waitForSelector(".training-bar", { timeout: 15000 });
  await page.evaluate(() => { location.hash = "connect"; }); await page.waitForSelector("text=Terry's practice prayer");
});
await step("resets the training church to sample content", async () => {
  await page.evaluate(() => { location.hash = "admin-training"; }); await page.waitForSelector("form[data-form=training-reset]");
  await page.locator("form[data-form=training-reset] input[name=source][value=sample]").evaluate((el) => el.click());
  await page.click("form[data-form=training-reset] button.btn"); await page.click("#scrim [data-act=training-reset-yes]");
  await page.waitForSelector("text=starts fresh", { timeout: 15000 }); await page.waitForTimeout(1500);
  const recs = (db.records || []).filter((r) => r.church_id === trainingId);
  if (recs.some((r) => /Terry's practice prayer/.test(JSON.stringify(r.data)))) throw new Error("the teammate's prayer survived the reset");
  if (!recs.some((r) => r.kind === "news" && /Parking lot/.test(r.data.title))) throw new Error("sample content didn't arrive");
  if (!(db.memberships || []).some((x) => x.church_id === trainingId && x.user_id !== uid)) throw new Error("the reset removed the teammate");
});
await step("deletes the training church; the real church is untouched", async () => {
  const realId = db.churches.find((c) => c.id === trainingId).data.training.of;
  const realNews = (db.records || []).filter((r) => r.church_id === realId).length;
  await page.evaluate(() => { location.hash = "admin-training"; }); await page.click("[data-act=training-delete]"); await page.click("#scrim [data-act=training-delete-yes]");
  await page.waitForFunction(() => !document.querySelector(".training-bar"), null, { timeout: 15000 }); await page.waitForTimeout(1500);
  if ((db.churches || []).some((c) => c.id === trainingId)) throw new Error("the training church is still there");
  if (db.churches.find((c) => c.id === realId).data.trainingChurch) throw new Error("the real church still points to it");
  if ((db.records || []).filter((r) => r.church_id === realId).length !== realNews) throw new Error("the real church's records changed");
});
await step("staff can practice on a copy of their church", async () => {
  await page.goto(base + "?debug#me"); await page.waitForSelector("[data-act=train-open]", { timeout: 15000 }); await page.click("[data-act=train-open]");
  await page.click("#scrim [data-act=train-copy]"); await page.waitForSelector(".sandbox-bar", { timeout: 15000 });
  await page.waitForSelector("text=Practice copy of Test Fellowship");
  const calls = supaCalls;
  await page.evaluate(() => { location.hash = "admin-news"; }); await page.waitForTimeout(300);
  await page.evaluate(() => { const S = __app.S; S.add("news", { title: "Practice only", body: "Not real", urgent: false, locationId: null, at: new Date().toISOString() }); S.flush(); __app.render(); });
  await page.waitForTimeout(800);
  if (supaCalls !== calls) throw new Error(`training reached Supabase ${supaCalls - calls} time(s)`);
  if ((db.records || []).some((r) => r.data?.title === "Practice only")) throw new Error("practice data reached the database");
  await shot("12-training-copy");
  await page.click(".sandbox-bar [data-act=sandbox-exit]"); await page.waitForFunction(() => !document.querySelector(".sandbox-bar") && /Test Fellowship/.test(document.querySelector("#app").textContent), null, { timeout: 15000 });
  if (await page.evaluate(() => /Practice only/.test(document.querySelector("#app").textContent))) throw new Error("practice data showed in the live app");
});
await step("an expired email link says what to do", async () => {
  const p = await freshPage();
  await p.goto(base + "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
  await p.waitForSelector(".signin-choice"); await p.waitForSelector("text=expired or was already used");
  if (/error/.test(await p.evaluate(() => location.href))) throw new Error("the error stayed in the address");
  await p.screenshot({ path: join(shots, "live-7-expired-link.png") }); await p.context().close();
});
await step("the email link signs you in", async () => {
  const p = await freshPage();
  await p.goto(base + `#access_token=${session.access_token}&expires_at=${exp}&expires_in=3600&refresh_token=r1&token_type=bearer&type=signup`);
  await p.waitForFunction(() => !document.querySelector("form[data-form^=signin]") && !/Signing you in/.test(document.querySelector("#app").textContent) && /Test Fellowship|Find your church/.test(document.querySelector("#app").textContent), null, { timeout: 15000 });
  if (/access_token/.test(await p.evaluate(() => location.href))) throw new Error("the sign-in token stayed in the address");
  await p.context().close();
});
await step("signing in with a code instead, typed with a space", async () => {
  const p = await freshPage(); await p.goto(base); await p.click("[data-act=signin-mode][data-mode=existing]");
  await p.fill("form[data-form=signin-password] input[name=email]", "tester@example.com"); await p.click("[data-act=signin-code-instead]");
  await p.waitForSelector("form[data-form=signin-code]"); await p.fill("input[name=code]", "123 456"); await p.click("form[data-form=signin-code] button.btn");
  await p.waitForFunction(() => !document.querySelector("form[data-form^=signin], form[data-form=account-setup]") && /Test Fellowship/.test(document.querySelector("#app").textContent), null, { timeout: 15000 });
  await p.context().close();
});
await step("a code can't create an account from the sign-in side", async () => {
  const p = await freshPage(); await p.goto(base); await p.click("[data-act=signin-mode][data-mode=existing]");
  await p.fill("form[data-form=signin-password] input[name=email]", "nobody@example.com"); await p.click("[data-act=signin-code-instead]");
  await p.waitForSelector("text=There's no account with that email yet");
  if (accounts["nobody@example.com"]) throw new Error("an account was created"); await p.context().close();
});
await step("an account made before passwords is asked to choose one", async () => {
  account("early@example.com", true); // signed up with a code only
  const p = await freshPage(); await p.goto(base); await p.click("[data-act=signin-mode][data-mode=existing]");
  await p.fill("form[data-form=signin-password] input[name=email]", "early@example.com"); await p.fill("form[data-form=signin-password] input[name=password]", "anything");
  await p.click("form[data-form=signin-password] button.btn"); await p.waitForSelector("text=don't match");
  await p.click("[data-act=signin-code-instead]"); await p.waitForSelector("form[data-form=signin-code]");
  await p.fill("input[name=code]", "123456"); await p.click("form[data-form=signin-code] button.btn");
  await p.waitForSelector("form[data-form=account-setup] input[name=name]");
  await p.fill("input[name=name]", "Early Member"); await p.fill("input[name=password]", "first light"); await p.fill("input[name=password2]", "first light");
  await p.click("form[data-form=account-setup] button.btn"); await p.waitForFunction(() => !document.querySelector("form[data-form=account-setup]"));
  if (accounts["early@example.com"].password !== "first light") throw new Error("password not saved"); await p.context().close();
});
await step("the demo runs on a sample church without touching the database", async () => {
  const p = await freshPage(); await p.goto(base + "?debug"); await p.waitForSelector(".signin-choice");
  const calls = supaCalls;
  await p.click(".signin-try a[href='?demo']"); await p.waitForSelector(".sandbox-bar", { timeout: 15000 });
  if (/demo/.test(await p.evaluate(() => location.search))) throw new Error("the address still says ?demo");
  await p.waitForSelector("text=Riverside"); await p.screenshot({ path: join(shots, "live-13-demo.png") });
  await p.evaluate(() => { location.hash = "connect"; }); await p.click("[data-act=prayer-new]");
  await p.fill("#scrim textarea[name=text]", "Demo prayer for the retreat"); await p.click("#scrim form button.btn:not([type=button])");
  await p.waitForSelector("text=Demo prayer for the retreat");
  await p.evaluate(() => { location.hash = "admin"; }); await p.waitForSelector("text=Account details");   // the primary account holder sees everything
  await p.click(".sandbox-bar [data-act=demo-role]"); await p.click("#scrim [data-act=demo-role-set][data-id=member]");
  await p.waitForSelector("text=You're now: Member");
  await p.reload(); await p.waitForSelector(".sandbox-bar");
  await p.evaluate(() => { location.hash = "connect"; }); await p.waitForSelector("text=Demo prayer for the retreat");   // kept across a reload
  if (supaCalls !== calls) throw new Error(`the demo reached Supabase ${supaCalls - calls} time(s)`);
  await p.click(".sandbox-bar [data-act=sandbox-reset]"); await p.click("#scrim [data-act=sandbox-reset-yes]");
  await p.waitForSelector(".sandbox-bar"); await p.evaluate(() => { location.hash = "connect"; }); await p.waitForTimeout(400);
  if (await p.$("text=Demo prayer for the retreat")) throw new Error("Reset didn't clear the demo");
  await p.click(".sandbox-bar [data-act=sandbox-exit]"); await p.waitForSelector(".signin-choice", { timeout: 15000 });
  if (await p.$(".sandbox-bar")) throw new Error("still in the demo after Exit");
  await p.context().close();
});
await step("training ticks off exercises as they're done", async () => {
  const p = await freshPage(); await p.goto(base + "?training"); await p.waitForSelector("text=Training", { timeout: 15000 });
  await p.waitForSelector(".train-row"); const total = await p.$$eval(".train-row", (r) => r.length);
  if (!(await p.textContent(".sandbox-bar")).includes(`0 of ${total} done`)) throw new Error("the checklist didn't start at 0");
  await p.screenshot({ path: join(shots, "live-14-training.png") });
  await p.click(".train-row[href='#connect']"); await p.click("[data-act=prayer-new]");
  await p.fill("#scrim textarea[name=text]", "Practice prayer"); await p.click("#scrim form button.btn:not([type=button])");
  await p.waitForSelector("text=Done: Share a prayer request");
  await p.waitForSelector(`.sandbox-bar >> text=1 of ${total} done`);
  await p.evaluate(() => { location.hash = "training"; }); await p.waitForSelector(".train-row.done >> text=Share a prayer request");
  await p.screenshot({ path: join(shots, "live-15-training-progress.png") });
  await p.context().close();
});
await step("the primary account holder deactivates and reactivates the church through the server", async () => {
  const church = () => (db.churches || []).find((c) => c.name === "Test Fellowship"), id = church().id;
  await page.goto(base + "#admin-deactivate"); await page.waitForSelector("[data-act=deact-start]", { timeout: 15000 });
  await page.click("[data-act=deact-start]"); await page.waitForSelector("#scrim form[data-form=deact-confirm]");
  await page.fill("#scrim input[name=confirmName]", "Test Fellowship"); await page.fill("#scrim textarea[name=reason]", "Merging congregations"); await page.check("#scrim input[name=understand]");
  await page.click("#scrim button.btn.danger");
  await page.waitForFunction(() => /Test Fellowship is deactivated/.test(document.querySelector("#app").textContent), null, { timeout: 15000 });
  const asked = rpcCalls.at(-1);
  if (asked?.action !== "deactivate" || asked.c !== id || asked.note !== "Merging congregations") throw new Error(`the server wasn't asked to deactivate: ${JSON.stringify(asked)}`);
  if (church().data.deactivation?.status !== "deactivated") throw new Error("the database doesn't show the church as deactivated");
  if (lifecycleCalls.at(-1)?.churchId !== id) throw new Error("the email wasn't asked for straight away");
  if (!/emailed you the details/.test(await page.textContent("#toast"))) throw new Error("it didn't say the details were emailed");
  await shot("16-deactivated");
  // The app's own copy of the settings, saved later, can't undo it; and after a reload it's still deactivated.
  await page.waitForTimeout(900);
  if (church().data.deactivation?.status !== "deactivated") throw new Error("a later save from the browser changed the deactivation");
  await page.evaluate(() => { location.hash = "home"; }); await page.reload();
  await page.waitForFunction(() => /Test Fellowship is deactivated/.test(document.querySelector("#app")?.textContent || ""), null, { timeout: 15000 });
  if (!/days left/.test(await appText())) throw new Error("the deactivated screen doesn't show the time left");
  // The reminder link leads to the same place, and reactivating goes through the server too.
  await page.evaluate((h) => { location.hash = h; }, `reactivate-${id}`); await page.waitForSelector("[data-act=deact-reactivate]", { timeout: 15000 });
  await page.click("[data-act=deact-reactivate]"); await page.click("#scrim [data-act=deact-reactivate-yes]");
  await page.waitForFunction(() => location.hash === "#home" && !/is deactivated/.test(document.querySelector("#app").textContent), null, { timeout: 15000 });
  if (rpcCalls.at(-1)?.action !== "reactivate" || church().data.deactivation?.status !== "active") throw new Error("the church wasn't reactivated on the server");
});
await step("someone whose church was deactivated is told, and lands on the list of churches", async () => {
  const id = (db.churches || []).find((c) => c.name === "Test Fellowship").id;
  const kept = () => `${(db.churches || []).filter((c) => c.id === id).length} church, ${(db.records || []).filter((r) => r.church_id === id).length} records, ${(db.memberships || []).filter((r) => r.church_id === id).length} memberships, ${(db.roles || []).filter((r) => r.church_id === id).length} roles`;
  const before = kept();
  hiddenChurches.add(id);   // what the rules do for everyone but the primary account holder
  try {
    await page.evaluate(() => { location.hash = "home"; }); await page.reload();
    await page.waitForFunction(() => /Find your church/.test(document.querySelector("#app")?.textContent || ""), null, { timeout: 15000 });
    await page.waitForFunction(() => /Test Fellowship is no longer available in the app/.test(document.querySelector("#toast")?.textContent || ""), null, { timeout: 8000 });
    if (/Test Fellowship/.test(await page.textContent("#church-list"))) throw new Error("the deactivated church is still in the list");
    await shot("17-church-gone");
    // Losing sight of the church must not make this browser delete anything of it from the database.
    await page.waitForTimeout(1200);
    if (kept() !== before) throw new Error(`the browser changed the hidden church's data: ${before} -> ${kept()}`);
  } finally { hiddenChurches.delete(id); }
  await page.reload(); await page.waitForSelector("#app .view, #app .welcome", { timeout: 15000 }); await page.waitForTimeout(600);
  await page.evaluate(() => { location.hash = "churches"; }); await page.click('[data-act=switch-church]'); await page.waitForSelector("[data-act=open-switcher]", { timeout: 15000 });
});
await step("signs out", async () => {
  await page.evaluate(() => window.__signOutForTest?.() || null);
  await page.evaluate(() => { location.hash = "me"; }); await page.waitForTimeout(400);
  const out = await page.$("[data-act=signout], [data-act=sign-out], button:has-text('Sign out')"); if (!out) throw new Error("no sign-out button on Me");
  await out.click(); const yes = await page.$("#scrim [data-act=signout-yes], #scrim button:has-text('Sign out')"); if (yes) await yes.click();
  await page.waitForSelector(".signin-choice");
});
await step("signs back in with email and password", async () => {
  await page.click("[data-act=signin-mode][data-mode=existing]");
  await page.fill("form[data-form=signin-password] input[name=email]", "tester@example.com"); await page.fill("form[data-form=signin-password] input[name=password]", "wrong one");
  await page.click("form[data-form=signin-password] button.btn"); await page.waitForSelector("text=don't match"); await shot("8-signin-password");
  await page.fill("form[data-form=signin-password] input[name=password]", "grace and peace"); await page.click("form[data-form=signin-password] button.btn");
  await page.waitForFunction(() => /Test Fellowship/.test(document.querySelector("#app").textContent) && !document.querySelector("form[data-form^=signin]"), null, { timeout: 15000 });
});
await step("switches from a support account without a church back to a personal account", async () => {
  const support = account("support@example.com", true);
  support.password = "support test password";
  support.user.user_metadata.password_set = true;
  db.profiles.push({ id: support.user.id, name: "Support" });
  const signIn = async (email, password) => {
    await page.locator("[data-act=signin-mode][data-mode=existing]").click();
    const form = page.locator("form[data-form=signin-password]");
    await form.locator("[name=email]").fill(email);
    await form.locator("[name=password]").fill(password);
    await form.getByRole("button", { name: "Sign in", exact: true }).click();
  };
  await page.evaluate(() => { location.hash = "me"; });
  await page.getByRole("button", { name: /Sign out/ }).click();
  await signIn(support.user.email, support.password);
  await page.getByRole("heading", { name: "Find your church" }).waitFor();
  await page.getByRole("button", { name: "Sign out" }).waitFor();
  await page.getByRole("link", { name: "Help & support" }).click();
  await page.getByText(support.user.email, { exact: true }).waitFor();
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(user.email, accounts[user.email].password);
  await page.locator("[data-act=open-switcher]").waitFor();
});
await step("resets a forgotten password", async () => {
  await page.evaluate(() => { location.hash = "me"; }); await page.waitForTimeout(300); await page.click("[data-act=sign-out]");
  const yes = await page.$("#scrim [data-act=signout-yes], #scrim button:has-text('Sign out')"); if (yes) await yes.click();
  await page.waitForSelector(".signin-choice"); await page.click("[data-act=signin-mode][data-mode=existing]");
  await page.fill("form[data-form=signin-password] input[name=email]", "tester@example.com"); await page.click("[data-act=signin-forgot]");
  await page.waitForSelector("text=Reset your password");
  if ((await page.inputValue("form[data-form=signin-email] input[name=email]")) !== "tester@example.com") throw new Error("the email wasn't carried over");
  await page.click("form[data-form=signin-email] button.btn"); await page.waitForSelector("form[data-form=signin-code]");
  await page.fill("input[name=code]", "123456"); await page.click("form[data-form=signin-code] button.btn");
  await page.waitForSelector("text=Choose a new password"); if (await page.$("form[data-form=account-setup] input[name=name]")) throw new Error("asked for a name again");
  await page.fill("input[name=password]", "grace and peace"); await page.fill("input[name=password2]", "grace and peace"); await page.click("form[data-form=account-setup] button.btn");
  await page.waitForSelector("text=That's already your password");
  await page.fill("input[name=password]", "peace be with you"); await page.fill("input[name=password2]", "peace be with you"); await page.click("form[data-form=account-setup] button.btn");
  await page.waitForFunction(() => /Test Fellowship/.test(document.querySelector("#app").textContent) && !document.querySelector("form[data-form=account-setup]"), null, { timeout: 15000 });
  if (accounts["tester@example.com"].password !== "peace be with you") throw new Error("new password not saved");
});

await step("the www name and the old address forward to the app's one address", async () => {
  // Three made-up addresses serve the built app: its new home, the www name, and the old address under /Apps/.
  const home = "https://ourfaithful.test/", old = "https://old.test/Apps/";
  const settings = `window.OUR_FAITHFUL_CONFIG = ${JSON.stringify({ supabaseUrl, supabasePublishableKey: "sb_publishable_test", home, movedFrom: ["old.test"] })};`;
  let newSiteUp = false;
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await c.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await c.route(/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: readFileSync(bundle) }));
  await c.route((url) => url.host === supaHost, supabase);
  await c.route((url) => ["ourfaithful.test", "www.ourfaithful.test", "old.test"].includes(url.hostname), (route) => {
    const u = new URL(route.request().url()), fresh = u.hostname !== "old.test";
    // Until the new domain is set up, it answers like a parked domain: a page, but not this app.
    if (fresh && !newSiteUp) return route.fulfill({ status: 200, contentType: "text/html", headers: { "access-control-allow-origin": "*" }, body: "<h1>This domain is parked</h1>" });
    const path = (fresh ? u.pathname.slice(1) : u.pathname.replace(/^\/Apps\//, "")) || "index.html";
    if (path === "config.js") return route.fulfill({ status: 200, contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: settings });
    const file = join(root, path);
    if (!file.startsWith(root) || !existsSync(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ status: 200, contentType: types[extname(file)] || "application/octet-stream", body: readFileSync(file) });
  });
  const p = await c.newPage(); p.on("pageerror", (e) => errors.push(`forwarding: ${e.message}`));
  const settle = async () => { await p.waitForSelector("#app form, #app .welcome", { timeout: 15000 }); await p.waitForTimeout(700); return p.url(); };
  // The new domain isn't serving the app yet: the old address keeps working.
  await p.goto(old + "#signin");
  if (!(await settle()).startsWith(old)) throw new Error(`the old address left for ${p.url()} before the new one was ready`);
  // Now it is: the old address forwards, and the rest of the link comes along.
  newSiteUp = true;
  await p.goto(old + "?from=old#pair-ABC123"); await p.waitForURL(home + "?from=old#pair-ABC123", { timeout: 15000 });
  await p.waitForSelector("form[data-form=pair]");
  if ((await p.inputValue("input[name=code]")) !== "ABC123") throw new Error("the pairing code in the link didn't come along");
  // It's remembered, so the next visit goes straight there, even if the new address is slow to answer.
  newSiteUp = false; await p.goto(old + "#signin").catch(() => {}); await p.waitForURL(home + "#signin", { timeout: 15000 }); newSiteUp = true;
  // ?stay keeps someone on the old address.
  await p.goto(old + "?stay#signin");
  if (!(await settle()).startsWith(old)) throw new Error("?stay didn't keep the old address");
  // The www name forwards at once, and the app's own address stays put.
  await p.goto("https://www.ourfaithful.test/#signin"); await p.waitForURL(home + "#signin", { timeout: 15000 });
  if ((await settle()) !== home + "#signin") throw new Error(`the app's own address moved on to ${p.url()}`);
  // A demo link to the old address opens the demo at the new one.
  await p.evaluate(() => localStorage.removeItem("our-faithful-moved")).catch(() => {});
  await p.goto(old + "?demo#welcome"); await p.waitForURL((u) => u.href.startsWith(home), { timeout: 15000 });
  await p.waitForFunction(() => localStorage.getItem("our-faithful-sandbox") === "demo" && !/[?&]demo\b/.test(location.search), null, { timeout: 15000 })
    .catch(() => { throw new Error("a demo link to the old address didn't open the demo at the new one"); });
  await c.close();
});

console.log(`\nSupabase calls: ${[...calls].sort().join(", ")}`);
if (errors.length) { console.log(`\nPage errors:\n${[...new Set(errors)].join("\n")}`); failed++; }
await browser.close(); server.close();
console.log(failed ? `\n${failed} problem(s).` : "\nLive mode works end to end against the simulated Supabase.");
process.exit(failed ? 1 : 0);
