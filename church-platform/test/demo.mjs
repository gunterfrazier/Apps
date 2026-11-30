// The demo church: opens with the newest features already showing something, and each of their pages draws without errors.
// Run: node build.mjs && node test/demo.mjs   (needs Playwright)
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(process.env.PLAYWRIGHT_DIR || "/opt/npm-tools/node_modules", "playwright")); }

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg" };
const server = createServer((req, res) => {
  const p = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/\/$/, "/index.html"));
  if (!p.startsWith(root) || !existsSync(p) || p.endsWith("config.js")) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p));
}).listen(0);
const base = `http://localhost:${server.address().port}/app/`;
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined) });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.setDefaultTimeout(8000);
const errors = [], failed = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|Failed to load resource|ERR_/.test(m.text())) errors.push(m.text()); });
await page.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
const check = async (name, fn) => { try { await fn(); console.log("ok  ", name); } catch (e) { failed.push(name); console.log("FAIL", name, "-", e.message.split("\n")[0]); } };
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
const open = async (hash, sel) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForSelector(sel); };

await page.goto(base + "?demo&debug&start=admin");
await page.waitForFunction(() => window.__app?.S?.state?.gameNights?.length && __app.S.state.gameNights.every((p) => !p.games.some((g) => g.prepPending)));
await page.evaluate(() => { const S = __app.S; S.membership().roleId = "admin"; S.save(); });

await check("the demo is built from the newest sample data", async () => {
  const v = await page.evaluate(() => __app.S.state.seedVersion);
  const want = +readFileSync(join(root, "..", "src", "js", "13-seed-showcase.js"), "utf8").match(/SEED_VERSION = (\d+)/)[1];
  must(v === want, `seed version ${v}, expected ${want}`);
});
await check("What's new lists game night, the booth and the offering count", async () => {
  await open("home", ".whats-new, h2");
  const rows = await page.evaluate(() => __app.whatsNewFor().map((x) => x[0]));
  for (const k of ["guides", "games", "booth", "offering", "computers"]) must(rows.includes(k), `no ${k} row: ${rows}`);
});
await check("game night: the church's own questions and two planned nights", async () => {
  await open("games", ".rows");
  must(await page.locator("text=Fall family game night").count(), "the family night isn't listed");
  must(await page.locator("text=Sermon review: The true vine").count(), "the sermon review isn't listed");
  await open("gameqs", "text=The true vine");
});
await check("the family night's quiz is prepared, with one question flagged", async () => {
  await open("gameplan-riverside-night-family", ".gp-review");
  const quiz = await page.evaluate(() => __app.S.get("gameNights", "riverside-night-family").games[0].items);
  must(quiz.length === 5, `5 prepared questions, got ${quiz.length}`);
  must(quiz.filter((i) => i.flag).length === 1 && quiz.filter((i) => i.ok).length === 4, "four approved and one flagged");
  must(await page.locator("text=4 of 5 approved").count(), "the review says 4 of 5 approved");
});
await check("Booth mode is on, with cues on Sunday's service", async () => {
  await open("present-service-riverside-svc-1", ".booth-op");
  must(await page.locator(".cue-badge.has").count() >= 5, "cue badges on the service's parts");
});
await check("the screen wall shows the booth's screens and the shared computers", async () => {
  await open("wall", ".wall-grid");
  for (const n of ["Sanctuary projector", "Side TVs", "Stage display", "Church office computer"]) must(await page.locator(`.wall-grid :text("${n}")`).count(), `no tile for ${n}`);
});
await check("offering batches at each step", async () => {
  await open("offering", ".rows");
  for (const t of ["Waiting to be verified", "Ready to deposit", "Deposited"]) must(await page.locator(`.tag:text("${t}")`).count(), `nothing ${t}`);
});
await check("a shared builder layout, the pastors' default", async () => {
  await open("admin-layouts", "section.layout-shared .row .t:text('Sunday prep')");
  must(await page.inputValue("select[name=role-pastor]") === "clay-sunday-prep", "pastors default to Sunday prep");
});
await check("workstation PINs for the office staff", async () => {
  const n = await page.evaluate(() => Object.keys(__app.S.state.wsPins?.riverside || {}).length);
  must(n === 3, `3 PINs, got ${n}`);
});
await check("saved graphics, drawn", async () => {
  await open("graphics", "canvas[data-gfx-thumb]");
  await page.waitForFunction(() => [...document.querySelectorAll("canvas[data-gfx-thumb]")].filter((c) => c.width > 10).length >= 2);
});
await check("NFC tag links with taps counted", async () => {
  await open("nfc", ".rows, main");
  for (const t of ["Giving table", "Kids check-in"]) must(await page.locator(`main :text("${t}")`).count(), `no tag link ${t}`);
  must(await page.evaluate(() => (__app.S.state.tagLinks || []).find((t) => t.code === "riverside-give")?.taps) === 214, "the giving tag's taps");
});
await check("an open incident for the security desk", async () => {
  must(await page.evaluate(() => (__app.S.state.securityIncidents || []).some((x) => x.churchId === "riverside" && x.status === "open")), "no open incident");
});
await check("sample screens stay online while the demo is open", async () => {
  await page.evaluate(() => { for (const d of __app.S.state.devices) if (d.settings?.sampleLive) d.lastSeen = new Date(Date.now() - 10 * 60e3).toISOString(); __app.sandboxHeartbeat(); });
  await open("wall", ".wall-grid");
  must((await page.textContent(".wall-tile:has-text('Side TVs')")).includes("Online"), "Side TVs should show online");
});
await check("the demo's visitor has no security role (administrators don't by default)", async () => {
  must(!(await page.evaluate(() => (__app.S.state.securityAccessAssignments || []).some((a) => a.userId === __app.S.me().id))), "the visitor has a security role");
});
await check("kids ministry demo: lesson, kiosk, check-out and the parent portal", async () => {
  const card = () => page.textContent(".kids-tour");
  await open("kidsdemo", ".kt-steps");
  await open("kidsdemo-lesson", ".kids-tour"); must(/lost sheep/i.test(await card()), "no lesson card");
  await open("kidsdemo-kiosk", ".keypad"); must(!!(await page.$(".kids-tour")), "no kiosk card");
  for (const k of "0142") await page.click(`[data-act=kiosk-key][data-k="${k}"]`);
  await page.click("#kiosk-results button"); await page.click("[data-act=kiosk-checkin]"); await page.waitForSelector(".kiosk-done");
  const code = (await page.textContent(".kiosk-done .code")).trim();
  await open("kidsdemo-pickup", "form[data-form=checkout]"); must((await card()).includes(code), `the pickup card doesn't give the code ${code}`);
  await page.fill("form[data-form=checkout] input[name=code]", code); await page.click("form[data-form=checkout] button");
  await page.click("#scrim [data-act=release] >> nth=0"); await page.waitForFunction(() => /picked up/i.test(document.querySelector(".kids-tour")?.textContent || ""));
  await open("kidsdemo-parents", ".child"); must(/Checked in/.test(await page.textContent("#main")) && /The lost sheep/.test(await page.textContent("#main")), "the parent portal has no checked-in child or lesson");
  await page.click("[data-act=kids-tour-close]"); await open("home", "#main"); await open("parents", ".child"); must(!(await page.$(".kids-tour")), "the card came back after Close");
});
await check("a verse picture from Veritas Logos: in the sample sermon, and a link adds one", async () => {
  await open("home", "#main"); await page.waitForFunction(() => __app.S.get("docs", "riverside-doc-vine")?.blocks.some((b) => b.from === "veritas"), null, { timeout: 8000 });
  const html = readFileSync(join(root, "index.html"), "utf8"), code = html.match(/#versepic-([\w-]+)/)?.[1];
  must(code, "the website has no verse picture link");
  await open(`versepic-${code}`, "#vpic-canvas"); must((await page.textContent("#main")).includes("John 15:5"), "the picture's reference isn't shown");
});
await check("a fresh demo asks how you serve, and each answer opens its starting screen with a task", async () => {
  const fresh = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await fresh.goto(base + "?demo&debug"); await fresh.waitForSelector("#scrim [data-act=demo-start]");
  must(!(await fresh.$(".whats-new")), "What's new is still a card on Home");
  await fresh.click('#scrim [data-act=demo-start][data-id="teacher"]'); await fresh.waitForFunction(() => location.hash === "#build-riverside-doc-story");
  must(/The lost sheep/.test(await fresh.textContent(".demo-task")), "no lesson task under the demo bar");
  must(await fresh.evaluate(() => __app.S.role().id === "teacher" && __app.S.church().ownerId !== __app.S.me().id), "not a teacher, or still the primary account holder");
  await fresh.evaluate(() => { location.hash = "home"; }); await fresh.waitForSelector(".home-next");
  const day = await fresh.textContent(".home-next");
  must(/Next lesson: The lost sheep/.test(day) && /roster/.test(day), `the teacher's day has no lesson and roster: ${day}`);
  await fresh.click(".sandbox-bar [data-act=whats-new]"); await fresh.waitForSelector("#scrim .rows .row");
  await fresh.close();
  const kids = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await kids.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await kids.goto(base + "?demo&start=booth"); await kids.waitForFunction(() => location.hash === "#services");
  must(!(await kids.$("#scrim [data-act=demo-start]")), "the guided demo still asked the question");
  await kids.close();
});
await check("sensitive records, the printed roster, an unfinished pickup and the Sunday backup page", async () => {
  await page.evaluate(() => { const S = __app.S; S.membership().roleId = "admin"; S.save(); });
  await open("admin-sensitive", ".sec-head");
  const t = await page.textContent("#main");
  must(/Children/.test(t) && /Private prayer requests/.test(t) && /Giving and finance/.test(t), "an area is missing");
  await open("admin-checkin", "[data-act=roster-print]");
  const hit = await page.evaluate(() => { const x = __app.S.list("checkins").find((c) => !c.out); return x && { code: x.code, key: x.serviceKey }; });
  if (hit) {
    await page.selectOption("[data-change=roster-service]", hit.key).catch(() => {});
    await page.fill("form[data-form=checkout] input[name=code]", hit.code); await page.press("form[data-form=checkout] input[name=code]", "Enter");
    await page.waitForSelector("#scrim [data-act=release]");
    await page.click("#scrim [data-act=close-sheet]").catch(() => page.keyboard.press("Escape"));
    await page.evaluate(() => { location.hash = "home"; }); await open("admin-checkin", "[data-act=pickup-continue]");
    await page.click("[data-act=pickup-continue]"); await page.waitForSelector("#scrim [data-act=release]");
    await page.click("#scrim [data-act=release] >> nth=0");
    await page.waitForFunction(() => !document.querySelector("[data-act=pickup-continue]"));
  }
  await open("admin-sundaybackup", "#sunday-backup");
  must(/Name tags won't print/.test(await page.textContent("#sunday-backup")), "no name tag section");
});
await check("import a CSV of households and past gifts, then merge a duplicate", async () => {
  await page.evaluate(() => { const S = __app.S; S.membership().roleId = "admin"; S.save(); });
  await open("admin-import", "input[data-change=import-file]");
  const csv = "Household,First Name,Last Name,Email,Mobile Phone,Birthdate,Allergies,Groups\nRivera,Ana,Rivera,ana.rivera@example.com,(770) 555-0199,1985-04-02,,\nRivera,Leo,Rivera,,,2018-06-09,Peanuts,\nNguyen,Thao,Nguyen,thao.nguyen@example.com,,,,\n";
  await page.setInputFiles("input[data-change=import-file]", { name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.waitForSelector("[data-act=import-go]");
  const pre = await page.textContent("#main");
  must(/2 households/.test(pre) && /Leo Rivera \(child/.test(pre) && /Looks like Thao Nguyen/.test(pre), `preview: ${pre.slice(0, 400)}`);
  await page.selectOption("[data-change=import-dupe]", "new");
  await page.click("[data-act=import-go]"); await page.waitForSelector("text=Imported.");
  const leo = await page.evaluate(() => Object.values(__app.S.state.users).find((u) => u.name === "Ana Rivera")?.family?.[0]);
  must(leo?.name === "Leo Rivera" && leo.kind === "child" && leo.allergies === "Peanuts", "Leo didn't come in as Ana's child with his allergy");
  await open("admin-duplicates", "[data-act=dupe-merge]");
  await page.click("[data-act=dupe-merge] >> nth=0"); await page.click("#scrim [data-act=dupe-merge-yes]");
  must(await page.evaluate(() => Object.values(__app.S.state.users).filter((u) => u.name === "Thao Nguyen").length === 1), "Thao is still there twice");
  await open("admin-import", "[data-act=import-reset]"); await page.click("[data-act=import-reset]");
  await page.waitForSelector("select[data-change=import-type]"); await page.selectOption("select[data-change=import-type]", "gifts");
  await page.setInputFiles("input[data-change=import-file]", { name: "gifts.csv", mimeType: "text/csv", buffer: Buffer.from("Date,Name,Email,Amount,Fund\n03/14/2025,Ana Rivera,ana.rivera@example.com,$150.00,General\n2025-03-21,Ana Rivera,,abc,General\n") });
  await page.waitForSelector("[data-act=import-go]"); await page.click("[data-act=import-go]"); await page.waitForSelector("text=Imported.");
  must(await page.evaluate(() => __app.S.list("gifts").some((g) => g.imported && g.amount === 150 && g.at.startsWith("2025-03-14"))), "the past gift isn't there");
});
await check("follow-up keeps its hand-offs, a reminder, and who's following up", async () => {
  const id = await page.evaluate(() => __app.S.list("followups")[0].id);
  await open(`guest-${id}`, "form[data-form=follow-remind]");
  const other = await page.evaluate(() => [...document.querySelectorAll("[data-change=follow-assign] option")].map((o) => o.value).find((v) => v && v !== document.querySelector("[data-change=follow-assign]").value));
  if (other) { await page.selectOption("[data-change=follow-assign]", other); await page.waitForFunction(() => /Handed/.test(document.querySelector("#main").textContent)); }
  await page.fill("form[data-form=follow-remind] input[name=date]", await page.evaluate(() => __app.isoDay ? __app.isoDay(new Date()) : new Date().toISOString().slice(0, 10)));
  await page.click("form[data-form=follow-remind] button"); await page.waitForFunction(() => /Reminder set/.test(document.querySelector("#main").textContent));
  await open("followup", "text=Who's following up");
});
await check("volunteer screening and encrypted backups", async () => {
  await open("admin-screening", "form[data-form=screening-teams]");
  await page.check("form[data-form=screening-teams] input[type=checkbox] >> nth=0"); await page.click("form[data-form=screening-teams] button");
  await open("admin-backups", "[data-act=vault-setup]"); await page.click("[data-act=vault-setup]");
  await page.waitForSelector("#vault-words"); const words = await page.textContent("#vault-words");
  must(words.replace(/-/g, "").trim().length === 52, `recovery key: ${words}`);
  await page.check("#vault-kept"); await page.click("[data-act=vault-words-done]");
  await page.waitForSelector("[data-act=vault-download][data-kind=sunday-pack]");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-act=vault-download][data-kind=sunday-pack]")]);
  const text = readFileSync(await dl.path(), "utf8");
  must(/"kind":"sunday-pack"/.test(text) && !/Peanuts|@example\.com/.test(text), "the pack isn't sealed, or shows what's inside");
  await page.setInputFiles("form[data-form=vault-open] input[name=file]", { name: "pack.ofcvault", mimeType: "application/json", buffer: Buffer.from(text) });
  await page.fill("form[data-form=vault-open] input[name=words]", words.trim()); await page.click("form[data-form=vault-open] button");
  await page.waitForSelector("text=Families with kids");
});
await check("the kids demo ends with reunification in Security Command", async () => {
  await open("kidsdemo-reunify", ".kids-tour"); must(/Reunification/.test(await page.textContent(".kids-tour")), "no reunification card");
  must(/Awaiting Reunification/i.test(await page.textContent("#main")), "the reunification screen didn't open");
});
await check("bank and books: a journal for the books, and a bank statement matched", async () => {
  await page.evaluate(() => { const S = __app.S; S.membership().roleId = "admin"; S.save(); });
  await open("treasurer-bank", "form[data-form=bank-export]");
  await page.fill("form[data-form=bank-export] input[name=from]", "2000-01-01"); await page.fill("form[data-form=bank-export] input[name=to]", "2099-12-31");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("form[data-form=bank-export] button")]);
  const csv = readFileSync(await dl.path(), "utf8"), lines = csv.trim().split("\n").slice(1).map((l) => [...l.matchAll(/("([^"]|"")*"|[^,]*)(,|$)/g)].map((m) => m[1].replace(/^"|"$/g, "")).slice(0, 8));
  const sum = (i) => lines.reduce((n, l) => n + (+l[i] || 0), 0);
  must(lines.length > 2 && Math.abs(sum(3) - sum(4)) < 0.01, `the journal doesn't balance: ${sum(3)} vs ${sum(4)}`);
  const b = await page.evaluate(() => { const x = __app.S.list("batches").find((y) => y.status === "closed"); return x && { date: x.date }; });
  const stmt = `Date,Description,Amount\n${b?.date || "2026-01-01"},DEPOSIT,1.23\n${b?.date || "2026-01-01"},INTEREST,0.50\n`;
  await page.setInputFiles("input[data-change=bank-file]", { name: "bank.csv", mimeType: "text/csv", buffer: Buffer.from(stmt) });
  await page.waitForSelector("[data-act=bank-report]");
  must(/On the statement, not expected/.test(await page.textContent("#main")), "unmatched credits aren't listed");
});
await check("the Sunday worship demo walks the booth, and the booth is a workspace on a computer", async () => {
  const b = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  b.on("pageerror", (e) => errors.push(e.message));
  await b.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await b.goto(base + "?demo&start=booth#boothdemo"); await b.waitForSelector(".kt-steps");
  must(!(await b.$("#scrim [data-act=demo-start]")), "the role picker covered the walk-through");
  for (const [step, sel] of [["plan", "#main"], ["setlist", "#main"], ["booth", ".booth-desk"], ["stage", ".present"], ["screens", ".wall-grid"]]) {
    await b.evaluate((h) => { location.hash = h; }, `boothdemo-${step}`); await b.waitForSelector(sel); await b.waitForSelector(".booth-tour");
  }
  await b.evaluate(() => { location.hash = "boothdemo-booth"; }); await b.waitForSelector(".booth-desk .bd-order li");
  must(/Online/.test(await b.textContent(".bd-status")) && /Screens/.test(await b.textContent(".bd-right")), "the status bar or screens pane is missing");
  await b.click(".bd-order li:nth-child(3) button"); await b.waitForFunction(() => /cued/.test(document.querySelector(".booth-pane.preview header")?.textContent || ""));
  await b.evaluate(() => { location.hash = "home"; }); await b.waitForSelector(".home-next");
  must(/Next service/.test(await b.textContent(".home-next")) && /Screens|offline/.test(await b.textContent(".home-next")), "the booth's day has no service or screens");
  await b.setViewportSize({ width: 900, height: 900 }); await b.evaluate(() => { location.hash = "boothdemo-booth"; }); await b.waitForSelector(".booth-op");
  must(!(await b.$(".booth-desk")), "a narrow window still gets the workspace");
  await b.close();
});
await check("a screen window that reloads mid-service comes back on the booth's slide, not the logo", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const booth = await ctx.newPage(), scr = await ctx.newPage();
  for (const p of [booth, scr]) { p.on("pageerror", (e) => errors.push(e.message)); await p.route(/^https?:\/\/(?!localhost)/, (r) => r.abort()); }
  await booth.goto(base + "?demo&start=booth&debug#boothdemo-booth"); await booth.waitForSelector(".booth-desk");
  await scr.goto(base + "?demo&debug#display-follow"); await scr.waitForTimeout(600);
  await booth.click("[data-act=booth-take]"); await booth.click("[data-act=booth-take]");
  const want = await booth.evaluate(() => __app.pres?.index ?? null);
  await scr.waitForFunction(() => !!document.querySelector(".display .stage"));
  const before = await scr.evaluate(() => document.querySelector(".display .stage").textContent.trim());
  await scr.reload(); await scr.waitForSelector(".display .stage");
  const after = await scr.evaluate(() => document.querySelector(".display .stage").textContent.trim());
  must(before && after === before, `after a reload the screen showed "${after.slice(0, 60)}" instead of "${before.slice(0, 60)}" (booth at ${want})`);
  await ctx.close();
});
await check("offline, the booth runs this week's service from the Sunday Pack it kept", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }), b = await ctx.newPage();
  b.on("pageerror", (e) => errors.push(e.message)); await b.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await b.goto(base + "?demo&debug&start=admin"); await b.waitForFunction(() => window.__app?.S?.church());
  await b.evaluate(() => { location.hash = "admin-backups"; }); await b.waitForSelector("[data-act=vault-setup]"); await b.click("[data-act=vault-setup]");
  await b.waitForSelector("#vault-kept"); await b.check("#vault-kept"); await b.click("[data-act=vault-words-done]");
  await b.evaluate(() => { location.hash = "booth"; });
  const plan = await b.evaluate(async () => { for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 250)); const ok = await new Promise((res) => { const r = indexedDB.open("ofc-vault"); r.onsuccess = () => { const g = r.result.transaction("kv").objectStore("kv").get("pack:riverside"); g.onsuccess = () => res(!!g.result); g.onerror = () => res(false); }; r.onerror = () => res(false); }); if (ok) break; }
    const S = __app.S, t = __app.isoDay(new Date()), p = S.list("services").filter((x) => x.date >= t).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
    S.state.services = S.state.services.filter((x) => x.id !== p.id); S.save(); return p.id; });
  await ctx.setOffline(true);
  await b.evaluate(() => { location.hash = "booth"; }); await b.waitForSelector("[data-act=booth-pack-run]");
  await b.click("[data-act=booth-pack-run]");
  await b.waitForFunction((id) => __app.S.list("services").some((x) => x.id === id && x._fromPack), plan);
  await b.evaluate((id) => { location.hash = `present-service-${id}`; }, plan); await b.waitForSelector(".present .stage");
  must(/Running from the Sunday Pack/.test(await b.textContent("body")), "the booth doesn't say it's running from the pack");
  await ctx.close();
});
await check("through the local hub, a screen on another device follows the booth", async () => {
  const { spawn } = await import("node:child_process"), { mkdtempSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join: pjoin } = await import("node:path");
  const port = 19000 + Math.floor(Math.random() * 900), hub = spawn(process.execPath, [new URL("../hub/hub.mjs", import.meta.url).pathname, "--port", String(port), "--data", mkdtempSync(pjoin(tmpdir(), "ofc-hub-")), "--quiet"], { stdio: "ignore" });
  try {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    for (let i = 0; i < 50; i++) { try { await fetch(`https://localhost:${port}/hub/info`); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
    const open = async (url) => { const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true }), p = await ctx.newPage();
      p.on("pageerror", (e) => errors.push(e.message)); await p.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
      await p.addInitScript((a) => localStorage.setItem("ofc-hub-addr", a), `localhost:${port}`); await p.goto(url); return [ctx, p]; };
    const [c1, booth] = await open(base + "?demo&debug&start=admin");
    await booth.evaluate(() => { location.hash = "hub"; }); await booth.waitForSelector("[data-act=hub-pair-here]");
    must(/\d{3} \d{3}/.test(await booth.textContent(".hub-digits")), "no pairing code on the hub computer");
    await booth.click("[data-act=hub-pair-here]"); await booth.waitForSelector("text=This computer is paired");
    const [c2, scr] = await open(base + "?demo&debug#hub-join");
    await scr.waitForSelector("form[data-form=hub-join]");
    const code = (await (await fetch(`https://localhost:${port}/hub/status`)).json()).code;
    await scr.fill("form[data-form=hub-join] input[name=code]", code); await scr.click("form[data-form=hub-join] button");
    await scr.waitForSelector("text=This device is paired");
    await scr.evaluate(() => { location.hash = "display-follow"; }); await scr.waitForTimeout(500);
    const plan = await booth.evaluate(() => { const t = __app.isoDay(new Date()); return __app.S.list("services").filter((x) => x.date >= t && x.segments?.length).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0].id; });
    await booth.evaluate((id) => { location.hash = `present-service-${id}`; }, plan); await booth.waitForSelector(".present .stage");
    await booth.keyboard.press("ArrowRight"); await booth.keyboard.press("ArrowRight");
    const want = await booth.evaluate(() => document.querySelector("#stage")?.textContent.trim());
    await scr.waitForFunction((w) => document.querySelector(".display .stage")?.textContent.trim() === w, want, { timeout: 8000 });
    await c1.close(); await c2.close();
  } finally { hub.kill(); }
});
await check("no script errors", async () => must(!errors.length, errors.join(" | ")));

await browser.close(); server.close();
if (failed.length) { console.log(`FAILED (${failed.length})`); process.exit(1); }
console.log("The demo church shows every newest feature.");
