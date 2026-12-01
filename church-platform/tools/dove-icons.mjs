// Makes the app's icons in public/icons/ from the dove artwork in design/.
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
await browser.close();
copyFileSync(join(root, "design", "dove-favicon.svg"), join(icons, "favicon.svg"));
writeFileSync(join(icons, "logo.svg"), design("dove-icon.svg"));
console.log("Icons written to public/icons/");
