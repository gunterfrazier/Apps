// ---------- How the demo starts: pick how you serve, with one task queued ----------
// A first visit to the demo asks one question, how you serve at church, and opens the screen that person would start
// from with one task to try. Until then the demo would open as the church's primary account holder, with every staff
// menu showing to someone called "Guest". The website's demo chooser (Member, Staff, Kids Ministry, Sunday Worship) opens
// /app/?demo&start=member, =admin, =teacher#kidsdemo and =booth#boothdemo and skips the question. The task stays in the demo bar until it's done or
// closed; "View as" in the demo bar switches to any of the church's roles after that. What's new moved off Home into the demo bar, so it isn't the first thing.

const DEMO_STARTS = [
  { id: "teacher", label: "I teach a class", sub: "Plan Sunday's kids lesson, present it in class and choose what goes home", icon: "door",
    role: "teacher", to: "build-riverside-doc-story", task: "Open The lost sheep, press Present, then choose what parents get at home." },
  { id: "booth", label: "I run the booth or lead worship", sub: "Take Sunday's service plan to the screens, the stage and the band", icon: "screen",
    role: "media", to: "services", task: "Open this Sunday's service plan and run it from the booth." },
  { id: "admin", label: "I'm a pastor or work in the office", sub: "Approvals, follow-up, people, reports and giving", icon: "shield",
    role: "primary", to: "dashboard", task: "Look at Needs attention, then approve a waiting request." },
  { id: "member", label: "I'm a member or a visitor", sub: "What your church's app looks like on your phone", icon: "user",
    role: "member", to: "home", task: "Check your kids in for Sunday, then post a prayer request." },
];
const demoStartOf = (id) => DEMO_STARTS.find((s) => s.id === id);
/** The link the demo opened with: a walk-through step redirects to its screen before the role check runs. */
const DEMO_START_HASH = location.hash;
/** ?start=teacher on the demo link: which role the website's demo chooser opened, read once as the app starts. */
const DEMO_START_ASKED = (() => {
  try {
    const q = new URLSearchParams(location.search), want = q.get("start");
    if (!want) return "";
    q.delete("start");
    history.replaceState(null, "", location.pathname + (q.toString() ? `?${q}` : "") + location.hash);
    return demoStartOf(want) ? want : "";
  } catch { return ""; }
})();

/** Puts you in the chosen role on the sample church and opens its starting screen. */
function demoStartAs(id, stay = false) {
  const s = demoStartOf(id), c = S.church(), m = S.membership();
  if (!s || !c || !m) return;
  if (s.role === "primary") makePrimary(c);
  else {
    if (c.ownerId === S.me().id && c.previousOwner) { c.ownerId = c.previousOwner; delete c.previousOwner; }
    m.roleId = s.role;
    if ("previewLocations" in m) { m.locations = m.previewLocations; delete m.previewLocations; }
  }
  // A teacher teaches the class the sample lesson is for, so the lesson, its roster and Present are theirs.
  if (id === "teacher") { const g = S.get("gatherings", "riverside-elem9"); if (g && !g.leaders.includes(S.me().id)) g.leaders.push(S.me().id); }
  S.state.demoStart = { id, task: s.task, at: new Date().toISOString() };
  S.save(); closeSheet(true);
  if (stay) render(); else go(s.to);
}

function demoStartSheet(first) {
  openSheet(first ? "Welcome to the demo" : "Try another role", html`<p class="muted" style="margin-top:0">${first ? `This is ${S.church()?.name || "a sample church"}, with sample people and plans. ` : ""}How do you serve at church? We'll open the screen you'd start from, with one thing to try.</p>
    <div class="rows">${DEMO_STARTS.map((s) => html`<button type="button" class="row" data-act="demo-start" data-id="${s.id}"><span class="lead-ic">${icon(s.icon)}</span><span class="body"><span class="t">${s.label}</span><span class="s">${s.sub}</span></span>${S.state.demoStart?.id === s.id ? icon("check") : icon("chev")}</button>`)}</div>
    <p class="faint" style="margin-bottom:0">Nothing here is real. You can switch roles any time from the demo bar.</p>`, { focus: '[data-act="demo-start"]' });
}
Actions["demo-start"] = (el) => demoStartAs(el.dataset.id);
Actions["demo-start-again"] = () => demoStartSheet(false);
Actions["demo-task-done"] = () => { if (S.state.demoStart) { S.state.demoStart.done = true; S.save(); } render(); };

/** The task the demo queued, under the demo bar, until it's done or closed. */
function demoTaskStrip() {
  const t = SANDBOX === "demo" && S.state.demoStart;
  if (!t || t.done || !t.task) return "";
  return html`<div class="demo-task" role="note"><span class="dt-k">Try this</span><span class="dt-t">${t.task}</span>
    <button type="button" class="icon-btn" data-act="demo-task-done" aria-label="Close this task">${icon("x")}</button></div>`;
}

/** What's new in the demo and training, as a sheet opened from the demo bar instead of a card on Home. */
Actions["whats-new"] = () => {
  const rows = whatsNewFor();
  openSheet("What's new", rows.length ? html`<div class="rows">${rows.map(([, ic, t, s, route]) => html`<a class="row" href="#${route}" data-act="close-sheet"><span class="lead-ic">${icon(ic)}</span><span class="body"><span class="t">${t}</span><span class="s">${s}</span></span>${icon("chev")}</a>`)}</div>`
    : html`<p class="muted" style="margin:0">Nothing new for this role yet.</p>`);
};

/** First screen of a demo: the guided start the website asked for, or the question. Once per demo. */
let demoStartChecked = false;
function demoStartCheck() {
  if (demoStartChecked || SANDBOX !== "demo" || !S.church() || !S.membership()) return;
  demoStartChecked = true;
  // The kids ministry and Sunday worship walk-throughs (#kidsdemo, #boothdemo) keep their own screens and cards.
  const tour = /^#(kids|booth)demo/.test(DEMO_START_HASH) || /^#(kids|booth)demo/.test(location.hash);
  if (DEMO_START_ASKED) { demoStartAs(DEMO_START_ASKED, tour); return; }
  if (!S.state.demoStart && !tour && !$("#scrim")) demoStartSheet(true);
}
{
  const after = sandboxAfterRender;
  sandboxAfterRender = (head) => { after(head); try { demoStartCheck(); } catch (e) { console.error(e); } };
}
