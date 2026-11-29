// ---------- Verse pictures: Scripture drawn on a background, shared by Veritas Logos and Our Faithful ----------
// Veritas Logos makes the picture from the verses you pick (Picture in the verse menu) and shares or saves it. Our
// Faithful draws the same design at full projector size when it's added as a slide to a sermon, lesson or study guide,
// so both apps use this one file: Veritas Logos imports it, and the church app's build inlines it (build.mjs drops the
// "export" words). It uses nothing but a canvas, so it runs in either app.
//
// Every background is drawn here, from color and shape, so there are no pictures to license or download. A person's
// own photo can stand in for the background on their device.

/** The sizes a picture comes in. */
export const ART_SIZES = {
  slide: { label: "16:9 slide", w: 1920, h: 1080 },
  four3: { label: "4:3", w: 1440, h: 1080 },
  square: { label: "Square", w: 1080, h: 1080 },
  story: { label: "Story", w: 1080, h: 1920 },
};

const SERIF = '"Source Serif 4", "Literata", "Fraunces", Georgia, "Times New Roman", serif';
const SANS = '"Instrument Sans", "Inter", "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const TALL = '"Oswald", "Bebas Neue", Impact, "Arial Narrow", "sans-serif-condensed", sans-serif';

/**
 * The ready-made designs: a background, a style of lettering and a layout.
 * bg: what's behind the words. type: serif, sans or tall (condensed capitals). layout: where the words and reference go.
 */
export const ART_DESIGNS = [
  { id: "dawn", name: "Dawn", bg: "dawn", type: "serif", layout: "center", ink: "#fffaf2", accent: "#ffe2b8" },
  { id: "night", name: "Night sky", bg: "stars", type: "serif", layout: "center", ink: "#f3f1ea", accent: "#e8c36a" },
  { id: "ocean", name: "Ocean", bg: "waves", type: "sans", layout: "bar", ink: "#ffffff", accent: "#ffffff", bar: "rgba(8,40,80,.55)" },
  { id: "paper", name: "Paper", bg: "paper", type: "sans", layout: "top", ink: "#2b2620", accent: "#2b2620" },
  { id: "banner", name: "Banner", bg: "rays", type: "tall", layout: "banner", ink: "#ffffff", accent: "#ffffff", band: "#8c0f14" },
  { id: "hills", name: "Hills", bg: "hills", type: "serif", layout: "low", ink: "#ffffff", accent: "#f1e6c8" },
  { id: "linen", name: "Linen", bg: "linen", type: "sans", layout: "left", ink: "#1f2630", accent: "#9b5a2c" },
  { id: "gold", name: "Gold light", bg: "glow", type: "serif", layout: "center", ink: "#fff4d6", accent: "#d9a441" },
  { id: "block", name: "Blue block", bg: "blocks", type: "sans", layout: "bar", ink: "#ffffff", accent: "#ffffff", bar: "rgba(255,255,255,.12)" },
  { id: "lines", name: "Charcoal", bg: "lines", type: "sans", layout: "left", ink: "#ffffff", accent: "#d7dbe2" },
  { id: "rose", name: "Watercolor", bg: "watercolor", type: "serif", layout: "center", ink: "#3d1a2b", accent: "#9b3f63" },
  { id: "forest", name: "Forest", bg: "forest", type: "tall", layout: "center", ink: "#f6f3e8", accent: "#cfe3a3" },
];
export const artDesign = (id) => ART_DESIGNS.find((d) => d.id === id) || ART_DESIGNS[0];

/** A repeatable random number source, so a background looks the same every time it's drawn. */
function seeded(seed) {
  let a = 0;
  for (const ch of String(seed)) a = (a * 31 + ch.charCodeAt(0)) | 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const lin = (ctx, x0, y0, x1, y1, stops) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
const rad = (ctx, x, y, r0, r1, stops) => { const g = ctx.createRadialGradient(x, y, r0, x, y, r1); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };

/** Draws a background, in the canvas's own size. */
function background(ctx, kind, W, H, seed) {
  const r = seeded(seed + kind), m = Math.max(W, H);
  const fill = (s) => { ctx.fillStyle = s; ctx.fillRect(0, 0, W, H); };
  switch (kind) {
    case "dawn":
      fill(lin(ctx, 0, 0, 0, H, [[0, "#2c1d4f"], [0.45, "#a6416a"], [0.8, "#f08a4b"], [1, "#ffd08a"]]));
      fill(rad(ctx, W * 0.72, H * 0.86, 0, m * 0.5, [[0, "rgba(255,236,190,.85)"], [0.35, "rgba(255,190,120,.25)"], [1, "rgba(255,190,120,0)"]]));
      break;
    case "stars":
      fill(rad(ctx, W * 0.5, H * 1.1, 0, m * 1.1, [[0, "#22406e"], [0.55, "#0e1c38"], [1, "#05080f"]]));
      for (let i = 0; i < (W * H) / 2600; i++) {
        const s = r() ** 3 * 2.6 + 0.4;
        ctx.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.7})`;
        ctx.beginPath(); ctx.arc(r() * W, r() * H, s * (m / 1920), 0, Math.PI * 2); ctx.fill();
      }
      break;
    case "waves":
      fill(lin(ctx, 0, 0, W, H, [[0, "#0b3d78"], [0.6, "#1667a8"], [1, "#2a8fc4"]]));
      for (let k = 0; k < 7; k++) {
        const y0 = H * (0.25 + k * 0.11), amp = H * (0.03 + r() * 0.04), len = W * (0.5 + r() * 0.6), ph = r() * 6;
        ctx.beginPath(); ctx.moveTo(0, H);
        for (let x = 0; x <= W; x += W / 60) ctx.lineTo(x, y0 + Math.sin(x / len * Math.PI * 2 + ph) * amp);
        ctx.lineTo(W, H); ctx.closePath(); ctx.fillStyle = `rgba(255,255,255,${0.035 + k * 0.008})`; ctx.fill();
      }
      break;
    case "paper": {
      fill(lin(ctx, 0, 0, W, H, [[0, "#f3ead8"], [1, "#e2d4b8"]]));
      for (let i = 0; i < (W * H) / 900; i++) { ctx.fillStyle = `rgba(90,60,30,${r() * 0.05})`; ctx.fillRect(r() * W, r() * H, 1.5, 1.5); }
      fill(rad(ctx, W / 2, H / 2, m * 0.25, m * 0.8, [[0, "rgba(0,0,0,0)"], [1, "rgba(80,50,20,.28)"]]));
      const p = m * 0.03; ctx.strokeStyle = "rgba(60,45,30,.35)"; ctx.lineWidth = Math.max(2, m / 900); ctx.strokeRect(p, p, W - 2 * p, H - 2 * p);
      break;
    }
    case "rays": {
      fill(lin(ctx, 0, 0, 0, H, [[0, "#5d6066"], [0.55, "#2b2d31"], [1, "#0c0c0e"]]));
      ctx.save(); ctx.translate(W * 0.5, -H * 0.15);
      for (let i = 0; i < 14; i++) { ctx.rotate(Math.PI / 14 * (0.6 + r() * 0.8)); ctx.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.04})`; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-m * 0.08, m * 1.6); ctx.lineTo(m * 0.08, m * 1.6); ctx.fill(); }
      ctx.restore();
      ctx.fillStyle = "#0a0a0b"; ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += W / 40) ctx.lineTo(x, H * (0.86 + r() * 0.05));
      ctx.lineTo(W, H); ctx.fill();
      break;
    }
    case "hills": {
      fill(lin(ctx, 0, 0, 0, H, [[0, "#6f8f86"], [0.5, "#a9b89a"], [1, "#d8d2b0"]]));
      const layers = ["#56706a", "#3e5a52", "#2b453d", "#1a2f28"];
      layers.forEach((c, k) => {
        const base = H * (0.55 + k * 0.1), amp = H * (0.06 + r() * 0.05), ph = r() * 6;
        ctx.beginPath(); ctx.moveTo(0, H);
        for (let x = 0; x <= W; x += W / 80) ctx.lineTo(x, base - Math.sin(x / W * Math.PI * (1.2 + k * 0.6) + ph) * amp - Math.sin(x / W * 13 + ph) * amp * 0.15);
        ctx.lineTo(W, H); ctx.closePath(); ctx.fillStyle = c; ctx.fill();
      });
      fill(lin(ctx, 0, 0, 0, H, [[0, "rgba(0,0,0,.35)"], [0.5, "rgba(0,0,0,0)"], [1, "rgba(0,0,0,.45)"]]));
      break;
    }
    case "linen":
      fill("#f4f1ea");
      ctx.strokeStyle = "rgba(60,50,40,.05)"; ctx.lineWidth = 1;
      for (let y = 0; y < H; y += 4) { ctx.beginPath(); ctx.moveTo(0, y + r()); ctx.lineTo(W, y + r()); ctx.stroke(); }
      for (let x = 0; x < W; x += 5) { ctx.beginPath(); ctx.moveTo(x + r(), 0); ctx.lineTo(x + r(), H); ctx.stroke(); }
      ctx.fillStyle = "#9b5a2c"; ctx.fillRect(0, 0, Math.max(8, W * 0.012), H);
      break;
    case "glow": {
      fill("#0b0906");
      ctx.save(); ctx.translate(W / 2, H * 0.42);
      for (let i = 0; i < 36; i++) { ctx.rotate(Math.PI * 2 / 36); ctx.fillStyle = `rgba(217,164,65,${0.02 + r() * 0.035})`; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-m * 0.05, m); ctx.lineTo(m * 0.05, m); ctx.fill(); }
      ctx.restore();
      fill(rad(ctx, W / 2, H * 0.42, 0, m * 0.6, [[0, "rgba(255,214,140,.35)"], [1, "rgba(0,0,0,0)"]]));
      break;
    }
    case "blocks": {
      fill(lin(ctx, 0, 0, W, H, [[0, "#2f5fae"], [1, "#4a7fca"]]));
      const s = m * 0.12;
      for (let i = 0; i < 9; i++) {
        const x = W * (0.55 + r() * 0.45) - s / 2, y = H * r() - s / 2, w = s * (0.6 + r() * 1.2), h = s * (0.6 + r() * 1.2);
        ctx.fillStyle = `rgba(255,255,255,${0.04 + r() * 0.05})`; ctx.beginPath(); ctx.roundRect(x, y, w, h, s * 0.22); ctx.fill();
      }
      break;
    }
    case "lines":
      fill(lin(ctx, 0, 0, W, H, [[0, "#3a3d43"], [1, "#16181b"]]));
      ctx.strokeStyle = "rgba(0,0,0,.55)"; ctx.lineWidth = Math.max(2, m / 640);
      for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(r() * W, 0); ctx.lineTo(r() * W, H); ctx.stroke(); }
      fill(rad(ctx, W * 0.8, H * 0.3, 0, m * 0.6, [[0, "rgba(255,255,255,.12)"], [1, "rgba(255,255,255,0)"]]));
      break;
    case "watercolor":
      fill("#fbf2f0");
      for (let i = 0; i < 18; i++) {
        const x = r() * W, y = r() * H, rr = m * (0.12 + r() * 0.25), c = ["255,170,190", "250,200,170", "220,170,230", "255,215,215"][i % 4];
        fill(rad(ctx, x, y, 0, rr, [[0, `rgba(${c},.35)`], [1, `rgba(${c},0)`]]));
      }
      break;
    case "forest": {
      fill(lin(ctx, 0, 0, 0, H, [[0, "#20352c"], [0.6, "#162820"], [1, "#0b1510"]]));
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = ["#1e3a2f", "#14291f", "#0a1711"][k];
        for (let i = 0; i < 26; i++) {
          const x = (i / 25) * W + r() * W * 0.04, h = H * (0.18 + r() * 0.16 + k * 0.06), w = h * 0.38, y = H - h * (0.3 - k * 0.08);
          ctx.beginPath(); ctx.moveTo(x, y - h); ctx.lineTo(x - w / 2, y); ctx.lineTo(x + w / 2, y); ctx.fill();
        }
      }
      fill(lin(ctx, 0, 0, 0, H, [[0, "rgba(0,0,0,0)"], [1, "rgba(0,0,0,.35)"]]));
      break;
    }
    default: fill("#222");
  }
}

/** A photo filling the picture, darkened so the words stay readable. */
function photoBackground(ctx, img, W, H, light) {
  const s = Math.max(W / img.width, H / img.height), w = img.width * s, h = img.height * s;
  ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
  ctx.fillStyle = light ? "rgba(255,255,255,.55)" : "rgba(0,0,0,.45)";
  ctx.fillRect(0, 0, W, H);
}

const fontFor = (type, px, weight) => type === "tall" ? `700 ${px}px ${TALL}` : type === "sans" ? `${weight || 600} ${px}px ${SANS}` : `${weight || 600} ${px}px ${SERIF}`;

function wrap(ctx, text, maxW) {
  const lines = [];
  for (const para of String(text).split(/\n+/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const tryLine = line ? `${line} ${word}` : word;
      if (ctx.measureText(tryLine).width <= maxW || !line) line = tryLine;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
  }
  return lines;
}
/** The biggest lettering that fits the box, shortening the words with "…" when even the smallest won't. */
function fit(ctx, text, type, box, maxPx, minPx, lh) {
  for (let px = maxPx; px >= minPx; px -= Math.max(1, Math.round(px / 30))) {
    ctx.font = fontFor(type, px);
    const lines = wrap(ctx, text, box.w);
    if (lines.length * px * lh <= box.h) return { px, lines };
  }
  ctx.font = fontFor(type, minPx);
  const lines = wrap(ctx, text, box.w), room = Math.max(1, Math.floor(box.h / (minPx * lh)));
  if (lines.length > room) { lines.length = room; lines[room - 1] = lines[room - 1].replace(/[\s,.;:!?]*\S*$/, "") + "…"; }
  return { px: minPx, lines };
}
const trackText = (ctx, s, x, y, spacing) => {
  if (!("letterSpacing" in ctx)) { ctx.fillText(s, x, y); return; }
  ctx.letterSpacing = `${spacing}px`; ctx.fillText(s, x, y); ctx.letterSpacing = "0px";
};

/**
 * Draws a verse picture on a canvas (its size is set from `size`).
 * opts: { text, reference, translation, design (id), size (ART_SIZES key), photo (an image to use as the background), scale (1 = full size) }
 */
export function drawVerseArt(canvas, opts) {
  const d = artDesign(opts.design), sz = ART_SIZES[opts.size] || ART_SIZES.slide, k = opts.scale || 1;
  const W = (canvas.width = Math.round(sz.w * k)), H = (canvas.height = Math.round(sz.h * k)), m = Math.min(W, H);
  const ctx = canvas.getContext("2d");
  const light = d.bg === "paper" || d.bg === "linen" || d.bg === "watercolor";
  if (opts.photo) photoBackground(ctx, opts.photo, W, H, light); else background(ctx, d.bg, W, H, d.id);
  const words = String(opts.text || "").replace(/\s+/g, " ").trim(), shown = d.type === "tall" ? words.toUpperCase() : words;
  const ref = String(opts.reference || ""), tr = String(opts.translation || "");
  const pad = m * 0.1, small = Math.round(m * 0.036);
  ctx.textBaseline = "alphabetic";
  const shadow = (on) => { ctx.shadowColor = on && !light ? "rgba(0,0,0,.45)" : "transparent"; ctx.shadowBlur = on ? m * 0.012 : 0; ctx.shadowOffsetY = on ? m * 0.004 : 0; };
  const lh = d.type === "tall" ? 1.22 : 1.3;
  const maxPx = Math.round(m * (d.type === "tall" ? 0.1 : 0.08)), minPx = Math.round(m * 0.028);
  let box, align = "center";
  if (d.layout === "left") { box = { x: pad * 1.2, y: pad * 1.1, w: W - pad * 2.6, h: H - pad * 3.2 }; align = "left"; }
  else if (d.layout === "top") box = { x: pad, y: pad * 2.1, w: W - pad * 2, h: H - pad * 3.2 };
  else if (d.layout === "bar") { box = { x: pad, y: pad, w: W - pad * 2, h: H - pad * 1.4 - small * 3.2 }; align = "left"; }
  else if (d.layout === "low") box = { x: pad, y: H * 0.12, w: W - pad * 2, h: H * 0.55 };
  else box = { x: pad, y: pad, w: W - pad * 2, h: H - pad * 2.4 };
  if (d.layout === "banner") box = { x: pad * 1.4, y: pad, w: W - pad * 2.8, h: H - pad * 2.6 };
  const { px, lines } = fit(ctx, shown, d.type, box, maxPx, minPx, lh);
  ctx.font = fontFor(d.type, px);
  const blockH = lines.length * px * lh, top = box.y + (box.h - blockH) / 2;
  ctx.textAlign = align;
  const x = align === "left" ? box.x : W / 2;
  lines.forEach((line, i) => {
    const y = top + px * lh * i + px * 0.95;
    if (d.layout === "banner") {
      const w = ctx.measureText(line).width, h = px * 1.04, skew = h * 0.22, bx = W / 2 - w / 2 - px * 0.3;
      ctx.fillStyle = d.band; ctx.beginPath();
      ctx.moveTo(bx + skew, y - px * 0.84); ctx.lineTo(bx + w + px * 0.6 + skew, y - px * 0.84); ctx.lineTo(bx + w + px * 0.6 - skew, y + h * 0.12); ctx.lineTo(bx - skew, y + h * 0.12); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = d.ink; shadow(d.layout !== "banner"); ctx.fillText(line, x, y);
  });
  shadow(false);
  // The reference, and the translation.
  ctx.fillStyle = d.accent;
  const refFont = (px2, w = 700) => (d.type === "serif" ? `${w} ${px2}px ${SERIF}` : d.type === "tall" ? `700 ${px2}px ${TALL}` : `${w} ${px2}px ${SANS}`);
  if (d.layout === "bar") {
    const bh = small * 2.6;
    ctx.fillStyle = d.bar || "rgba(0,0,0,.35)"; ctx.fillRect(0, H - bh, W, bh);
    ctx.fillStyle = d.accent; ctx.textAlign = "left"; ctx.font = refFont(small, 800); trackText(ctx, ref.toUpperCase(), pad, H - bh / 2 + small * 0.36, small * 0.04);
    ctx.textAlign = "right"; ctx.font = `600 ${Math.round(small * 0.8)}px ${SANS}`; ctx.fillText(tr, W - pad, H - bh / 2 + small * 0.3);
  } else if (d.layout === "top") {
    ctx.textAlign = "center"; ctx.font = `500 ${small}px ${SANS}`; trackText(ctx, ref.toUpperCase(), W / 2, pad * 1.35, small * 0.12);
    ctx.font = `500 ${Math.round(small * 0.75)}px ${SANS}`; ctx.globalAlpha = 0.7; ctx.fillText(tr, W / 2, H - pad * 0.7); ctx.globalAlpha = 1;
  } else if (d.layout === "left") {
    ctx.textAlign = "left"; ctx.font = refFont(small, 800); ctx.fillText(ref, pad * 1.2, H - pad * 1.05);
    ctx.textAlign = "right"; ctx.font = `600 ${Math.round(small * 0.8)}px ${SANS}`; ctx.fillText(tr, W - pad * 1.2, H - pad * 1.05);
  } else {
    ctx.textAlign = "center"; ctx.font = refFont(small, 600); shadow(true);
    const label = tr ? `${ref}  ·  ${tr}` : ref;
    if (d.type === "tall") trackText(ctx, label.toUpperCase(), W / 2, H - pad * 0.9, small * 0.08); else ctx.fillText(label, W / 2, H - pad * 0.9);
    shadow(false);
  }
  return canvas;
}

/** Waits for the faces the designs use, so the first picture isn't drawn in a fallback font. */
export async function verseArtFonts() {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.all([`600 40px ${SERIF}`, `700 40px ${SERIF}`, `600 40px ${SANS}`, `800 40px ${SANS}`, `700 40px ${TALL}`]
    .map((f) => document.fonts.load(f).catch(() => null)));
}

/** What travels in a link from Veritas Logos to Our Faithful: the words, where they're from and the design. */
export function encodeVerseArt(p) {
  const json = JSON.stringify({ t: String(p.text || "").slice(0, 1600), r: p.reference, v: p.translation, d: p.design, s: p.size, u: p.url || "" });
  const b = btoa(String.fromCharCode(...new TextEncoder().encode(json)));
  return b.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodeVerseArt(code) {
  try {
    const b = atob(String(code).replace(/-/g, "+").replace(/_/g, "/"));
    const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))));
    if (!o || typeof o.t !== "string" || !o.t.trim()) return null;
    return { text: o.t.slice(0, 1600), reference: String(o.r || "").slice(0, 80), translation: String(o.v || "").slice(0, 12), design: artDesign(o.d).id, size: ART_SIZES[o.s] ? o.s : "slide", url: /^https:\/\//.test(o.u || "") ? o.u : "" };
  } catch { return null; }
}
