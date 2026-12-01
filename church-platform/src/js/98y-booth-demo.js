// ---------- Sunday worship demo: plan a service and run it from the booth ----------
// The website's demo chooser, Sunday Worship, opens app/?demo&start=booth#boothdemo. Like the kids demo (98x-kids-demo.js),
// each step sets the demo church up, opens the real screen, and puts a card at the top: what this is, what to try,
// and the next step. Only in the demo or training sandbox, or the preview. #boothdemo-plan, -setlist, -booth, -stage
// and -screens open one step.

const BOOTH_TOUR_KEY = "our-faithful-booth-tour";
const BOOTH_STEPS = [
  ["plan", "The service plan", "list", "Every part of Sunday in order, with its minutes: songs, Scripture, the sermon and the response, and who's serving."],
  ["setlist", "The band's set list", "music", "The songs with their keys and arrangements, the way the worship team sees them on a tablet."],
  ["booth", "The booth", "screen", "Preview, Program and Take, like a video switcher: cue what goes up next, then send it to the room."],
  ["stage", "The stage display", "people", "What the band and the speaker see: the current and next slide, a timer, and messages from the booth."],
  ["screens", "Every screen at once", "layers", "The screen wall: each audience, stage, room and signage screen in the building, live, and whether it's online."],
];
const boothTourStep = () => { try { return sessionStorage.getItem(BOOTH_TOUR_KEY) || ""; } catch { return ""; } };
const boothTourSet = (step) => { try { if (step) sessionStorage.setItem(BOOTH_TOUR_KEY, step); else sessionStorage.removeItem(BOOTH_TOUR_KEY); } catch { /* storage off */ } };
/** This Sunday's plan at the main campus: the one every step opens. */
const boothTourPlan = () => upcomingPlans().find((p) => p.churchId === "riverside" && p.locationId === KIDS_CAMPUS && p.segments?.length) || upcomingPlans().find((p) => p.segments?.length) || null;

function boothTourSetup(step) {
  const st = S.state;
  if (st.churches?.riverside && st.current !== "riverside") { if (!S.isMember("riverside")) S.join("riverside"); S.setCurrent("riverside"); }
  const c = S.church();
  if (c && !c.labs?.booth) c.labs = { ...(c.labs || {}), booth: true };
  if (step === "booth") Object.assign(pres, { mode: "booth", modeChosen: true });
  if (step === "stage") Object.assign(pres, { mode: "stage", modeChosen: true });
  S.save();
}
const boothTourGo = (step, p) => ({ plan: `service-${p.id}`, setlist: `setlist-${p.id}`, booth: `present-service-${p.id}`, stage: `present-service-${p.id}`, screens: "wall" })[step];

Screens.boothdemo = (step = "") => {
  if (!kidsTourOk()) return { redirect: "home" };
  if (BOOTH_STEPS.some(([k]) => k === step)) {
    boothTourSetup(step);
    const p = boothTourPlan();
    if (!p) return { redirect: "services" };
    boothTourSet(step);
    // Opening the presenter again resets it, so the booth and stage steps start on the plan's first slide.
    if (step === "booth" || step === "stage") pres.key = "";
    return { redirect: boothTourGo(step, p) };
  }
  boothTourSet("");
  return {
    title: "Sunday worship demo", back: "home",
    body: html`<p class="muted" style="margin-top:14px">A Sunday morning in the booth at Riverside, the sample church, from the plan to the screens. Each step opens the real screen with a note on what to try. Nothing here is real. The booth works best on a computer.</p>
      <ol class="kt-steps">${BOOTH_STEPS.map(([k, t, ic, about]) => html`<li><a class="panel kt-step" href="#boothdemo-${k}"><span class="lead-ic">${icon(ic)}</span><span class="body"><b>${t}</b><span class="s">${about}</span></span>${icon("chev")}</a></li>`)}</ol>
      <div class="btns"><a class="btn" href="#boothdemo-plan">Start</a></div>`,
  };
};

function boothTourCardHtml(step) {
  const i = BOOTH_STEPS.findIndex(([k]) => k === step), next = BOOTH_STEPS[i + 1];
  const nav = html`<div class="kt-nav"><span class="kt-count">Step ${i + 1} of ${BOOTH_STEPS.length}</span>
    ${next ? html`<a class="btn sm" href="#boothdemo-${next[0]}">Next: ${next[1]}</a>` : html`<a class="btn sm" href="#boothdemo">All the steps</a>`}
    <button type="button" class="btn ghost sm" data-act="booth-tour-close">Close</button></div>`;
  const say = {
    plan: html`<p><b>The service plan.</b> This Sunday at the main campus, part by part, with the minutes each takes and the total. Drag parts to reorder, open a song to change its arrangement, and see who's serving.</p>`,
    setlist: html`<p><b>The band's set list.</b> Each song with its key, tempo and arrangement, ready on a tablet on the stage. Change a key here and the chords follow.</p>`,
    booth: html`<p><b>The booth.</b> Preview (left) is what goes up next; Program (right) is what the room sees. Press <b>Take</b> or Enter to send it up, click a slide to cue it, and use Black or Logo between parts.${boothDeskOn() ? " The order of service is on the left, the screens and the stage display on the right, and the status along the bottom." : ""}</p>`,
    stage: html`<p><b>The stage display.</b> What the band and the speaker see on the screen facing the stage: the current slide, the next one, the timer for this part, and any message the booth sends ("Repeat the chorus").</p>`,
    screens: html`<p><b>Every screen at once.</b> The screen wall shows what each paired screen in the building is showing right now, and which are online. In a real church this is where the media lead watches the whole campus.</p>`,
  }[step];
  return html`<aside class="kids-tour booth-tour" aria-label="Sunday worship demo">${say}${nav}</aside>`;
}
function boothTourOn(head, tail) {
  const step = boothTourStep();
  if (!step || !kidsTourOk()) return "";
  const p = boothTourPlan(), want = p && boothTourGo(step, p);
  return want && location.hash.slice(1) === want ? step : "";
}
function boothTourCard(head) {
  const route = location.hash.slice(1), dash = route.indexOf("-"), tail = dash < 0 ? "" : route.slice(dash + 1);
  const step = boothTourOn(head, tail); if (!step) return;
  const host = $(".present") || $("#main"); if (!host || host.querySelector(".booth-tour")) return;
  const bar = host.querySelector(".present-bar");
  if (bar) bar.insertAdjacentHTML("afterend", flat(boothTourCardHtml(step))); else host.insertAdjacentHTML("afterbegin", flat(boothTourCardHtml(step)));
}
Actions["booth-tour-close"] = () => { boothTourSet(""); $(".booth-tour")?.remove(); };
{
  const after = sandboxAfterRender;
  sandboxAfterRender = (head) => { after(head); try { boothTourCard(head); } catch (e) { console.error(e); } };
}
