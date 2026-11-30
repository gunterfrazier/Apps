// ---------- Contrast: one slider that shades the whole palette ----------
// 50 is the palette in styles.css, unchanged. Below it the page, text and lines soften; above it they move toward
// near-black on white (or white on black, or deep brown on cream in sepia), and highlights deepen so they still show.
// Each color moves between three anchors: soft (0), the stylesheet's own value (50) and high (100). The setting is kept
// on this device only, like a screen's brightness, and never synced to an account.
import { useSyncExternalStore } from "react";

export type ContrastTheme = "light" | "dark" | "sepia";
type Anchors = Record<string, [soft: string, base: string, high: string]>;

// The middle value of each entry must match styles.css for that theme (test/contrast.test.ts checks the pairs that
// matter for reading, at both ends).
const LIGHT_HL: Anchors = {
  "--hl-amber": ["#fbf0cb", "#fde9a8", "#fcd34d"], "--hl-orange": ["#fbe6d1", "#fdd9b5", "#fdba74"],
  "--hl-green": ["#dff1df", "#cdeccd", "#86efac"], "--hl-blue": ["#e0edf9", "#cfe4f7", "#93c5fd"],
  "--hl-purple": ["#ece4f8", "#e3d7f5", "#c4b5fd"], "--hl-rose": ["#f9e3e8", "#f7d5dc", "#fda4af"],
};
const SEPIA_HL: Anchors = {
  "--hl-amber": ["#efdca8", "#ecd287", "#e2bd5a"], "--hl-orange": ["#edcfae", "#eabf92", "#dea26a"],
  "--hl-green": ["#d6e0ba", "#cbd9a8", "#b3c785"], "--hl-blue": ["#ccd6dd", "#bccbd6", "#a0b5c6"],
  "--hl-purple": ["#ddd2dd", "#d4c4d6", "#bfa8c3"], "--hl-rose": ["#ebcbc6", "#e6bcb6", "#d99e96"],
};
export const ANCHORS: Record<ContrastTheme, Anchors> = {
  light: {
    "--bg": ["#f5f2ec", "#faf8f4", "#ffffff"], "--surface": ["#fbf9f5", "#ffffff", "#ffffff"], "--surface-2": ["#ece8e0", "#f0ece4", "#ebebed"],
    "--ink": ["#3a3e45", "#20242a", "#000000"], "--ink-2": ["#4c5159", "#3d424a", "#1a1c20"], "--ink-3": ["#5a5f68", "#535963", "#33363c"],
    "--line": ["#e3dfd8", "#ddd9d2", "#8e929a"], "--control-line": ["#7f848c", "#858a93", "#55595f"],
    "--accent": ["#3a5cf0", "#254ffe", "#1438d6"], "--accent-strong": ["#2f4bc9", "#2043c5", "#0d2aa8"], "--accent-soft": ["#edf1fd", "#e8edff", "#d6e1ff"],
    "--verse-selection": ["#e9edfb", "#e1e8ff", "#cddafe"], "--verse-marker": ["#3a5cf0", "#254ffe", "#1438d6"], "--verse-arrival": ["#dbe3fb", "#cddcff", "#b9cdfd"],
    ...LIGHT_HL,
  },
  dark: {
    "--bg": ["#20252d", "#171c23", "#000000"], "--surface": ["#2a303a", "#222933", "#0b0b0c"], "--surface-2": ["#323944", "#2a323e", "#1a1b1e"],
    "--ink": ["#d6d9de", "#f0ede7", "#ffffff"], "--ink-2": ["#c0c5cc", "#d4d8de", "#f0f1f3"], "--ink-3": ["#a6adb7", "#b7bec8", "#d0d3d8"],
    "--line": ["#454d5a", "#404a58", "#6e737c"], "--control-line": ["#6c7787", "#748094", "#a3a8b1"],
    "--accent": ["#7f9df0", "#78a4ff", "#a9c4ff"], "--accent-strong": ["#a3b8f2", "#a9c4ff", "#d0deff"], "--accent-soft": ["#263048", "#1c2a45", "#1d3566"],
    "--verse-selection": ["#263048", "#1f2d4a", "#1d3566"], "--verse-marker": ["#7f9df0", "#78a4ff", "#a9c4ff"], "--verse-arrival": ["#2e3a55", "#2a3d66", "#284a8c"],
    "--hl-amber": ["#4a4128", "#5c4813", "#7a5a00"], "--hl-orange": ["#4d3626", "#64381a", "#8a4210"], "--hl-green": ["#2e4231", "#234a2b", "#16672f"],
    "--hl-blue": ["#2b3f52", "#1f3f5c", "#135591"], "--hl-purple": ["#3c3350", "#41305e", "#5b3a8c"], "--hl-rose": ["#4b3036", "#5a2733", "#7f1f38"],
  },
  sepia: {
    "--bg": ["#f1e8d8", "#f4ead7", "#fbf3e3"], "--surface": ["#f8f0e2", "#fff7e8", "#fffaf0"], "--surface-2": ["#e7dac4", "#eadbc1", "#eadcc3"],
    "--ink": ["#4a3a2d", "#36271b", "#1c120a"], "--ink-2": ["#634f3f", "#635040", "#3d2e22"], "--ink-3": ["#6b5744", "#6d5844", "#4f3d2e"],
    "--line": ["#ddcdb3", "#d8c6a9", "#a68f6d"], "--control-line": ["#957f60", "#8c7658", "#6e5a3e"],
    "--accent": ["#4a668f", "#3a5a8c", "#263f69"], "--accent-strong": ["#3a5280", "#2c4672", "#1b3157"], "--accent-soft": ["#e6e2d8", "#e1ddd2", "#d3d3cf"],
    "--verse-selection": ["#e3dfd4", "#dcd8cc", "#cfcdc2"], "--verse-marker": ["#4a668f", "#3a5a8c", "#263f69"], "--verse-arrival": ["#dcdad0", "#d4d2c6", "#c6c6bc"],
    ...SEPIA_HL,
  },
};
const ON_ACCENT: Record<ContrastTheme, [string, string, string]> = { light: ["#ffffff", "#ffffff", "#ffffff"], dark: ["#141820", "#0b1426", "#000000"], sepia: ["#ffffff", "#ffffff", "#ffffff"] };

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, k: number) => "#" + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * k).toString(16).padStart(2, "0")).join("");
const at = ([soft, base, high]: [string, string, string], t: number) => (t <= 0.5 ? mix(soft, base, t / 0.5) : mix(base, high, (t - 0.5) / 0.5));

/** The palette for a theme at a contrast from 0 to 100. Empty at 50: the stylesheet's own colors apply. */
export function contrastPalette(theme: ContrastTheme, value: number): Record<string, string> {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  if (v === 50) return {};
  const t = v / 100, out: Record<string, string> = {};
  for (const [name, anchors] of Object.entries(ANCHORS[theme])) out[name] = at(anchors, t);
  out["--on-accent"] = at(ON_ACCENT[theme], t);
  out["--chrome"] = out["--bg"];
  out["--chrome-accent"] = out["--accent"];
  return out;
}
export const contrastName = (v: number) => (v < 20 ? "Soft" : v < 40 ? "Gentle" : v < 60 ? "Standard" : v < 85 ? "Crisp" : "High");

/* ---------- The setting, on this device ---------- */
const KEY = "vl.contrast";
const read = () => { try { const n = Number(localStorage.getItem(KEY)); return Number.isFinite(n) && localStorage.getItem(KEY) !== null ? Math.max(0, Math.min(100, n)) : 50; } catch { return 50; } };
let current = typeof localStorage === "undefined" ? 50 : read();
const listeners = new Set<() => void>();
export const useContrast = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => current);
export function setContrast(v: number) {
  current = Math.max(0, Math.min(100, Math.round(v)));
  try { if (current === 50) localStorage.removeItem(KEY); else localStorage.setItem(KEY, String(current)); } catch { /* this visit only */ }
  listeners.forEach((l) => l());
}

let applied: string[] = [];
/** Puts the palette on the page for the theme in use, and takes off anything a previous setting left. */
export function applyContrast(theme: ContrastTheme, value: number) {
  const el = document.documentElement;
  for (const name of applied) el.style.removeProperty(name);
  const palette = contrastPalette(theme, value);
  for (const [name, color] of Object.entries(palette)) el.style.setProperty(name, color);
  applied = Object.keys(palette);
}
