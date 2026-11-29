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

// Game night: the room on the TV, and a phone playing.
const host = await tab(1600, 900);
await open(host, "games", "form[data-form=games-open]");
for (const k of ["scramble", "order", "who", "fake", "board"]) { const box = await host.$(`input[name=g_${k}]`); if (box && await box.isChecked()) await box.uncheck(); }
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
await host.evaluate(() => { __app.game().GH.games.forEach((g) => { g.rounds = 1; }); });
const space = async () => { await host.keyboard.press("Space"); await host.waitForTimeout(150); };
await space(); await host.waitForSelector(".gm-at-intro"); await space();
await phones[0].waitForSelector(".pl-opts .gm-opt");
await shot(phones[0], "app-game-phone");
const right = await host.evaluate(() => __app.game().GH.item.answer);
for (const [i, p] of phones.entries()) await p.click(`.pl-opts .gm-opt[data-i="${i === 3 ? (right + 1) % 4 : right}"]`);
await host.waitForSelector(".gm-at-reveal .gm-opt.right");
await shot(host, "app-game-tv");

await browser.close(); server.close();

// Save as WebP: computer screens at 1400 wide, the phone at 600 wide (the size of the other phone pictures).
for (const [f, name] of saved) {
  const width = name === "app-game-phone" ? 600 : 1400;
  execFileSync("python3", ["-c", `
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB"); w = int(sys.argv[3])
im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
im.save(sys.argv[2], "WEBP", quality=82, method=6)
print(sys.argv[2], im.size)`, f, join(out, name + ".webp"), String(width)], { stdio: "inherit" });
}
rmSync(tmp, { recursive: true, force: true });
