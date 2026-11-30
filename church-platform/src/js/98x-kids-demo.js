// ---------- Kids ministry demo: a guided walk through a Sunday morning for kids ----------
// The website links here: app/?demo#kidsdemo (the overview) and #kidsdemo-lesson, -kiosk, -pickup, -parents, -reunify (one step).
// Each step sets the demo church up so there is something to see, opens the real screen, and puts a short card at the
// top of it: what this is, what to try, and the next step. Only in the demo or training sandbox, or the preview, where
// nothing is real. The card goes away when you close it or leave the steps' screens.

const KIDS_TOUR_KEY = "our-faithful-kids-tour";
const KIDS_LESSON = "riverside-doc-story", KIDS_CAMPUS = "riverside-main";
const KIDS_STEPS = [
  ["lesson", "Sunday school lesson", "book", "A teacher's lesson for the Elementary class, built from a Bible story, shown on the classroom screen, with a page that goes home to parents."],
  ["kiosk", "Check-in kiosk", "kid", "Families check themselves in on a tablet at the kids area. Name tags print with allergies, and the parent keeps a pickup code."],
  ["pickup", "Check-out", "check", "At pickup, a volunteer types the code from the parent's tag and releases each child only to someone on the family's list."],
  ["parents", "Parent portal", "people", "On their own phone, parents see that their kids are checked in, the pickup code, each class and teacher, and what their class is learning."],
  ["reunify", "If there's an emergency", "shield", "Security Command uses the same check-in: every child still in a room, and a reunification gate that releases each one only with the matching pickup code and ID."],
];
const kidsTourOk = () => !!(SANDBOX || IN_PREVIEW);
const kidsTourStep = () => { try { return sessionStorage.getItem(KIDS_TOUR_KEY) || ""; } catch { return ""; } };
const kidsTourSet = (step) => { try { if (step) sessionStorage.setItem(KIDS_TOUR_KEY, step); else sessionStorage.removeItem(KIDS_TOUR_KEY); } catch { /* storage off */ } };

/** The next service at the main campus: the one the kiosk, the roster and the parent portal all use. */
function kidsTourService() {
  const c = S.church();
  return upcomingServices(c, 12, "all").find((s) => serviceKey(s).endsWith(`@${KIDS_CAMPUS}`)) || upcomingServices(c, 1, "all")[0] || null;
}
/** The demo church, ready to show: Riverside open, the lesson published to parents, and (for the parent portal) a family. */
function kidsTourSetup(step) {
  const st = S.state;
  if (st.churches?.riverside && S.state.current !== "riverside") { if (!S.isMember("riverside")) S.join("riverside"); S.setCurrent("riverside"); }
  const lesson = S.get("docs", KIDS_LESSON);
  if (lesson) Object.assign(lesson, { published: true, shareWithParents: true });
  const svc = kidsTourService(), key = svc && serviceKey(svc);
  if (step === "kiosk" && key) Object.assign(kiosk, { serviceKey: key, size: kiosk.size || "4x2", pin: "", step: "find", q: "", family: null, picked: [], records: [] });
  // Reunification: some children still in class (the Bell family), so the gate has someone to release.
  if (step === "reunify" && key && !S.list("checkins").some((x) => x.serviceKey === key && !x.out && x.by !== S.me().id)) {
    checkInKids(familyOf("u-marcus").filter((p) => p.kind === "child").map((p) => p.id), key, "u-marcus", "kiosk");
  }
  if (step === "pickup" && key) {
    // Someone to pick up: whoever was just checked in at the kiosk, or the Bell family.
    if (!S.list("checkins").some((x) => x.serviceKey === key && !x.out && x.by !== S.me().id)) checkInKids(familyOf("u-marcus").filter((p) => p.kind === "child").map((p) => p.id), key, "u-marcus", "kiosk");
    rosterService = key;
  }
  if (step === "parents") {
    const me = S.me();
    me.household ||= [];
    if (!me.household.some((p) => p.kind === "child")) {
      const born = (y, m) => isoDay(new Date(new Date().getFullYear() - y, m, 10));
      me.household.push({ id: uid(), name: "Lily", kind: "child", birth: born(7, 0), allergies: "", notes: "" },
        { id: uid(), name: "Micah", kind: "child", birth: born(4, 1), allergies: "Dairy", notes: "" });
    }
    // Each child in the class for their age, and the oldest checked in for this Sunday.
    me.household.filter((p) => p.kind === "child").forEach((k) => {
      const age = ageFrom(k.birth), g = S.list("gatherings").find((x) => x.type === "class" && x.ageMin != null && age >= x.ageMin && age <= x.ageMax && (x.locationId || KIDS_CAMPUS) === KIDS_CAMPUS && /9:00/.test(x.name));
      if (g && !g.members.some((m) => m.childId === k.id)) g.members.push({ id: uid(), userId: me.id, childId: k.id, name: k.name, status: "in", at: new Date().toISOString() });
    });
    const first = me.household.find((p) => p.kind === "child");
    if (key && first && !S.list("checkins").some((x) => x.serviceKey === key && x.by === me.id && !x.out)) checkInKids([first.id], key, me.id, "kiosk");
  }
  S.save();
}
const KIDS_GO = { lesson: `build-${KIDS_LESSON}`, kiosk: "kiosk", pickup: "admin-checkin", parents: "parents", reunify: "security-reunify" };

Screens.kidsdemo = (step = "") => {
  if (!kidsTourOk()) return { redirect: "home" };
  if (KIDS_GO[step]) { kidsTourSetup(step); kidsTourSet(step); return { redirect: KIDS_GO[step] }; }
  kidsTourSet("");
  return {
    title: "Kids ministry demo", back: "home",
    body: html`<p class="muted" style="margin-top:14px">A Sunday morning for kids at Riverside, the sample church, from the lesson to the drive home. Each step opens the real screen with a note on what to try. Nothing here is real, and Reset puts it all back.</p>
      <ol class="kt-steps">${KIDS_STEPS.map(([k, t, ic, about]) => html`<li><a class="panel kt-step" href="#kidsdemo-${k}"><span class="lead-ic">${icon(ic)}</span><span class="body"><b>${t}</b><span class="s">${about}</span></span>${icon("chev")}</a></li>`)}</ol>`,
  };
};

/** What the card says on each step's screens. */
function kidsTourCardHtml(step, head, tail) {
  const i = KIDS_STEPS.findIndex(([k]) => k === step), next = KIDS_STEPS[i + 1];
  const nav = html`<div class="kt-nav"><span class="kt-count">Step ${i + 1} of ${KIDS_STEPS.length}</span>
    ${next ? html`<a class="btn sm" href="#kidsdemo-${next[0]}">Next: ${next[1]}</a>` : html`<a class="btn sm" href="#kidsdemo">All the steps</a>`}
    <button type="button" class="btn ghost sm" data-act="kids-tour-close">Close</button></div>`;
  let say = "";
  if (step === "lesson") {
    say = head === "familypage" ? html`<p><b>What goes home.</b> Parents get this page in their parent portal: what the class learned, questions to ask at dinner, a project and something to print. The teacher decides what's on it.</p>`
      : html`<p><b>A Sunday school lesson.</b> This is "The lost sheep" for the Elementary class, started from the Family Library story: a timed plan with the story, questions, a craft and a game. The teacher can change any part.</p>
        <div class="btns"><a class="btn ghost sm" href="#present-doc-${KIDS_LESSON}">Show it on the classroom screen</a><a class="btn ghost sm" href="#familypage-${KIDS_LESSON}">See what goes home</a></div>`;
  } else if (step === "kiosk") {
    say = kiosk.step === "done" ? html`<p><b>Checked in.</b> These are the name tags: one for each child with their room and any allergy, and a pickup tag the parent keeps. In a church they print to the label printer. Remember the code for the next step.</p>`
      : kiosk.step === "kids" ? html`<p><b>Who's here today?</b> Each child shows their room. Tap to choose, then Check in.</p>`
      : html`<p><b>The check-in kiosk.</b> Type <b>0142</b> on the keypad (the Bell family's phone number) or search <b>Alvarez</b>, then pick the family. First time here? Check in as a guest.</p>`;
  } else if (step === "pickup") {
    const key = rosterService, here = S.list("checkins").filter((x) => x.serviceKey === key && !x.out && x.by !== S.me().id);
    const fam = here.length ? here.filter((x) => x.by === here[here.length - 1].by) : [];
    say = fam.length ? html`<p><b>Pickup.</b> ${listJoin(fam.map((x) => firstName(x.childName)))} ${fam.length > 1 ? "are" : "is"} in class. Type <b>${fam[0].code}</b>, the code on the parent's tag, under Check out with a pickup code, then tap who's picking up.</p>`
      : html`<p><b>Everyone's been picked up.</b> Each child was released to someone on their family's list, and the roster shows who and when.</p>`;
  } else if (step === "reunify") {
    say = html`<p><b>Reunification.</b> If the building has to be cleared, the safety team sees every child still checked in, by room, from the same check-in records. At the family gate each child is released only to someone on their list, with the code from their tag and an ID, and every release is logged. In a real church, only the people given Security Command see this.</p>`;
  } else if (step === "parents") {
    say = html`<p><b>The parent portal.</b> On their own phone, a parent sees who's checked in and the pickup code, each class with its teacher and room, and what the class is learning. Try Check out, or open the lesson.</p>`;
  }
  return html`<aside class="kids-tour" aria-label="Kids ministry demo">${say}${nav}</aside>`;
}
/** Which step a screen belongs to, so the card shows there and nowhere else. */
function kidsTourOn(head, tail) {
  const step = kidsTourStep();
  if (!step || !kidsTourOk()) return "";
  const ok = { reunify: head === "security" && tail === "reunify", lesson: (head === "build" || head === "familypage") && tail === KIDS_LESSON, kiosk: head === "kiosk", pickup: head === "admin" && tail === "checkin" || head === "admin-checkin", parents: head === "parents" || head === "familypage" }[step];
  return ok ? step : "";
}
function kidsTourCard(head) {
  const route = location.hash.slice(1), dash = route.indexOf("-"), tail = dash < 0 ? "" : route.slice(dash + 1);
  const step = kidsTourOn(head, tail); if (!step) return;
  const host = $(".kiosk-main") || $("#main"); if (!host || host.querySelector(".kids-tour")) return;
  host.insertAdjacentHTML("afterbegin", flat(kidsTourCardHtml(step, head, tail)));
}
Actions["kids-tour-close"] = () => { kidsTourSet(""); $(".kids-tour")?.remove(); };
{
  const after = sandboxAfterRender;
  sandboxAfterRender = (head) => { after(head); try { kidsTourCard(head); } catch (e) { console.error(e); } };
}
