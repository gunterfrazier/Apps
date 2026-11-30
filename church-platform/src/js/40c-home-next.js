// ---------- "For you": the next thing to do, at the top of Home ----------
// On a phone, the things a person most often opens the app for come first when they apply to them: checking their
// kids in near a service, the next time they're serving, and a new message they haven't opened. On a computer, staff
// get the start of their working day here too: a teacher's next class with its lesson and roster, the booth's next
// service, and the office's approvals and follow-up. Each item shows only when it applies; with none, nothing shows.

const SEEN_SERMONS_KEY = "seenSermons";
/** Opening a sermon page marks it seen, so "New message" stops showing for it. */
addEventListener("hashchange", () => {
  const m = /^#sermon-(.+)$/.exec(location.hash);
  if (!m || !S.state) return;
  const seen = (S.state[SEEN_SERMONS_KEY] ||= []);
  if (!seen.includes(m[1])) { seen.push(m[1]); if (seen.length > 50) seen.shift(); S.save(); }
});

/** The person's own next steps: [href, icon, title, detail]. */
function homeNextItems() {
  if (!S.isMember() || thisDevice()) return [];
  const c = S.church(), out = [], now = Date.now();
  // Kids check-in: from two hours before a service until it ends, for a household with kids.
  const svc = upcomingServices(c, 1)[0];
  const myKids = (S.me().household || []).filter((p) => p.kind === "child");
  if (S.on("checkin") && myKids.length && svc && (svc.live || svc.start - now < 2 * 3600e3)) {
    out.push(["#checkin", "kid", `Check in ${myKids.length === 1 ? myKids[0].name.split(" ")[0] : "your kids"}`,
      `${svc.label || "Service"} ${svc.live ? "has started" : `starts at ${fmtTime(svc.start, svc.z)}`}${multiCampus() && svc.location ? `, ${svc.location.name}` : ""}`]);
  }
  // Serving in the next week (a request still waiting has its own alert on Home).
  if (S.on("volunteers") && typeof myAssignments === "function") {
    const soon = isoDay(new Date(now + 7 * DAY));
    const next = myAssignments().find(([p, a]) => a.status === "accepted" && p.date <= soon);
    if (next) out.push(["#serving", "hand", `You're serving: ${next[1].position}`, planLabel(next[0])]);
  }
  // A message posted in the last week that this person hasn't opened.
  const latest = S.on("sermons") && typeof sermonsSorted === "function" && sermonsSorted()[0];
  if (latest && !(S.state[SEEN_SERMONS_KEY] || []).includes(latest.id) && latest.date && now - new Date(latest.date).getTime() < 7 * DAY) {
    out.push([`#sermon-${latest.id}`, "play", `New message: ${latest.title}`, [latest.speaker, latest.passage].filter(Boolean).join(" · ")]);
  }
  return out;
}

/** A staff member's starting points on a computer: [href, icon, title, detail]. */
function deskStartItems() {
  if (!S.isMember() || thisDevice() || typeof isDesktop !== "function" || !isDesktop()) return [];
  const out = [], me = S.me().id;
  // Teachers: the next class they teach, with its next lesson and the roster.
  const classes = S.visible("gatherings", { ignoreCampus: true }).filter((g) => g.type === "class" && g.leaders.includes(me))
    .map((g) => [g, nextMeeting(g)]).filter(([, n]) => n).sort((a, b) => a[1] - b[1]);
  if (classes.length && S.can("teach.classes")) {
    const [g, when] = classes[0], day = isoDay(when);
    const lesson = S.list("docs").filter((d) => d.kind === "lesson" && d.gatheringId === g.id && (!d.date || d.date >= isoDay(new Date()))).sort((a, b) => (a.date || "9").localeCompare(b.date || "9"))[0];
    out.push(lesson ? [`#build-${lesson.id}`, "door", `Next lesson: ${lesson.title}`, `${g.name}, ${fmtWhen(when)}${lesson.date && lesson.date !== day ? ` (lesson dated ${fmtShort(fromIsoDay(lesson.date))})` : ""}`]
      : ["#docs-lesson", "door", `Plan the lesson for ${g.name}`, `${fmtWhen(when)}. No lesson yet`]);
    out.push([`#gathering-${g.id}`, "people", `${g.name} roster`, plural(gCount(g), "person", "people")]);
  }
  // The booth: the next service plan to run.
  if (S.can("present") && S.on("presentations") && typeof upcomingPlans === "function") {
    const p = upcomingPlans()[0];
    if (p) {
      out.push([`#service-${p.id}`, "screen", `Next service: ${p.title}`, planLabel(p)]);
      // The screens for that service (51d-booth-desk.js): how many are online, and a warning when one isn't.
      const { list, on } = boothScreens(`service-${p.id}`);
      if (list.length) out.push(["#wall", on.length < list.length ? "info" : "screen", on.length < list.length ? `${plural(list.length - on.length, "screen")} offline` : `Screens: all ${list.length} online`,
        on.length < list.length ? listJoin(list.filter((d) => !on.includes(d)).map((d) => d.name)) : "Screen wall"]);
    }
  }
  // The office: what's waiting for approval, and new people not reached yet.
  if (hasAdminTools()) {
    const w = typeof waitingRequests === "function" ? waitingRequests() : null;
    const n = w ? w.rooms.length + w.volunteers.length + w.groups.length : 0;
    if (n) out.push(["#admin-approvals", "check", plural(n, "request waiting for approval", "requests waiting for approval"), "Rooms, teams, classes and groups"]);
    if (S.can("manage.followup")) {
      const f = S.list("followups").filter((x) => x.status === "new").length;
      if (f) out.push(["#followup", "inbox", plural(f, "new person not reached yet", "new people not reached yet"), "Follow-up"]);
    }
    if (!out.length || out.every(([h]) => !/approvals|followup/.test(h))) out.push(["#dashboard", "layers", "Dashboard", "Nothing waiting for approval"]);
  }
  return out;
}

/** The "For you" section: staff starting points on a computer first, then the person's own next steps. */
function homeNext() {
  const desk = deskStartItems(), mine = homeNextItems();
  if (!desk.length && !mine.length) return "";
  const row = ([href, ic, t, s]) => html`<a class="row" href="${href}"><span class="lead-ic">${icon(ic)}</span><span class="body"><span class="t">${t}</span>${s ? html`<span class="s">${s}</span>` : ""}</span>${icon("chev")}</a>`;
  return html`<section class="sec home-next" aria-labelledby="home-next-h"><div class="sec-head"><h2 id="home-next-h">${desk.length ? "Your day" : "For you"}</h2></div>
    <div class="rows">${desk.map(row)}${mine.map(row)}</div></section>`;
}

// ---------- Installing waits until after the first thing someone came to do ----------
// Someone who opens a church's link (an event, a class, check-in) lands on that page in the browser and does it there.
// Only afterwards does Home suggest adding the app to the Home Screen, once, until they install it or say no.
const INSTALL_AFTER_FORMS = new Set(["event-register", "g-register", "give-confirm", "prayer-new", "connect-card"]);
const INSTALL_AFTER_ACTS = new Set(["join-church", "parent-checkin"]);
const noteTaskDone = () => { if (S.state && !S.state.taskDone) { S.state.taskDone = new Date().toISOString(); S.save(); } };
document.addEventListener("submit", (e) => { const f = e.target.closest?.("form[data-form]"); if (f && INSTALL_AFTER_FORMS.has(f.dataset.form)) setTimeout(noteTaskDone, 0); }, true);
document.addEventListener("click", (e) => { const el = e.target.closest?.("[data-act]"); if (el && INSTALL_AFTER_ACTS.has(el.dataset.act)) setTimeout(noteTaskDone, 0); }, true);

function installNudge() {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (standalone || SANDBOX || thisDevice() || !S.state.taskDone || S.state.installNudgeOff || (typeof isDesktop === "function" && isDesktop())) return "";
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!ios && !installPrompt) return "";
  return html`<div class="panel install-nudge"><p style="margin-top:0"><b>Keep ${S.church()?.name || PLATFORM.name} on your Home Screen</b><br>
      <span class="muted">${ios ? "In Safari, tap Share, then Add to Home Screen. It opens like any other app." : "It opens full screen, like any other app."}</span></p>
    <div class="btns">${!ios ? html`<button class="btn sm" data-act="install">${icon("download")}Install app</button>` : ""}<button class="btn ghost sm" data-act="install-nudge-off">Not now</button></div></div>`;
}
Actions["install-nudge-off"] = () => { S.state.installNudgeOff = true; S.save(); render(); };
