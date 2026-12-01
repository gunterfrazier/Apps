// ---------- The bottom of every page: Light, Dark and Sepia in one tap, and the Our Faithful sign-off ----------
// Like Veritas Logos, the look is one tap away instead of inside Settings: match the device, Light, Dark or Sepia.
// Sanctuary OLED is in Me, Settings and on sermon notes; while it's on, none of these four shows as picked.

const QUICK_THEMES = [["auto", "Device", "device"], ["light", "Light", "sun"], ["dark", "Dark", "moon"], ["sepia", "Sepia", "book"]];
/** Device, Light, Dark and Sepia as one control. */
function themeSwitch(label = "Appearance") {
  const cur = prefs().theme || "auto";
  return html`<div class="theme-switch" role="group" aria-label="${label}">${QUICK_THEMES.map(([k, l, ic]) =>
    html`<button type="button" data-act="quick-theme" data-v="${k}" aria-pressed="${cur === k}" class="ts-${k}" ${attr(k === "auto", 'title="Match your device\'s light or dark setting"')}>${icon(ic)}<span>${l}</span></button>`)}</div>`;
}
Actions["quick-theme"] = (el) => {
  chooseTheme(el.dataset.v); render();
  toast(el.dataset.v === "auto" ? "Matching your device's light or dark setting" : `${THEME_NAMES[el.dataset.v]} appearance`);
};

/** The sign-off at the bottom of each page: the dove, and the app's name in the logo's colors. */
function pageFooter() {
  return html`<footer class="page-foot">
    ${themeSwitch()}
    <p class="pf-sign">${IN_PREVIEW ? html`${raw(OFC_MARK)}<span><b>Our Faithful</b> Church App</span>` : html`<a href="${SITE_ROOT}?home" aria-label="About Our Faithful Church App">${raw(OFC_MARK)}<span><b>Our Faithful</b> Church App</span></a>`}</p>
    <p class="pf-links"><a href="${IN_PREVIEW ? `https://${SITE_DOMAIN}/` : SITE_ROOT}privacy/">Privacy policy</a></p>
  </footer>`;
}
