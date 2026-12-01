// Makes the app's icons in public/icons/, and the Google TV app's icons and banners, from the dove artwork in design/.
// Run: node tools/dove-icons.mjs   (needs Playwright and Chrome, like the tests; set CHROME=/path/to/chrome if needed)
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(process.env.PLAYWRIGHT_DIR || "/opt/npm-tools/node_modules", "playwright")); }
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const design = (f) => readFileSync(join(root, "design", f), "utf8");
const icons = join(root, "public", "icons");

// The favicon without its dark-mode style, so a PNG is always navy; the badge is a white dove for notifications.
const favicon = design("dove-favicon.svg").replace(/<style>.*<\/style>/, "").replace("<path ", '<path fill="#203556" ');
const badge = design("dove-mark.svg").replace('fill="#203556"', 'fill="#ffffff"');
const shots = [
  ["icon-512.png", design("dove-icon.svg"), 512],
  ["icon-192.png", design("dove-icon.svg"), 192],
  ["apple-touch-icon.png", design("dove-icon.svg"), 180],
  ["icon-maskable-512.png", design("dove-icon-maskable.svg"), 512],
  ["favicon-32.png", favicon, 32],
  ["favicon-16.png", favicon, 16],
  ["badge-96.png", badge, 96, 10],
];
const browser = await playwright.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" }).catch(() => playwright.chromium.launch());
const page = await browser.newPage();
for (const [name, svg, size, pad = 0] of shots) {
  await page.setViewportSize({ width: size, height: size });
  const url = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
  await page.setContent(`<body style="margin:0;background:transparent"><img src="${url}" style="display:block;box-sizing:border-box;width:${size}px;height:${size}px;padding:${pad}px;object-fit:contain"></body>`);
  await page.waitForFunction(() => document.images[0].complete);
  await page.screenshot({ path: join(icons, name), omitBackground: true });
}
// Our Faithful Screens, the Google TV app: its launcher icons and its banners (on the TV's home row and in Google Play).
const tvRes = join(root, "android-tv", "app", "src", "main", "res");
for (const [dir, size] of [["mdpi", 48], ["hdpi", 72], ["xhdpi", 96], ["xxhdpi", 144], ["xxxhdpi", 192]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0"><img src="data:image/svg+xml;base64,${Buffer.from(design("dove-icon.svg")).toString("base64")}" style="display:block;width:${size}px;height:${size}px"></body>`);
  await page.waitForFunction(() => document.images[0].complete);
  await page.screenshot({ path: join(tvRes, `mipmap-${dir}`, "ic_launcher.png") });
}
const dove = Buffer.from(design("dove-mark-reversed.svg")).toString("base64");
for (const [path, w, h] of [[join(tvRes, "drawable-xhdpi", "banner.png"), 320, 180], [join(root, "android-tv", "store", "tv-banner-1280x720.png"), 1280, 720]]) {
  const u = w / 320;
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<body style="margin:0;width:${w}px;height:${h}px;background:#203556;display:flex;align-items:center;justify-content:center;gap:${14 * u}px;font-family:Inter,system-ui,sans-serif">
    <img src="data:image/svg+xml;base64,${dove}" style="width:${92 * u}px">
    <span style="width:${2.5 * u}px;height:${64 * u}px;background:#e0be82"></span>
    <span style="display:grid;line-height:1.05"><b style="color:#f3eee4;font-size:${30 * u}px;font-weight:800;letter-spacing:-.02em">Our Faithful</b><span style="color:#e0be82;font-size:${24 * u}px;font-weight:600">Screens</span></span></body>`);
  await page.waitForFunction(() => document.images[0].complete);
  await page.screenshot({ path });
}
await browser.close();
copyFileSync(join(root, "design", "dove-favicon.svg"), join(icons, "favicon.svg"));
writeFileSync(join(icons, "logo.svg"), design("dove-icon.svg"));
console.log("Icons written to public/icons/");
