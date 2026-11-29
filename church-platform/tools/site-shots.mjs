// Takes the website's pictures of the newer features from the demo church, and saves them in site/img as WebP.
// Run: node build.mjs && node tools/site-shots.mjs   (needs Playwright and Python with Pillow)
// Each picture is the demo as anyone trying it would see it, signed in as the admin, with the security radio bar hidden.
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(process.env.PLAYWRIGHT_DIR || "/opt/npm-tools/node_modules", "playwright")); }

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "dist"), out = join(here, "..", "site", "img"), tmp = join(here, "..", ".shots", "site");
mkdirSync(tmp, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const p = join(root, path.replace(/\/$/, "/index.html"));
  if (!p.startsWith(root) || !existsSync(p) || p.endsWith("config.js")) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p));
}).listen(0);
const base = `http://localhost:${server.address().port}/app/`;
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined) });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 875 }, deviceScaleFactor: 2 });   // shot at twice the size, then scaled down: sharper text
await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
await ctx.addInitScript(() => {
  addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = "#security-radio-dock,.toast,.toasts{display:none!important}"; document.head.append(s); });
});
const tab = async (w, h) => { const p = await ctx.newPage(); await p.setViewportSize({ width: w, height: h }); return p; };

// The demo, as the admin, once.
const page = await ctx.newPage();
await page.goto(base + "?demo&debug"); await page.waitForFunction(() => window.__app?.S?.state?.gameNights?.length);
await page.evaluate(() => { const S = __app.S; S.membership().roleId = "admin"; S.state.whatsNewClosed = 999; S.save(); S.flush?.(); });
const saved = [];
const shot = async (p, name, opts = {}) => { const f = join(tmp, name + ".png"); await p.waitForTimeout(600); await p.screenshot({ path: f, ...opts }); saved.push([f, name]); };
const open = async (p, hash, sel) => { await p.goto(base + "?debug#" + hash); await p.waitForSelector(sel); };

// The desktop: the dashboard with the sidebar.
await open(page, "dashboard", ".dash, .kpi, main"); await shot(page, "app-desktop");

// The booth: the call to worship live, the first song cued.
await open(page, "present-service-riverside-svc-1", ".booth-op");
await page.dblclick('[data-act=booth-cue][data-i="2"]'); await page.click('[data-act=booth-cue][data-i="3"]');
await shot(page, "app-booth");

// Game night: each game on the TV, and a phone playing it. One room per game, four players.
const GAMES = ["quiz", "scramble", "order", "who", "fake", "board"];
for (const kind of GAMES) {
  const host = await tab(1600, 900);
  await open(host, "games", "form[data-form=games-open]");
  for (const k of GAMES) { const box = await host.$(`input[name=g_${k}]`); if (!box) continue; if (k === kind) await box.check(); else if (await box.isChecked()) await box.uncheck(); }
  await host.check("form[data-form=games-open] input[name=teams][value='2']");
  await host.click("form[data-form=games-open] button.btn"); await host.waitForSelector(".gm-lobby .gm-code");
  const code = (await host.textContent(".gm-code")).trim();
  const phones = [];
  for (const name of ["Grace", "Eli", "Ruth", "Sam"]) {
    const p = await ctx.newPage(); await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(base + "#play-" + code); await p.waitForSelector("form[data-form=play-join]");
    await p.fill("form[data-form=play-join] input[name=name]", name); await p.click(".pl-go");
    await p.waitForSelector(`.pl-center h1:has-text("You're in, ${name}!")`); phones.push(p);
  }
  // One round each, but the board gets four categories so it looks like a board.
  await host.evaluate((k) => { __app.game().GH.games.forEach((g) => { g.rounds = k === "board" ? 4 : 1; }); }, kind);
  const space = async () => { await host.keyboard.press("Space"); await host.waitForTimeout(250); };
  await space(); await host.waitForSelector(".gm-at-intro"); await space();
  let phone = phones[0];
  if (kind === "quiz") {
    await phone.waitForSelector(".pl-opts .gm-opt"); await shot(phone, "app-game-quiz-phone");
    const right = await host.evaluate(() => __app.game().GH.item.answer);
    for (const [i, p] of phones.entries()) await p.click(`.pl-opts .gm-opt[data-i="${i === 3 ? (right + 1) % 4 : right}"]`);
    await host.waitForSelector(".gm-at-reveal .gm-opt.right");
  } else if (kind === "scramble") {
    await phone.waitForSelector(".pl-tiles"); await phones[1].fill("[data-pl-guess]", "SARAH"); await phones[1].press("[data-pl-guess]", "Enter");
    await phone.fill("[data-pl-guess]", "S"); await shot(phone, "app-game-scramble-phone");
  } else if (kind === "order") {
    await phone.waitForSelector(".pl-ev"); await phone.click(".pl-ev >> nth=2"); await phone.waitForTimeout(200); await phone.click(".pl-ev >> nth=0");
    await shot(phone, "app-game-order-phone");
  } else if (kind === "who") {
    await phone.waitForSelector(".pl-clues li"); await host.waitForFunction(() => document.querySelectorAll(".gm-at-ask li, .gm-clues li").length >= 3, null, { timeout: 30000 }).catch(() => {});
    await phone.waitForTimeout(400); await shot(phone, "app-game-who-phone");
  } else if (kind === "fake") {
    const fakes = ["Twelve", "Forty", "Seventy", "Seven hundred"];
    await phone.waitForSelector("form[data-form=play-fake]");
    for (const [i, p] of phones.entries()) { await p.fill("[data-pl-guess]", fakes[i]); await p.press("[data-pl-guess]", "Enter"); }
    await phone.waitForSelector(".pl-ev", { timeout: 20000 }); await shot(phone, "app-game-fake-phone");
  } else if (kind === "board") {
    // The picker's phone shows the board; once a clue is picked, everyone else gets the buzzer.
    await host.waitForSelector(".bb-grid");
    let picker = null;
    for (let t = 0; t < 40 && !picker; t++) { for (const p of phones) if (await p.$(".pl-grid .bb-tile")) { picker = p; break; } if (!picker) await host.waitForTimeout(250); }
    await shot(host, "app-game-board-tv");
    await picker.click(".pl-grid .bb-tile >> nth=1");
    phone = phones.find((p) => p !== picker);
    await phone.waitForSelector(".bb-buzz"); await shot(phone, "app-game-board-phone");
  }
  if (kind !== "board") await shot(host, `app-game-${kind}-tv`);
  for (const p of phones) await p.close();
  await host.close();
}

// The band: the set list on a tablet following the booth, and the stage display on a song.
{
  const booth = await tab(1400, 875);
  await open(booth, "present-service-riverside-svc-1", ".booth-op");
  const sl = await tab(834, 1112);
  await open(sl, "setlist-riverside-svc-1", ".sec, main");
  const stage = await tab(1600, 900);
  await open(stage, "stage-service-riverside-svc-1", "#app");
  // Blessed Assurance, verse 1, live in the room.
  await booth.dblclick('[data-act=booth-cue][data-i="3"]'); await booth.waitForTimeout(500);
  await booth.dblclick('[data-act=booth-cue][data-i="4"]'); await booth.waitForTimeout(900);
  await shot(sl, "app-setlist");
  await shot(stage, "app-stage");
  await booth.close(); await sl.close(); await stage.close();
}
// The office: the treasurer's desk. Safety: the camera wall. Communications: a graphic being made.
await open(page, "treasurer", ".td, main"); await shot(page, "app-treasurer");
await page.evaluate(() => { const S = __app.S; if (!S.list("securityAccessAssignments").some((a) => a.userId === S.me().id)) S.add("securityAccessAssignments", { userId: S.me().id, role: "head" }); S.save(); });
await open(page, "security-cameras", ".cam-grid img"); await page.waitForTimeout(1500); // Just the cameras, without the sidebar, so they read on a phone too.
await shot(page, "app-cameras", { clip: await page.evaluate(() => { const r = document.querySelector(".cam-wall-sec").getBoundingClientRect(); return { x: r.x - 16, y: r.y + scrollY - 8, width: r.width + 32, height: Math.min(r.height, 720) }; }), fullPage: true });
const gfx = await page.evaluate(() => __app.S.list("graphics")[0]?.id);
if (gfx) {
  await open(page, "graphic-" + gfx, "#gfx-canvas"); await page.waitForTimeout(1200);
  await shot(page, "app-graphics", { clip: await page.evaluate(() => { const r = document.querySelector(".gfx-editor").getBoundingClientRect(); return { x: r.x - 16, y: r.y + scrollY - 12, width: r.width + 32, height: Math.min(r.height + 24, 680) }; }), fullPage: true });
}

await browser.close(); server.close();

// Save as WebP: computer screens at 1400 wide, the phone at 600 wide (the size of the other phone pictures).
for (const [f, name] of saved) {
  const width = /-phone$/.test(name) ? 600 : name === "app-setlist" ? 834 : 1400;
  execFileSync("python3", ["-c", `
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB"); w = int(sys.argv[3])
im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
im.save(sys.argv[2], "WEBP", quality=82, method=6)
print(sys.argv[2], im.size)`, f, join(out, name + ".webp"), String(width)], { stdio: "inherit" });
}
rmSync(tmp, { recursive: true, force: true });
