// Release evidence: the same captures from the same test church before and after a change, each with its role, route,
// viewport, theme and test data, so a reviewer compares like with like (the design review's "Release evidence" page).
// Capture a build:   node build.mjs && node tools/release-evidence.mjs --label after
//                    node tools/release-evidence.mjs --label before --dist /path/to/an/older/dist
// Compare two:       node tools/release-evidence.mjs --compare before after
// Captures go to .shots/evidence/<label>/ with cases.json; the comparison is .shots/evidence/<before>-vs-<after>.html.
// Everything runs on the demo church (Riverside Community Church, sample data) with the fictitious Bell household
// (phone ending 0142), at a fixed time zone, with toasts and the security radio hidden.
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(process.env.PLAYWRIGHT_DIR || "/opt/npm-tools/node_modules", "playwright")); }
const here = dirname(fileURLToPath(import.meta.url)), out = join(here, "..", ".shots", "evidence");
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const TZ = "America/New_York", DATA = "Demo church: Riverside Community Church (sample data). Kids: the Bell household (phone ending 0142).";

// role: which demo start (member, admin, booth, teacher) or "visitor" for the website.
const CASES = [
  ...[360, 390].flatMap((w) => ["light", "dark", "sepia"].map((t) => ({ id: `home-${w}-${t}`, title: "Member Home", role: "member", route: "#home", w, h: 800, theme: t }))),
  ...["word", "events", "connect", "give"].map((r) => ({ id: `${r}-390`, title: `Member ${r[0].toUpperCase()}${r.slice(1)}`, role: "member", route: `#${r}`, w: 390, h: 844, theme: "light" })),
  { id: "website-390", title: "Website hero and demo chooser", role: "visitor", route: "/?home", w: 390, h: 1500, theme: "light" },
  { id: "website-1440", title: "Website hero and demo chooser", role: "visitor", route: "/?home", w: 1440, h: 1000, theme: "light" },
  { id: "dashboard-1280", title: "Dashboard", role: "admin", route: "#dashboard", w: 1280, h: 900, theme: "light" },
  { id: "dashboard-1440", title: "Dashboard", role: "admin", route: "#dashboard", w: 1440, h: 900, theme: "light" },
  { id: "reports-people-1440", title: "People report", role: "admin", route: "#reports-people", w: 1440, h: 900, theme: "light" },
  { id: "booth-1440", title: "Booth, live", role: "admin", route: "#present-service-riverside-svc-1", w: 1440, h: 900, theme: "light", booth: true },
  { id: "booth-rehearsal-1440", title: "Booth, rehearsal", role: "admin", route: "#present-service-riverside-svc-1", w: 1440, h: 900, theme: "light", booth: true, rehearse: true },
  { id: "wall-1440", title: "Screen wall", role: "admin", route: "#wall", w: 1440, h: 900, theme: "light" },
  { id: "kiosk-find-1024", title: "Kids check-in: find the household", role: "admin", route: "#kiosk", w: 1024, h: 768, theme: "light", kiosk: "find" },
  { id: "kiosk-done-1024", title: "Kids check-in: checked in", role: "admin", route: "#kiosk", w: 1024, h: 900, theme: "light", kiosk: "done" },
  { id: "security-1440", title: "Security Command", role: "admin", route: "#security-rollcall", w: 1440, h: 900, theme: "light" },
  { id: "security-drill-390", title: "Security Command, test drill", role: "admin", route: "#security-rollcall", w: 390, h: 844, theme: "light", drill: true },
];

function compare(a, b) {
  const A = JSON.parse(readFileSync(join(out, a, "cases.json"), "utf8")), B = JSON.parse(readFileSync(join(out, b, "cases.json"), "utf8"));
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const rows = B.cases.map((c) => { const o = A.cases.find((x) => x.id === c.id);
    return `<section><h2>${esc(c.title)}</h2><p class="meta">Role: <b>${esc(c.role)}</b> · Route: <code>${esc(c.route)}</code> · Viewport: <b>${c.w} × ${c.h}</b> · Theme: <b>${esc(c.theme)}</b></p>
      <div class="pair"><figure><figcaption>${esc(a)}</figcaption>${o ? `<img src="${a}/${o.id}.png" alt="">` : "<p>Not captured</p>"}</figure><figure><figcaption>${esc(b)}</figcaption><img src="${b}/${c.id}.png" alt=""></figure></div></section>`; }).join("\n");
  const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Release evidence: ${esc(a)} and ${esc(b)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:24px;background:#f5f7fb;color:#17233a}h1{margin:0 0 4px}section{margin:28px 0;padding-top:16px;border-top:1px solid #e1e6ef}.meta{color:#49566b}.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}figure{margin:0}figcaption{font-weight:700;margin-bottom:6px}img{max-width:100%;border:1px solid #e1e6ef;border-radius:8px;background:#fff}</style>
<h1>Release evidence</h1><p class="meta">${esc(a)} (${esc(A.at)}) and ${esc(b)} (${esc(B.at)}). Test data: ${esc(B.data)} Time zone: ${esc(B.tz)}.</p>${rows}`;
  const file = join(out, `${a}-vs-${b}.html`); writeFileSync(file, page); console.log(file);
}

async function capture(label, dist) {
  if (!existsSync(join(dist, "app", "index.html"))) throw new Error(`No build at ${dist}. Run node build.mjs first.`);
  const dir = join(out, label); mkdirSync(dir, { recursive: true });
  const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".webmanifest": "application/manifest+json" };
  const server = createServer((req, res) => {
    const p = join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/\/$/, "/index.html"));
    if (!p.startsWith(dist) || !existsSync(p) || p.endsWith("config.js")) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p));
  }).listen(0);
  const origin = `http://localhost:${server.address().port}`;
  const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME || undefined });
  const done = [];
  for (const c of CASES) {
    const ctx = await browser.newContext({ viewport: { width: c.w, height: c.h }, timezoneId: TZ }); await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
    const page = await ctx.newPage();
    try {
      if (c.role === "visitor") { await page.goto(origin + c.route); await page.waitForTimeout(500); }
      else {
        await page.goto(`${origin}/app/?demo&debug&start=${c.role}`); await page.waitForFunction(() => window.__app?.S?.church?.());
        await page.evaluate(({ theme, booth, drill }) => { const S = __app.S, ch = S.church(); S.state.prefs ||= {}; S.state.prefs.theme = theme; S.state.whatsNewClosed = 999;
          if (booth) ch.labs = { ...(ch.labs || {}), booth: true };
          if (drill) { if (!S.list("securityAccessAssignments").some((a) => a.userId === S.me().id)) S.add("securityAccessAssignments", { userId: S.me().id, role: "head" }); ch.activeAlert = { active: true, isDrill: true, level: 3, code: "🧪 [DRILL] L3", name: "🧪 [DRILL] Lockdown", startedAt: new Date().toISOString(), requireRollCall: true }; }
          S.save(); S.flush?.(); }, c);
        await page.goto(`${origin}/app/?debug${c.route}`); await page.waitForTimeout(900);
        if (c.rehearse) { await page.click('[data-act=booth-rehearse][data-on="1"]').catch(() => {}); await page.waitForTimeout(300); }
        if (c.kiosk) { await page.click("form[data-form=kiosk-start] button.btn"); for (const d of "0142") await page.click(`[data-act=kiosk-key][data-k="${d}"]`); await page.waitForTimeout(300);
          if (c.kiosk === "done") { await page.click(".kiosk-fam"); await page.click("[data-act=kiosk-checkin]"); await page.waitForTimeout(400); } }
        await page.addStyleTag({ content: ".toast,.toasts,#security-radio-dock{display:none!important}" }); await page.waitForTimeout(200);
      }
      await page.screenshot({ path: join(dir, `${c.id}.png`) });
      done.push({ ...c, ok: true }); console.log(`ok ${c.id}`);
    } catch (e) { done.push({ ...c, ok: false, error: e.message.split("\n")[0] }); console.log(`skipped ${c.id}: ${e.message.split("\n")[0]}`); }
    await ctx.close();
  }
  await browser.close(); server.close();
  writeFileSync(join(dir, "cases.json"), JSON.stringify({ label, at: new Date().toISOString(), tz: TZ, data: DATA, dist: resolve(dist), cases: done.filter((c) => c.ok).map(({ ok, error, ...c }) => c) }, null, 2));
  console.log(`${done.filter((c) => c.ok).length} of ${CASES.length} captured in ${dir}`);
}

if (process.argv.includes("--compare")) { const i = process.argv.indexOf("--compare"); compare(process.argv[i + 1], process.argv[i + 2]); }
else await capture(arg("label", "current"), resolve(arg("dist", join(here, "..", "dist"))));
