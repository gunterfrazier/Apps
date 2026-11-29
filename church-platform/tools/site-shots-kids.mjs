// Takes the website's kids ministry pictures from the demo church's kids demo (98x-kids-demo.js), as WebP in site/img.
// Run: node build.mjs && node tools/site-shots-kids.mjs   (needs Playwright and Python with Pillow)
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
const root = join(here, "..", "dist"), out = join(here, "..", "site", "img"), tmp = join(here, "..", ".shots", "site-kids");
mkdirSync(tmp, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };
const server = createServer((req, res) => {
  const p = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/\/$/, "/index.html"));
  if (!p.startsWith(root) || !existsSync(p) || p.endsWith("config.js")) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p));
}).listen(0);
const base = `http://localhost:${server.address().port}/app/`;
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined) });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 875 }, deviceScaleFactor: 2 });
await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
// The pictures show the app itself: no demo note card, toasts or radio bar.
await ctx.addInitScript(() => { addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = "#security-radio-dock,.toast,.toasts,.kids-tour{display:none!important}"; document.head.append(s); }); });
const saved = [];
const shot = async (p, name, opts = {}) => { const f = join(tmp, name + ".png"); await p.waitForTimeout(700); await p.screenshot({ path: f, ...opts }); saved.push([f, name]); };
const go = async (p, hash, sel) => { await p.evaluate((h) => { location.hash = h; }, hash); await p.waitForSelector(sel); await p.waitForTimeout(500); };

const page = await ctx.newPage();
await page.goto(base + "?demo&debug#home"); await page.waitForFunction(() => window.__app?.S?.state?.churches);
await page.evaluate(() => { const S = __app.S; S.state.whatsNewClosed = 999; S.save(); S.flush?.(); });

// The lesson on a computer, and what goes home on a parent's phone.
await go(page, "kidsdemo-lesson", "#main"); await page.waitForTimeout(2500); await shot(page, "app-kids-lesson");
const phone = await ctx.newPage(); await phone.setViewportSize({ width: 390, height: 844 });
await phone.goto(base + "?debug#familypage-riverside-doc-story"); await phone.waitForSelector("#main"); await phone.waitForTimeout(1500); await shot(phone, "app-kids-family-phone");

// The kiosk on a tablet: the Bell family found, both kids chosen. Then the tags.
const tablet = await ctx.newPage(); await tablet.setViewportSize({ width: 1180, height: 820 });
await tablet.goto(base + "?debug#kidsdemo-kiosk"); await tablet.waitForSelector(".keypad");
for (const k of "0142") await tablet.click(`[data-act=kiosk-key][data-k="${k}"]`);
await tablet.click("#kiosk-results button"); await tablet.waitForSelector(".kid-tiles"); await shot(tablet, "app-kids-kiosk", { clip: { x: 0, y: 0, width: 1180, height: 620 } });
await tablet.click("[data-act=kiosk-checkin]"); await tablet.waitForSelector(".kiosk-done"); await shot(tablet, "app-kids-tags");
const code = (await tablet.textContent(".kiosk-done .code")).trim();

// Pickup, at the classroom door on a volunteer's phone: the code typed, and who may pick them up.
await phone.goto(base + "?debug&reload#kidsdemo-pickup"); await phone.waitForSelector("form[data-form=checkout]");
await phone.fill("form[data-form=checkout] input[name=code]", code); await phone.click("form[data-form=checkout] button");
await phone.waitForSelector("#scrim [data-act=release]"); await shot(phone, "app-kids-pickup-phone");
await phone.click("#scrim [data-act=release]");

// The parent portal on a phone.
await go(phone, "kidsdemo-parents", ".child"); await shot(phone, "app-kids-parent-phone");

await browser.close(); server.close();
for (const [f, name] of saved) {
  const width = /-phone$/.test(name) ? 600 : 1400;
  execFileSync("python3", ["-c", `
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB"); w = int(sys.argv[3])
im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
im.save(sys.argv[2], "WEBP", quality=82, method=6)
print(sys.argv[2], im.size)`, f, join(out, name + ".webp"), String(width)], { stdio: "inherit" });
}
rmSync(tmp, { recursive: true, force: true });
