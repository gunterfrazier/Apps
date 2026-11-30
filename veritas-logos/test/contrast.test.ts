// The contrast slider (src/app/contrast.ts): 50 is exactly the stylesheet, and every reading pair stays legible
// from soft to high in light, dark and sepia.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { ANCHORS, contrastPalette, type ContrastTheme } from "../src/app/contrast";

const css = fs.readFileSync("src/app/styles.css", "utf8");
function block(selector: string): Record<string, string> {
  const at = css.indexOf(selector);
  assert.ok(at >= 0, selector);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{3,6})\b/g)].map((m) => [m[1], m[2].toLowerCase()]));
}
const sheet: Record<ContrastTheme, Record<string, string>> = {
  light: block(":root {"),
  dark: block(':root[data-theme="dark"]'),
  sepia: { ...block(":root {"), ...block(':root[data-theme="sepia"]') },
};
const full = (h: string) => (h.length === 4 ? "#" + [...h.slice(1)].map((c) => c + c).join("") : h);

test("the slider's middle is the stylesheet's own palette", () => {
  for (const theme of ["light", "dark", "sepia"] as const) {
    for (const [name, [, base]] of Object.entries(ANCHORS[theme])) {
      if (sheet[theme][name]) assert.equal(base, full(sheet[theme][name]), `${theme} ${name}`);
    }
    assert.deepEqual(contrastPalette(theme, 50), {});
  }
});

const L = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test("text stays at 4.5:1 and control outlines at 3:1 across the slider", () => {
  for (const theme of ["light", "dark", "sepia"] as const) {
    for (const v of [0, 25, 75, 100]) {
      const p = { ...Object.fromEntries(Object.entries(ANCHORS[theme]).map(([k, [, b]]) => [k, b])), ...contrastPalette(theme, v) };
      const where = `${theme} at ${v}`;
      for (const ink of ["--ink", "--ink-2", "--ink-3"]) for (const bg of ["--bg", "--surface"]) assert.ok(ratio(p[ink], p[bg]) >= 4.5, `${where}: ${ink} on ${bg} ${ratio(p[ink], p[bg]).toFixed(2)}`);
      assert.ok(ratio(p["--accent-strong"], p["--bg"]) >= 4.5, `${where}: links`);
      assert.ok(ratio(p["--on-accent"], p["--accent"]) >= 4.5, `${where}: button text`);
      assert.ok(ratio(p["--ink"], p["--verse-selection"]) >= 4.5, `${where}: selected verse`);
      for (const hl of ["amber", "orange", "green", "blue", "purple", "rose"]) assert.ok(ratio(p["--ink"], p[`--hl-${hl}`]) >= 4.5, `${where}: text on ${hl}`);
      assert.ok(ratio(p["--control-line"], p["--bg"]) >= 3, `${where}: control outline ${ratio(p["--control-line"], p["--bg"]).toFixed(2)}`);
    }
  }
});
