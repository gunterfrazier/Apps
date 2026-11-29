// Screenshots of the demo church for the website (site/img). Run: node build.mjs && node test/site-shots.mjs
// Serves dist/ like Cloudflare Pages, opens the demo at desktop and phone sizes, and saves PNGs in .shots/site/.
// Convert them for the site with: python3 test/site-shots-webp.py
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(process.env.PLAYWRIGHT_DIR || "/opt/npm-tools/node_modules", "playwright")); }
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..", "dist"), out = join(here, "..", ".shots", "site");
mkdirSync(out, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json", ".css": "text/css", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".webp": "image/webp", ".mp3": "audio/mpeg" };
const server = createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path.endsWith("/")) path += "index.html";
  let file = join(root, path);
  if (!existsSync(file) || statSync(file).isDirectory()) file = path.startsWith("/app/") ? join(root, "app", "index.html") : join(root, "index.html");
  res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" }); res.end(readFileSync(file));
}).listen(0);
const base = `http://localhost:${server.address().port}/app/`;
const browser = await playwright.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});

/** A demo session at this size, signed in as the demo's primary account holder. */
async function demo(width, height, scale = 2) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: "light" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("page error:", e.message));
  await page.goto(base + "?demo&debug#home"); await page.waitForSelector("main"); await page.waitForTimeout(1200);
  // Quiet the parts that pop up on their own, so the shots show the page.
  await page.addStyleTag({ content: "#toast, #security-radio-dock, .sandbox-bar { display: none !important; }" });
  return page;
}
const go = async (page, hash, wait, settle = 900) => { await page.evaluate((h) => { location.hash = h; }, hash); if (wait) await page.waitForSelector(wait); await page.waitForTimeout(settle); };
const shot = (page, name) => page.screenshot({ path: join(out, `${name}.png`) });

const desk = await demo(1440, 900);
await go(desk, "present-service-riverside-svc-1", ".booth-mode, #stage", 1500);
// Take (Enter) up to the first song, so Program shows lyrics and Preview the next line.
for (let i = 0; i < 4; i++) { await desk.keyboard.press("Enter"); await desk.waitForTimeout(350); }
await desk.waitForTimeout(600);
await shot(desk, "booth");
// A service running in another tab, so the wall's presentation tiles show slides, not the logo.
const run = await desk.context().newPage();
await run.goto(base + "?demo&debug#present-service-riverside-svc-1"); await run.waitForSelector("#stage"); await run.waitForTimeout(1200);
for (let i = 0; i < 4; i++) { await run.keyboard.press("Enter"); await run.waitForTimeout(300); }
await go(desk, "wall", ".wall-screen", 2500); await shot(desk, "wall");
await run.close();
// Administrators get no security role by default; give the demo's visitor head of security, as a church would.
await desk.evaluate(() => { const S = __app.S, c = S.state.current, me = S.me().id; (S.state.securityAccessAssignments ||= []).push({ id: `${c}:${me}`, churchId: c, userId: me, role: "head", levelOverride: null }); S.save(); });
await go(desk, "security", ".sec-desk-level, .sec-desk", 1200); await shot(desk, "security");
await go(desk, "build-riverside-doc-vine", "main", 2200); await shot(desk, "builder");
await go(desk, "offering", "main", 900); await shot(desk, "offering");
await go(desk, "graphics", "canvas[data-gfx-thumb]", 2200); await shot(desk, "graphics-list");

const phone = await demo(390, 844, 3);
await go(phone, "graphic-riverside-gfx-sunday", "#gfx-canvas", 2500); await shot(phone, "graphics");
await go(phone, "nfc", "main", 900); await shot(phone, "nfc");

await browser.close(); server.close();
console.log(`Saved in ${out}`);
