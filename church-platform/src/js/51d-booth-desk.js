// ---------- The booth on a computer: the booth workspace ----------
// On a computer wide enough (1200 pixels and up), Booth mode becomes the workspace from the desktop plan:
//  - Left: the order of service, each part with its clock time and planned minutes, the one on screen marked with how
//    long it has run (amber once it runs over). Click a part to cue its first slide.
//  - Middle: Preview, Program and Take, the controls and the slide list, as Booth mode has them (51b-booth-operator.js).
//  - Right: the screens in the room (audience, stage, overlay) with what each shows now and whether it's online, and
//    what the stage display shows the band.
//  - Bottom: the status bar: internet, what the booth check found, how fast commands reach the booth, screens online,
//    the time and how long the service has run.
// On a phone or a narrow window, Booth mode keeps its own layout. The audience and stage outputs are unchanged.

const BOOTH_DESK_MIN = 1200;
const boothDeskOn = () => typeof isDesktop === "function" && isDesktop() && innerWidth >= BOOTH_DESK_MIN;
const clockAdd = (hhmm, minutes) => { const [h, m] = String(hhmm || "").split(":").map(Number); if (!Number.isFinite(h)) return ""; const t = h * 60 + (m || 0) + minutes; return fmtClock(new Date(2000, 0, 1, Math.floor(t / 60), t % 60)); };

/** The order of service, with times, for a plan being presented. */
function boothOrder(tail, slides, at) {
  const [kind, ...rest] = tail.split("-"), p = kind === "service" ? S.get("services", rest.join("-")) : null;
  if (!p) return html`<p class="faint">The order of service shows here for a service plan.</p>`;
  const now = at.cur?.segIndex; let run = 0;
  return html`<ol class="bd-order">${p.segments.map((s, i) => {
    const first = slides.findIndex((x) => x.segIndex === i), start = run, mins = s.type === "countdown" && s.content?.to !== "length" ? 0 : +s.minutes || 0;
    run += mins;
    const on = i === now, ran = on ? Date.now() - pres.segAt : 0, over = on && mins && ran > mins * 60e3;
    return html`<li class="${on ? "on" : ""}${over ? " over" : ""}">
      <button type="button" data-act="booth-cue-seg" data-i="${first}" ${attr(first < 0, "disabled")} title="${first < 0 ? "No slides in this part" : "Cue its first slide"}">
        <span class="bd-time">${clockAdd(p.time, start) || `+${start}m`}</span><span class="bd-name">${s.title || SEGMENT_TYPES[s.type]?.label || s.type}</span>
        <span class="bd-mins">${on ? html`<b>${mmss(ran / 1000)}</b>${mins ? ` / ${mins}m` : ""}` : mins ? `${mins}m` : ""}</span></button></li>`;
  })}</ol><p class="faint bd-total">${plural(run, "minute")} planned${p.time ? `, ${fmtClock(new Date(2000, 0, 1, ...p.time.split(":").map(Number)))} to ${clockAdd(p.time, run)}` : ""}</p>`;
}
Actions["booth-cue-seg"] = (el) => { const i = +el.dataset.i; if (i >= 0) { pres.cue = i; render(); } };

/** The screens for this plan's campus that show the service: what each is on, and whether it's online. */
function boothScreens(tail) {
  const [kind, ...rest] = tail.split("-"), p = kind === "service" ? S.get("services", rest.join("-")) : null;
  const loc = p?.locationId || "";
  const list = S.list("devices").filter((d) => d.status === "paired" && ["display", "stage", "overlay"].includes(d.type) && (!loc || !d.locationId || d.locationId === loc));
  return { loc, list, on: list.filter((d) => typeof online === "function" && online(d)) };
}
function boothScreensPane(tail, at) {
  const { list } = boothScreens(tail);
  const stageWords = pres.black ? "(Screen is black)" : pres.logo ? "(Logo)" : slideWords(at.cur) || slideLabel(at.cur || {});
  return html`<section class="bd-pane" aria-label="Screens"><header><b>Screens</b><a class="linkish" href="#wall">Screen wall</a></header>
      ${list.length ? html`<div class="bd-screens">${list.slice(0, 6).map((d) => { const on = typeof online === "function" && online(d), [screen] = typeof wallScreen === "function" ? wallScreen(d) : ["", ""];
        return html`<div class="bd-screen ${on ? "" : "is-off"}"><div class="wall-screen">${screen}</div><span><b>${d.name}</b>${d.settings?.room ? html` <span class="faint">${d.settings.room}</span>` : ""} ${screenDot(d)}</span></div>`; })}</div>
        ${list.length > 6 ? html`<p class="faint">And ${list.length - 6} more on the screen wall.</p>` : ""}`
      : html`<p class="faint">No screens paired for this campus. <a href="#devices">Pair a display</a> or use Screens to open windows on this computer's displays.</p>`}
    </section>
    <section class="bd-pane" aria-label="Stage display"><header><b>Stage display</b><span class="faint">What the band sees</span></header>
      <div class="bd-stage">${pres.msg ? html`<p class="wall-msg">${pres.msg}</p>` : ""}<p class="bd-stage-now">${stageWords}</p><p class="faint">${at.next ? `Next: ${slideLabel(at.next)}` : "End of the plan"}</p></div></section>`;
}

/** The status bar along the bottom. */
function boothStatus(tail) {
  const r = typeof bcheck !== "undefined" ? bcheck.results : {}, checked = Object.values(r), problems = checked.filter((x) => x.ok === false).length;
  const { list, on } = boothScreens(tail), off = typeof Offline !== "undefined" && Offline.now();
  const item = (cls, text, href) => href ? html`<a class="bd-st ${cls}" href="${href}">${text}</a>` : html`<span class="bd-st ${cls}">${text}</span>`;
  return html`<footer class="bd-status" role="status">
    ${item(off ? "warn" : "ok", off ? "Offline: running from this computer" : "Online")}
    ${item(!checked.length ? "" : problems ? "warn" : "ok", !checked.length ? "Booth not checked" : problems ? `Booth check: ${plural(problems, "problem")}` : "Booth check: all working", "#booth-check")}
    ${r.control ? item(r.control.ok === false ? "warn" : "ok", `Commands: ${r.control.text.replace(/^.*?(\d+\s?ms).*$/s, "$1")}`) : ""}
    ${pres.rehearsal ? item("warn", "Rehearsal: screens unchanged") : ""}
    ${[["display", "Audience"], ["stage", "Stage"], ["overlay", "Overlay"]].map(([t, l]) => { const of = list.filter((d) => d.type === t); if (!of.length) return "";
      const st = of.map(screenState), worst = st.find((x) => x.key === "off" || x.key === "never") || st.find((x) => x.key === "retry") || st[0];
      return item(worst.on ? "ok" : "warn", `${l} output: ${of.length > 1 && !worst.on ? `${st.filter((x) => x.on).length} of ${of.length} online` : worst.text}`, "#wall"); })}
    <span class="bd-st bd-clock">${fmtClock(new Date())}${pres.startedAt ? `, ${mmss((Date.now() - pres.startedAt) / 1000)} in` : ""}</span></footer>`;
}

{
  const operator = boothOperator;
  boothOperator = (args) => {
    const inner = operator(args);
    if (!boothDeskOn()) return inner;
    return html`<div class="booth-desk">
      <aside class="bd-left" aria-label="Order of service"><section class="bd-pane"><header><b>Order of service</b></header>${boothOrder(args.tail, args.slides, args.at)}</section></aside>
      <div class="bd-main">${inner}</div>
      <aside class="bd-right">${boothScreensPane(args.tail, args.at)}</aside>
      ${boothStatus(args.tail)}</div>`;
  };
  // The running times and the clock move once a second while the booth is open.
  setInterval(() => { if (pres.mode === "booth" && boothDeskOn() && /^#present-/.test(location.hash) && !document.querySelector("#scrim, input:focus, select:focus, textarea:focus")) {
    $$(".bd-order li.on .bd-mins b").forEach((b) => { b.textContent = mmss((Date.now() - pres.segAt) / 1000); });
    const clock = $(".bd-clock"); if (clock) clock.textContent = `${fmtClock(new Date())}${pres.startedAt ? `, ${mmss((Date.now() - pres.startedAt) / 1000)} in` : ""}`;
  } }, 1000);
}
