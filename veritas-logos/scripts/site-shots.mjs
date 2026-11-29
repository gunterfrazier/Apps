// Takes the website's pictures of the newer reader features from the built app, and saves them in site/img as WebP.
// Run: npm run build && node scripts/site-shots.mjs   (needs Playwright and Python with Pillow)
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, rmSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(process.env.PLAYWRIGHT_DIR || "/opt/npm-tools/node_modules", "playwright")); }
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "dist"), out = join(here, "..", "site", "img"), tmp = join(here, "..", ".shots-site");
mkdirSync(tmp, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".gz": "application/gzip", ".wasm": "application/wasm" };
const server = createServer((req, res) => {
  let p = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, "index.html");
  if (!p.startsWith(root) || !existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p));
}).listen(0);
const base = `http://localhost:${server.address().port}/app/`;
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined) });
const saved = [];
const shot = async (p, name, opts = {}) => { const f = join(tmp, name + ".png"); await p.waitForTimeout(700); await p.screenshot({ path: f, ...opts }); saved.push([f, name]); };
const context = async (w, h) => { const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 }); await c.route(/^https?:\/\/(?!localhost|fonts\.g)/, (r) => r.abort()); return c; };

// On a phone: a passage picked from Colossians 3 and highlighted, with the verse menu open.
const phoneCtx = await context(390, 844), phone = await phoneCtx.newPage();
await phone.goto(base + "#read-colossians-3"); await phone.waitForSelector(".scripture .verse", { timeout: 30000 });
await phone.click("#v1"); await phone.click("#v4"); await phone.click(".verse-colors .swatch.hl-green");
await phone.evaluate(() => scrollTo(0, document.getElementById("v1").getBoundingClientRect().top + scrollY - 150));
await shot(phone, "vl-menu-phone");
// The pictures: the designs, then one of them.
await phone.click(".verse-quick-actions >> text=Picture"); await phone.waitForSelector(".art-gallery canvas"); await phone.waitForTimeout(1200);
await shot(phone, "vl-pictures-phone");
await phone.click(".art-pick >> nth=0"); await phone.waitForSelector(".art-big canvas"); await shot(phone, "vl-picture-phone");

// On a computer: the reader with the study panel beside it.
const deskCtx = await context(1400, 875), desk = await deskCtx.newPage();
await desk.goto(base + "#read-john-1-1"); await desk.waitForSelector(".study-dock", { timeout: 30000 }); await desk.waitForTimeout(2500);
await shot(desk, "vl-desk");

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
