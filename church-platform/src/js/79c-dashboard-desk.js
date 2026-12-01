// ---------- The dashboard on a computer: a grid you arrange, reports beside it, and last year to compare ----------
// At 1,100 px and wider (isDesktop), the dashboard's widgets sit in a 12-column grid instead of one column:
//   Sizes: each widget is narrow (a third), half or full width, chosen from its header and kept with the person's own
//     dashboard settings (prefs().dash.size), beside the order and hidden widgets 79-dashboard.js already keeps.
//   Arranging: drag a widget by its handle onto another to put it there; or focus the handle and use the arrow keys.
//   Reports beside it: a widget's report link, and the key numbers, open that report in the drawer on the right, so the
//     dashboard stays in view. "Open the full report" goes to the page.
//   Compare: Attendance and Giving can show the same weeks or months a year earlier, side by side, with the difference.
// Phones keep the single column; the wall screen (#popout-dashboard) gets the grid without the controls.

const DASH_SIZES = [["s", "Narrow", 4], ["m", "Half", 6], ["l", "Full", 12]];
const DASH_DEFAULT_SIZE = { numbers: "l", attention: "m", attendance: "m", giving: "m", newcomers: "s", events: "m", serving: "m", groups: "m", dates: "s", campaigns: "m" };
const DASH_COMPARE = { attendance: "the same 8 weeks last year", giving: "the same 6 months last year" };
/** Where each widget's report link leads, and which report each key number opens. "" is the reports overview. */
const DASH_DRILL = { attendance: "", giving: "giving", newcomers: "people", events: "events", serving: "serving", groups: "groups" };
const DASH_TILE_DRILL = [[/^Members/, "people"], [/^Average attendance/, ""], [/^New people/, "people"], [/^Given/, "giving"]];

const dashSize = (k) => prefs().dash?.size?.[k] || DASH_DEFAULT_SIZE[k] || "m";
const dashComparing = (k) => !!prefs().dash?.compare?.[k];
const onWall = () => location.hash.startsWith("#popout-");

/** Two columns per period: this year's and a year earlier's, side by side, with the totals and the difference below. */
function pairColumns(id, { title, labels, now, then, money: isMoney, unit = "periods", nowName = "This year", thenName = "A year earlier" }) {
  const max = niceMax(Math.max(...now, ...then, 0)), ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i);
  const show = (n) => (isMoney ? money(Math.round(n)) : Math.round(n).toLocaleString());
  VIZ[id] = { labels, series: [[nowName, now], [thenName, then]], totals: now, show, noTotal: true };
  const sum = (a) => a.reduce((n, v) => n + v, 0), a = sum(now), b = sum(then), change = b ? Math.round(((a - b) / b) * 100) : null, had = then.filter((v) => v > 0).length;
  const every = labels.length > 8 ? Math.ceil(labels.length / 6) : 1, lastI = labels.length - 1;
  return html`<figure class="viz viz-paired" data-viz="${id}" role="group" aria-label="${title}">
    <figcaption class="viz-head"><span class="viz-title">${title}</span>
      <span class="viz-legend"><span><i class="sw" style="background:var(--s1)"></i>${nowName}</span><span><i class="sw" style="background:var(--s2)"></i>${thenName}</span></span></figcaption>
    <div class="viz-plot">
      ${ticks.map((t) => html`<div class="viz-tick" style="bottom:${(t / max) * 100}%"><span>${compact(t, isMoney)}</span></div>`)}
      <div class="viz-cols">${labels.map((l, i) => html`<div class="viz-col" data-viz-i="${i}" tabindex="0" aria-label="${l}: ${nowName} ${show(now[i] || 0)}, ${thenName} ${show(then[i] || 0)}">
        <div class="viz-pair"><i style="height:${((now[i] || 0) / max) * 100}%;background:var(--s1)"></i><i style="height:${((then[i] || 0) / max) * 100}%;background:var(--s2)"></i></div></div>`)}</div>
    </div>
    <div class="viz-x">${labels.map((l, i) => html`<span>${(lastI - i) % every === 0 ? l : ""}</span>`)}</div>
    <div class="viz-tip" hidden></div>
    ${had * 2 < labels.length ? html`<p class="viz-compare">Only ${had} of these ${labels.length} ${unit} a year earlier have records, so there's no fair comparison yet.</p>`
      : html`<p class="viz-compare"><b>${show(a)}</b> against <b>${show(b)}</b> a year earlier${change === null ? "" : html`, <span class="delta ${change > 0 ? "up" : change < 0 ? "down" : ""}">${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change)}%</span>`}.</p>`}
    <details class="viz-table"><summary>Show as a table</summary>
      <table class="mini-table"><thead><tr><th></th><th class="num">${nowName}</th><th class="num">${thenName}</th></tr></thead>
      <tbody>${labels.map((l, i) => html`<tr><td>${l}</td><td class="num">${show(now[i] || 0)}</td><td class="num">${show(then[i] || 0)}</td></tr>`)}</tbody></table></details>
  </figure>`;
}
/** Attendance and Giving, this year beside the same weeks or months a year earlier. */
const DASH_COMPARED = {
  attendance() {
    const { keys } = reportBuckets("8w"), back = keys.map((k) => isoAdd(k, -364)), svc = serviceAttendance().filter((r) => r.date >= back[0]);
    const per = (k) => svc.filter((r) => weekOf(r.date) === k).reduce((n, r) => n + (+r.adults || 0) + (+r.kids || 0) + (+r.online || 0), 0);
    return html`${pairColumns("dash-att-vs", { title: "People each week, against the same weeks last year", labels: keys.map((k) => bucketLabel(k, "week")), now: keys.map(per), then: back.map(per), unit: "weeks" })}
      <a class="dash-more" href="#reports">Attendance report</a>`;
  },
  giving() {
    const { keys } = reportBuckets("6m"), back = keys.map((k) => isoAddMonths(k, -12)), gifts = S.list("gifts").filter((g) => isoDay(g.at) >= back[0]);
    const per = (k) => gifts.filter((g) => `${isoMonth(g.at)}-01` === k).reduce((n, g) => n + g.amount, 0);
    return html`${pairColumns("dash-give-vs", { title: "Given each month, against the same months last year", labels: keys.map((k) => bucketLabel(k, "month")), now: keys.map(per), then: back.map(per), money: true, unit: "months" })}
      <a class="dash-more" href="#reports-giving">Giving report</a>`;
  },
};

/** One widget in the grid: its header with the handle, size, compare and hide controls, then what it shows. */
function dashCell(w, i, n) {
  const k = w.k, size = dashSize(k), span = DASH_SIZES.find(([x]) => x === size)[2], wall = onWall();
  const bare = ["numbers", "attendance", "giving", "campaigns"].includes(k);
  const content = dashComparing(k) && DASH_COMPARED[k] ? DASH_COMPARED[k]() : DASH[k][2]();
  return html`<section class="dash-cell dash-widget" data-widget="${k}" style="grid-column:span ${span}" aria-label="${w.title}">
    <div class="dash-cell-head">
      ${wall ? "" : html`<button class="dash-handle" data-dash-handle="${k}" aria-label="Move ${w.title}. Drag it, or use the arrow keys" title="Drag to move, or use the arrow keys">${icon("grip")}</button>`}
      <h2>${w.title}</h2>
      ${wall ? "" : html`<div class="dash-tools">
        ${DASH_COMPARE[k] ? html`<button class="chip" data-act="dash-compare" data-id="${k}" aria-pressed="${dashComparing(k)}" title="Show ${DASH_COMPARE[k]} beside it">Last year</button>` : ""}
        <span class="dash-sizes" role="group" aria-label="Width of ${w.title}">${DASH_SIZES.map(([x, l]) => html`<button class="chip" data-act="dash-size" data-id="${k}" data-size="${x}" aria-pressed="${size === x}">${l}</button>`)}</span>
        <button class="icon-btn" data-act="dash-hide" data-id="${k}" aria-label="Hide ${w.title}" title="Hide. Customize brings it back">${icon("x")}</button></div>`}
    </div>
    ${bare ? content : html`<div class="panel">${content}</div>`}</section>`;
}

{
  const phone = Screens.dashboard;
  Screens.dashboard = () => {
    const v = phone();
    if (!isDesktop() || !v.body || v.redirect) return v;
    const shown = dashLayout().filter((w) => w.on), wall = onWall();
    return { ...v, wide: true,
      body: html`${reportScope({ report: wall ? null : "", extra: wall ? "" : html`<button class="btn ghost sm" data-act="dash-edit">${icon("edit")}Customize</button>
          <button class="btn ghost sm" data-act="pop-open" data-route="popout-dashboard" data-name="ofc-pop-dashboard" title="Open the dashboard in its own window for a wall monitor">${icon("expand")}Wall screen</button>` })}
        ${wall ? "" : html`<p class="faint dash-hint">Drag a widget by its handle to move it, or pick its width. Numbers and report links open the report beside the dashboard.</p>`}
        <div class="dash-wrap"><div class="dash-grid">${shown.map((w, i) => dashCell(w, i, shown.length))}</div></div>
        ${shown.length ? "" : html`<div class="panel" style="margin-top:16px"><p style="margin:0">Every widget is hidden. Choose Customize to bring some back.</p></div>`}
        ${canReports() && !wall ? html`<p style="text-align:center;margin-top:18px"><a class="btn ghost" href="#reports">All reports</a></p>` : ""}`,
      after() { v.after?.(); if (!wall) dashMarkTiles(); } };
  };
}
/** The key numbers become buttons that open their report beside the dashboard. */
function dashMarkTiles() {
  if (!canReports()) return;
  $$(".dash-cell[data-widget=numbers] .stat-tile").forEach((t) => {
    const label = $(".lbl", t)?.textContent || "", hit = DASH_TILE_DRILL.find(([re]) => re.test(label));
    if (!hit || (hit[1] === "giving" && !S.can("view.giving")) || (hit[1] !== "giving" && !S.can("view.reports"))) return;
    Object.assign(t.dataset, { act: "dash-drill", report: hit[1] }); t.tabIndex = 0; t.setAttribute("role", "button");
    t.setAttribute("aria-label", `${label}: open the report`); t.classList.add("drill");
  });
}

/* ----- Sizes, compare, hide ----- */
Actions["dash-size"] = (el) => { dashSave((d) => { d.size = { ...(d.size || {}), [el.dataset.id]: el.dataset.size }; }); render(); };
Actions["dash-compare"] = (el) => { dashSave((d) => { d.compare = { ...(d.compare || {}), [el.dataset.id]: !d.compare?.[el.dataset.id] }; }); render(); };
Actions["dash-hide"] = (el) => {
  const w = dashLayout().find((x) => x.k === el.dataset.id);
  dashSave((d) => { if (!d.hide.includes(el.dataset.id)) d.hide.push(el.dataset.id); }); render();
  toast(`${w?.title || "Widget"} hidden. Customize brings it back.`);
};
/** Moves a widget to just before (or after) another, among all of them, hidden ones included. */
function dashMoveTo(id, target, after) {
  if (id === target) return;
  dashSave((d) => {
    const order = d.order.filter((k) => k !== id), at = order.indexOf(target);
    if (at < 0) return;
    order.splice(at + (after ? 1 : 0), 0, id); d.order = order;
  });
  render();
  setTimeout(() => $(`[data-dash-handle="${id}"]`)?.focus(), 0);
}

/* ----- Drag a widget by its handle ----- */
document.addEventListener("pointerdown", (e) => {
  const handle = e.target.closest?.("[data-dash-handle]"); if (!handle || e.button > 0) return;
  e.preventDefault();
  const id = handle.dataset.dashHandle, cell = handle.closest(".dash-cell"), x0 = e.clientX, y0 = e.clientY;
  let moving = false, drop = null;
  const clear = () => $$(".dash-cell.drop-before, .dash-cell.drop-after").forEach((c) => c.classList.remove("drop-before", "drop-after"));
  const move = (ev) => {
    if (!moving && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
    if (!moving) { moving = true; cell.classList.add("dragging"); document.body.classList.add("dash-dragging"); }
    clear(); drop = null;
    const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".dash-cell");
    if (!over || over === cell) return;
    const r = over.getBoundingClientRect();
    // Across a row, the left or right half; in a full-width widget, the top or bottom half.
    const after = r.width > innerWidth * 0.5 ? ev.clientY > r.top + r.height / 2 : ev.clientX > r.left + r.width / 2;
    over.classList.add(after ? "drop-after" : "drop-before"); drop = { target: over.dataset.widget, after };
  };
  const up = () => {
    document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up);
    cell.classList.remove("dragging"); document.body.classList.remove("dash-dragging"); clear();
    if (moving && drop) { dashMoveTo(id, drop.target, drop.after); toast("Moved"); }
  };
  document.addEventListener("pointermove", move); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
});
// The arrow keys move the focused handle's widget earlier or later.
document.addEventListener("keydown", (e) => {
  const handle = e.target.closest?.("[data-dash-handle]"); if (!handle || e.ctrlKey || e.metaKey || e.altKey) return;
  const dir = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (!dir) return;
  e.preventDefault();
  const shown = dashLayout().filter((w) => w.on).map((w) => w.k), i = shown.indexOf(handle.dataset.dashHandle), j = i + dir;
  if (i < 0 || j < 0 || j >= shown.length) return;
  dashMoveTo(shown[i], shown[j], dir > 0);
  toast(`${DASH[shown[i]][0]} moved ${dir > 0 ? "later" : "earlier"}`);
});

/* ----- Reports beside the dashboard ----- */
let dashDrillAt = null;
function dashDrill(report) {
  if (report === "" ? !canReports() : !REPORT_PAGES[report]) return false;
  const tab = REPORT_TABS.find(([k]) => k === report), title = report ? `${tab?.[1] || "Report"} report` : "Reports overview";
  const body = report ? REPORT_PAGES[report]() : reportOverview().body;
  if (!body) return false;
  dashDrillAt = report;
  openSheet(title, html`<div class="dash-drill">
    <div class="report-filters"><span class="scope-campus">${icon("pin")}${reportCampusName()}</span><label><span class="sr">Range</span><select data-change="dash-drill-range">${Object.entries(REPORT_RANGES).map(([k, [l]]) => html`<option value="${k}" ${attr(k === reportRange, "selected")}>Last ${l}</option>`)}</select></label><span class="faint">Updated ${fmtClock(new Date(reportRefreshedAt))}</span>
      <a class="btn ghost sm" href="#reports${report ? `-${report}` : ""}">${icon("expand")}Open the full report</a></div>
    ${body}</div>`, { wide: true });
  return true;
}
Actions["dash-drill"] = (el) => dashDrill(el.dataset.report || "");
Inputs["dash-drill-range"] = (el) => { if (REPORT_RANGES[el.value]) reportRange = el.value; if (dashDrillAt !== null) dashDrill(dashDrillAt); };
// A widget's report link opens beside the dashboard on a computer; a plain click elsewhere still goes to the page.
document.addEventListener("click", (e) => {
  const a = e.target.closest?.(".dash-cell a.dash-more[href^='#reports']");
  if (!a || onWall() || !isDesktop() || e.ctrlKey || e.metaKey || e.shiftKey || e.button > 0) return;
  const report = a.getAttribute("href").replace(/^#reports-?/, "");
  if (dashDrill(report)) e.preventDefault();
}, true);
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.(".stat-tile.drill")) { e.preventDefault(); e.target.click(); }
});

if (typeof shortcut === "function") shortcut("Dashboard", ["←", "→"], "Move the widget whose handle has focus", () => !!document.querySelector(".dash-grid"));
