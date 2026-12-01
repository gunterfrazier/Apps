// Install and release readiness: what can be checked in a browser before someone installs on a real phone or TV.
// Run: node build.mjs && node test/install.mjs   (needs Playwright, like the other browser tests)
//  - The manifest: name, standalone display, colors, a start_url inside its scope, and every icon it lists, at the size it says.
//  - The icons are the approved dove: each PNG matches design/dove-icon.svg (or the maskable or favicon artwork) drawn at
//    the same size, and the maskable icon keeps the dove inside the safe circle.
//  - The page links the manifest, the Apple touch icon (180 x 180) and the favicon.
//  - The launch route: start_url opens Home for a member; the website sends an installed app (standalone) to the app.
//  - The service worker registers, controls the page and keeps the app shell for offline.
//  - Light, Dark and Wheat Parchment each survive a reload and a new window.
//  - Nothing asks for notification permission until someone chooses to turn notifications on.
// What still needs real hardware is listed in ROLLOUT.md.
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(process.env.PLAYWRIGHT_DIR || "/opt/npm-tools/node_modules", "playwright")); }
const here = dirname(fileURLToPath(import.meta.url)), dist = join(here, "..", "dist"), design = join(here, "..", "design");
if (!existsSync(join(dist, "app", "index.html"))) { console.error("Run node build.mjs first."); process.exit(1); }
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = createServer((req, res) => {
  const p = join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/\/$/, "/index.html"));
  if (!p.startsWith(dist) || !existsSync(p) || p.endsWith("config.js")) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p));
}).listen(0);
const origin = `http://localhost:${server.address().port}`, app = `${origin}/app/`;
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || undefined });
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`ok ${name}`); } catch (e) { failed++; console.log(`FAILED ${name}: ${e.message.split("\n")[0]}`); } };
const must = (c, m) => { if (!c) throw new Error(m); };
const png = (file) => { const b = readFileSync(file); must(b.slice(1, 4).toString() === "PNG", `${file} is not a PNG`); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const manifest = JSON.parse(readFileSync(join(dist, "app", "manifest.webmanifest"), "utf8"));

await check("the manifest names the app, opens standalone and starts inside its scope", async () => {
  must(manifest.name && manifest.short_name && manifest.short_name.length <= 12, "name and a short_name of 12 characters or fewer");
  must(manifest.display === "standalone", `display is ${manifest.display}`);
  must(/^#[0-9a-f]{6}$/i.test(manifest.theme_color) && /^#[0-9a-f]{6}$/i.test(manifest.background_color), "theme and background colors");
  const start = new URL(manifest.start_url, app), scope = new URL(manifest.scope, app);
  must(start.href.startsWith(scope.href), `start_url ${start.href} is outside scope ${scope.href}`);
});
await check("every manifest icon exists at the size it says, with a 512 maskable", async () => {
  for (const i of manifest.icons) {
    const f = join(dist, "app", i.src); must(existsSync(f), `${i.src} is missing`);
    if (i.type === "image/png") { const [w, h] = png(f); must(`${w}x${h}` === i.sizes, `${i.src} is ${w}x${h}, the manifest says ${i.sizes}`); }
  }
  must(manifest.icons.some((i) => i.purpose === "maskable" && i.sizes === "512x512"), "a 512 x 512 maskable icon");
  must(["192x192", "512x512"].every((s) => manifest.icons.some((i) => i.sizes === s && i.purpose !== "maskable")), "192 and 512 icons");
});
await check("the page links the manifest, the Apple touch icon and the favicon", async () => {
  const page = readFileSync(join(dist, "app", "index.html"), "utf8");
  must(/<link rel="manifest" href="manifest\.webmanifest">/.test(page), "manifest link");
  const touch = page.match(/<link rel="apple-touch-icon" href="([^"]+)"/)?.[1]; must(touch, "apple-touch-icon link");
  const [w, h] = png(join(dist, "app", touch)); must(w === 180 && h === 180, `apple-touch-icon is ${w}x${h}`);
  must(/<link rel="icon"[^>]+favicon/.test(page), "favicon link");
});

// The icons against the approved dove artwork, drawn at the same size in the browser.
await check("the icons are the approved dove", async () => {
  const page = await browser.newPage();
  const pairs = [["icon-512.png", "dove-icon.svg", 512], ["icon-192.png", "dove-icon.svg", 192], ["apple-touch-icon.png", "dove-icon.svg", 180], ["icon-maskable-512.png", "dove-icon-maskable.svg", 512]];
  for (const [icon, svg, size] of pairs) {
    const diff = await page.evaluate(async ([a, b, size]) => {
      const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
      const draw = (img) => { const c = document.createElement("canvas"); c.width = c.height = size; const x = c.getContext("2d"); x.drawImage(img, 0, 0, size, size); return x.getImageData(0, 0, size, size).data; };
      const [p, q] = [draw(await load(a)), draw(await load(b))]; let sum = 0;
      for (let i = 0; i < p.length; i += 4) sum += (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2])) / 3;
      return sum / (p.length / 4) / 255;
    }, [`data:image/png;base64,${readFileSync(join(dist, "app", "icons", icon)).toString("base64")}`, `data:image/svg+xml;base64,${Buffer.from(readFileSync(join(design, svg))).toString("base64")}`, size]);
    must(diff < 0.03, `${icon} differs from design/${svg} by ${(diff * 100).toFixed(1)}%`);
  }
  // The maskable icon: Android may crop it to a circle of 80% of its width, so the dove stays inside that circle.
  const outside = await page.evaluate(async (src) => {
    const i = new Image(); await new Promise((ok) => { i.onload = ok; i.src = src; });
    const c = document.createElement("canvas"); c.width = c.height = 512; const x = c.getContext("2d"); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, 512, 512).data;
    const bg = [d[0], d[1], d[2]]; let n = 0;
    for (let y = 0; y < 512; y++) for (let xx = 0; xx < 512; xx++) { if (Math.hypot(xx - 256, y - 256) <= 0.4 * 512) continue; const k = (y * 512 + xx) * 4; if (Math.abs(d[k] - bg[0]) + Math.abs(d[k + 1] - bg[1]) + Math.abs(d[k + 2] - bg[2]) > 60) n++; }
    return n;
  }, `data:image/png;base64,${readFileSync(join(dist, "app", "icons", "icon-maskable-512.png")).toString("base64")}`);
  must(outside < 50, `${outside} pixels of the dove are outside the maskable safe circle`);
  await page.close();
});

await check("the launch route opens Home for a member, and the website sends an installed app to the app", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(`${app}?demo&start=member`); await page.waitForSelector(".tabs");
  await page.goto(new URL(manifest.start_url, app).href); await page.waitForSelector(".hero-card.next, .home-top", { timeout: 15000 });
  must(/^#home/.test(await page.evaluate(() => location.hash)), "start_url didn't open Home");
  const site = await ctx.newPage();
  await site.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => q.includes("display-mode: standalone") ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q); });
  await site.goto(`${origin}/`); await site.waitForURL(/\/app\//, { timeout: 10000 });
  await ctx.close();
});

await check("the service worker registers, controls the app and keeps the shell for offline", async () => {
  const ctx = await browser.newContext(); await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const page = await ctx.newPage(); await page.goto(`${app}?demo`);
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15000 });
  await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  const cached = await page.evaluate(async () => { const keys = await caches.keys(); const c = await caches.open(keys.find((k) => /^our-faithful-v\d+$/.test(k))); return (await c.keys()).map((r) => new URL(r.url).pathname); });
  must(cached.includes("/app/index.html") || cached.includes("/app/"), `the app shell isn't cached: ${cached.join(", ")}`);
  await ctx.setOffline(true); await page.reload(); await page.waitForSelector("#app *", { timeout: 15000 });
  await ctx.close();
});

await check("Light, Dark and Wheat Parchment survive a reload and a new window", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const page = await ctx.newPage(); await page.goto(`${app}?demo&start=member`); await page.waitForSelector(".tabs");
  for (const theme of ["dark", "sepia", "light"]) {
    // Chosen the way a person does: Me, Settings, Appearance.
    await page.goto(`${app}#settings`); await page.click(`input[name=theme][value="${theme}"]`);
    await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme, { timeout: 5000 });
    await page.reload(); await page.waitForSelector(".tabs");
    must(await page.evaluate(() => document.documentElement.dataset.theme) === theme, `${theme} didn't survive a reload`);
    const other = await ctx.newPage(); await other.goto(`${app}#home`); await other.waitForSelector(".tabs");
    must(await other.evaluate(() => document.documentElement.dataset.theme) === theme, `${theme} didn't carry to a new window`); await other.close();
  }
  await ctx.close();
});

await check("nothing asks for notification permission until someone turns notifications on", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await ctx.addInitScript(() => { window.__asked = 0; if (window.Notification) Notification.requestPermission = async () => { window.__asked++; return "default"; }; });
  const page = await ctx.newPage(); await page.goto(`${app}?demo&start=member`); await page.waitForSelector(".tabs");
  for (const h of ["home", "word", "events", "connect", "give", "me"]) { await page.goto(`${app}#${h}`); await page.waitForTimeout(250); }
  must(await page.evaluate(() => window.__asked) === 0, "the app asked for notification permission on its own");
  await ctx.close();
});

await browser.close(); server.close();
console.log(failed ? `${failed} failed` : "Install and release readiness: all passed");
process.exit(failed ? 1 : 0);
