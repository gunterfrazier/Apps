// ---------- Sample data for game night, the booth, the desktop and the office, in Riverside Community Church ----------
// Added to buildSeed after the showcase samples, in the demo and training only (the preview and the tests keep the plain
// sample church), so they open with these already showing something:
//   Booth mode on, with cues on the parts of Sunday's service (they rehearse until someone arms them);
//   the screens a booth drives (projector, side TVs in the words-only look, stage display, livestream overlay) and three
//     shared workstations, so the screen wall has a tile for each;
//   name-and-PIN sign-in set up for the office staff;
//   offering batches at every step: one waiting for its second count, one ready to deposit, the rest deposited;
//   a shared builder layout, the default for pastors;
//   game night: the church's own questions drafted from Sunday's sermon, a family game night planned with its quiz
//     prepared and one question flagged, and a sermon-review game from the church's own set.
// Raise SEED_VERSION (13-seed-showcase.js) when this changes.

{
  const latestSeed = buildSeed;
  buildSeed = function () {
    const st = latestSeed();
    if (SANDBOX) try { withZone(SEED_TZ, () => addLatestSamples(st)); } catch (e) { console.error("Sample data for game night and the booth wasn't added", e); }
    if (SANDBOX) try { withZone(SEED_TZ, () => addDesignSamples(st)); } catch (e) { console.error("Sample graphics, tag links and the open incident weren't added", e); }
    return st;
  };
}

function addLatestSamples(st) {
  const R = "riverside", c = st.churches[R];
  if (!c) return;
  const MAIN = "riverside-main", now = Date.now();
  const ago = (d, h = 0) => new Date(now - d * DAY - h * 3600e3).toISOString();
  const name = (u) => st.users[u]?.name || "Someone";
  const here = (k) => (st[k] ||= []);

  // ----- Booth mode, and cues on Sunday's service -----
  c.labs = { ...(c.labs || {}), booth: true };
  const plan = st.services.find((p) => p.id === "riverside-svc-1");
  if (plan) {
    const cue = (title, cues) => { const s = plan.segments.find((x) => x.title === title); if (s) s.cues = cues; };
    cue("Welcome", [{ t: "scene", name: "Wide shot" }, { t: "record", on: true }]);
    cue("Blessed Assurance", [{ t: "scene", name: "Worship" }]);
    cue("Scripture reading", [{ t: "scene", name: "Pulpit" }]);
    cue("Sermon: The true vine", [{ t: "scene", name: "Pulpit" }, { t: "message", text: "Sermon is 32 minutes" }]);
    cue("Communion", [{ t: "scene", name: "Wide shot" }, { t: "message", text: "Communion: play softly" }]);
    cue("Benediction", [{ t: "scene", name: "Wide shot" }, { t: "record", on: false }]);
  }

  // ----- The booth's screens and the shared computers, so the screen wall has something on it -----
  const dev = (id, devName, type, settings, hoursAgo) => ({ id, churchId: R, name: devName, type, locationId: MAIN, settings: { exitPin: "", ...settings }, status: "paired",
    code: "", codeExpires: null, deviceUser: `sample-${id}`, lastSeen: ago(0, hoursAgo), at: ago(30) });
  const devices = here("devices"), have = new Set(devices.map((d) => d.id));
  [
    dev("dev-projector", "Sanctuary projector", "display", { look: "full", idlePlaylistId: "sign-lobby" }, 0.02),
    dev("dev-side", "Side TVs", "display", { look: "words" }, 0.02),
    dev("dev-stage", "Stage display", "stage", {}, 0.03),
    dev("dev-stream", "Livestream overlay", "overlay", {}, 0.5),
    dev("dev-office", "Church office computer", "workstation", {}, 0.1),
    dev("dev-security", "Security desk", "workstation", {}, 2),
    dev("dev-counting", "Counting room", "workstation", {}, 26),
  ].forEach((d) => { if (!have.has(d.id)) devices.push(d); });

  // ----- Workstation PINs for the office staff (demo only: on a real church they're kept on the server) -----
  st.wsPins = { ...(st.wsPins || {}), [R]: Object.fromEntries(["u-dana", "u-teresa", "u-marcus"].map((u, i) => [u, { pin: "246810", enabled: true, at: ago(20 - i * 3) }])) };

  // ----- Offering count: batches at every step -----
  const batch = (n) => (st.batches || []).find((b) => b.id === `${R}-batch-${n}`);
  const tally = { b100: 2, b20: 2, b5: 1, b1: 1 };   // the cash in each sample batch: $246
  const b1 = batch(1), b2 = batch(2);
  if (b1) Object.assign(b1, { status: "counted", tally, countedBy: "u-dana", counter2: "", depositRef: "", notes: "Counted after the 11:00. Waiting for a second counter." });
  [3, 4].forEach((n) => { const b = batch(n); if (b) b.depositRef = `DEP-${2206 - n}`; });   // older deposits, lower numbers
  if (b2) Object.assign(b2, { status: "verified", tally, countedBy: "u-dana", verifiedBy: "u-teresa", depositRef: "", notes: "Verified. Ready for Monday's deposit." });

  // ----- A shared builder layout, the default for pastors on a computer -----
  const layout = { id: "clay-sunday-prep", name: "Sunday prep", desc: "Outline, a wide Study pane and the slides", closed: { outline: false, study: false, strip: false }, w: { outline: 250, study: 480 }, tab: "passage" };
  c.deskLayouts = { list: [...(c.deskLayouts?.list || []).filter((l) => l.id !== layout.id), layout], roles: { ...(c.deskLayouts?.roles || {}), pastor: layout.id } };

  // ----- Game night: the church's own questions, drafted from Sunday's sermon -----
  const SET = "The true vine";
  const qs = here("gameQuestions");
  const q = (id, rec, lvl = "m") => qs.push({ id: `${R}-gq-${id}`, churchId: R, set: SET, by: "u-dana", at: ago(2), ...(rec.game === "board" ? {} : { lvl }), ...rec });
  q("vine", { game: "quiz", q: "In John 15, what does Jesus call himself?", right: "The true vine", wrong: ["The good shepherd", "The bread of life", "The light of the world"], ref: "John 15:1" }, "e");
  q("gardener", { game: "quiz", q: "Who is the gardener in John 15?", right: "The Father", wrong: ["Peter", "The disciples", "Moses"], ref: "John 15:1" }, "e");
  q("prune", { game: "quiz", q: "What does the gardener do to branches that bear fruit?", right: "Prunes them", wrong: ["Cuts them off", "Burns them", "Leaves them alone"], ref: "John 15:2" });
  q("apart", { game: "quiz", q: "Finish the verse: \"Apart from me you can do ...\"", right: "Nothing", wrong: ["Little", "Great things", "All things"], ref: "John 15:5" });
  q("abide", { game: "quiz", q: "What does Jesus ask the branches to do?", right: "Remain in him", wrong: ["Grow taller", "Find new soil", "Wait for spring"], ref: "John 15:4" }, "e");
  q("glory", { game: "quiz", q: "How is the Father glorified, according to John 15:8?", right: "When we bear much fruit", wrong: ["When we pray long prayers", "When we build a temple", "When we keep the Sabbath"], ref: "John 15:8" }, "h");
  q("branch", { game: "scramble", word: "BRANCH", hint: "What we are, if Jesus is the vine", ref: "John 15:5" }, "k");
  q("fake-fruit", { game: "fake", q: "Jesus said a branch that remains in him will bear ____.", answer: "much fruit", ref: "John 15:5" });
  q("order-supper", { game: "order", title: "The night before the cross", events: [{ t: "Jesus washes the disciples' feet", ref: "John 13:5" }, { t: "Jesus says, \"I am the true vine\"", ref: "John 15:1" },
    { t: "Jesus prays for his followers", ref: "John 17:20" }, { t: "Jesus is arrested in the garden", ref: "John 18:12" }] });

  // ----- Game night plans -----
  const nights = here("gameNights");
  let friday = isoAdd(isoWeekStart(today()), 5);
  if (friday <= today()) friday = isoAdd(friday, 7);
  const game = (id, kind, rounds, source = "both", extra = {}) => ({ id: `${R}-gg-${id}`, kind, rounds, level: "", source, ...extra });
  nights.push(
    { id: `${R}-night-family`, churchId: R, title: "Fall family game night", date: friday, time: "18:30", level: "easy", teams: 2,
      about: "Pizza in the fellowship hall at 6. Kids and grown-ups on the same teams.",
      games: [game("fam-quiz", "quiz", 5, "builtin", { prepPending: true }), game("fam-scramble", "scramble", 3), game("fam-who", "who", 3), game("fam-board", "board", 5)],
      by: "u-linda", at: ago(5), updated: ago(1) },
    { id: `${R}-night-vine`, churchId: R, title: "Sermon review: The true vine", date: isoAdd(friday, 5), time: "19:00", level: "mixed", teams: 0,
      about: "Wednesday night, after the meal. Questions from Sunday's sermon.",
      games: [game("vine-quiz", "quiz", 5, `set:${SET}`), game("vine-fake", "fake", 3), game("vine-order", "order", 3)],
      by: "u-dana", at: ago(2), updated: ago(2) },
  );
}

/** The demo family night's quiz is prepared once the app has loaded: picked from the built-in questions, all but one
 * approved, and one flagged for rewording, so the review screen shows each step. */
function preparePendingGameNights() {
  const plans = (S.state?.gameNights || []).filter((p) => p.games?.some((g) => g.prepPending));
  if (!plans.length || typeof gpPrepare !== "function") return;
  for (const p of plans) for (const g of p.games.filter((x) => x.prepPending)) {
    delete g.prepPending;
    try {
      g.items = gpPrepare(p, g);
      g.items.forEach((it, i) => { it.ok = i !== 2; if (i === 2) it.flag = { what: "reword", note: "Make this one shorter so the kids can read it in time.", part: 0 }; });
    } catch { g.items = []; }
  }
  S.save();
}
setTimeout(() => { try { preparePendingGameNights(); } catch { /* keep the plan without prepared questions */ } }, 0);

/**
 * More demo and training samples: saved graphics (a Sunday invite, series art and an event promo), NFC tag links with
 * taps counted, and one security incident still open for the security desk. The sample screens that were on when the
 * sample was made are marked to keep checking in while the demo is open (sandboxHeartbeat), so the screen wall shows
 * them online after its five-minute window.
 */
function addDesignSamples(st) {
  const R = "riverside", c = st.churches[R];
  if (!c) return;
  addLastYear(st);
  addSampleCameras(st);
  const now = Date.now(), ago = (d, h = 0) => new Date(now - d * DAY - h * 3600e3).toISOString();
  const here = (k) => (st[k] ||= []);
  const web = c.handle ? `ourfaithfulchurch.com/${c.handle}` : c.name;

  // ----- Saved graphics -----
  const ev = st.events.filter((e) => e.churchId === R && e.start > new Date().toISOString() && e.image).sort((a, b) => a.start.localeCompare(b.start))[0];
  const gfx = (id, o) => ({ id: `${R}-gfx-${id}`, churchId: R, format: "post", layout: "center", theme: "brand", color: c.color, font: "jakarta", photo: "", dim: 45, logo: !!c.logo,
    ornament: "none", qr: "", kicker: "", headline: "", body: "", details: "", footer: web, source: null, by: "u-mark", updatedAt: ago(2), ...o });
  here("graphics").push(
    gfx("sunday", { title: "Sunday invite", kicker: c.name, headline: "Join us this Sunday", details: "Sundays 9 AM and 11 AM\n2100 Riverbend Rd, Marietta, GA", qr: `page-${R}`, ornament: "sparkle", photo: "demo/campus-cross.jpg", updatedAt: ago(1) }),
    gfx("series", { title: "Abide", format: "slide", layout: "split", font: "fraunces", theme: "night", photo: "demo/hands-on-bible.jpg", kicker: "A sermon series in John 15", headline: "Abide", details: "Sundays at 9 and 11", logo: false, source: { kind: "series", id: "Abide" }, updatedAt: ago(3) }),
    ...(ev ? [gfx("event", { title: ev.title, format: "portrait", layout: "band", photo: ev.image, kicker: ev.category || "You're invited", headline: ev.title, details: `${fmtDay(ev.start)}, ${fmtTime(ev.start)}`,
      qr: ev.signup ? `register-event-${ev.id}` : `event-${ev.id}`, source: { kind: "event", id: ev.id }, updatedAt: ago(0, 5) })] : []));

  // ----- NFC tag links, with taps counted -----
  const tag = (code, label, target, taps) => ({ id: `${R}-tag-${code}`, churchId: R, code: `riverside-${code}`, label, target, paused: false, taps, by: "u-dana", createdAt: ago(21) });
  here("tagLinks").push(tag("give", "Giving table", `give-${R}`, 214), tag("welcome", "Welcome desk: connect card", `page-${R}`, 96),
    tag("kids", "Kids check-in", `checkin-${R}`, 151), tag("events", "Lobby events board", `events-${R}`, 38));

  // ----- One incident still open on the security desk (yesterday morning) -----
  here("securityIncidents").push({ id: `${R}-inc-car`, churchId: R, kind: "MEMBER_ALERT", category: "Suspicious activity", rawCategory: "suspicious", suggestedLevel: 1, severity: "medium", by: "u-daniel",
    reporterName: st.users["u-daniel"]?.name || "", reporterPhone: "", room: "East parking lot", details: "Car idling by the east lot gate for 20 minutes with the engine running. Watching it on camera 4; not approaching yet.",
    gps: null, mapUrl: "", status: "open", at: fromIsoDay(isoDay(ago(1)), "10:40").toISOString() });

  // ----- Sample screens that are on keep checking in -----
  for (const d of st.devices || []) if (d.churchId === R && String(d.deviceUser || "").startsWith("sample-") && d.lastSeen && now - new Date(d.lastSeen) < 3600e3) d.settings = { ...d.settings, sampleLive: true };
}

/** In the demo and training, the sample screens that were on keep checking in, so the screen wall shows them online. */
function sandboxHeartbeat() {
  if (typeof SANDBOX === "undefined" || !SANDBOX || !S.state?.devices) return;
  const t = new Date().toISOString();
  for (const d of S.state.devices) if (d.settings?.sampleLive) d.lastSeen = t;
}

/** Riverside's history reaches a full year back past the last 8 weeks and 6 months, so the dashboard's "Last year" comparison has both sides. */
function addLastYear(st) {
  const att = (st.attendance ||= []), gifts = (st.gifts ||= []);
  if (att.some((a) => a.id?.startsWith("riverside-ly-"))) return;
  const t = today(), sunday = (w) => isoAdd(t, -(isoDow(t) || 7) - 7 * (w - 1)), rnd = (n) => { const x = Math.sin(n * 91.7 + 12.3) * 43758.5453; return x - Math.floor(x); };
  const sizes = { "riverside-main@09:00": [150, 34, 70], "riverside-main@11:00": [205, 46, 95], "riverside-east@10:00": [72, 18, 0] };
  for (let w = 53; w <= 64; w++) Object.entries(sizes).forEach(([k, [a, kd, o]], j) => {
    const [locationId, time] = k.split("@"), date = sunday(w), r = (n) => 0.86 + 0.16 * rnd(w * 17 + j * 5 + n);
    if (att.some((x) => x.serviceKey === `${date}T${time}@${locationId}`)) return;
    att.push({ id: `riverside-ly-${w}-${j}`, churchId: "riverside", serviceKey: `${date}T${time}@${locationId}`, date, time, locationId,
      adults: Math.round(a * 0.9 * r(1)), kids: Math.round(kd * 0.9 * r(2)), online: Math.round(o * 0.8 * r(3)), by: "sample" });
  });
  // Gifts from a year and a half ago, following the same givers' pattern a little lower.
  const now = Date.now(), cut = (d) => now - d * DAY;
  gifts.filter((g) => g.churchId === "riverside" && /^riverside-hist/.test(g.id) && Date.parse(g.at) < cut(190) && Date.parse(g.at) > cut(380)).forEach((g, i) => {
    gifts.push({ ...g, id: `riverside-ly-${g.id}`, at: new Date(Date.parse(g.at) - 185 * DAY).toISOString(), amount: Math.max(10, Math.round((g.amount * (0.7 + 0.2 * rnd(i))) / 5) * 5) });
  });
}

/** Sample cameras for the demo's Security Command: pictures that refresh, as a church's snapshot addresses would. */
function addSampleCameras(st) {
  const cams = (st.securityCameras ||= []);
  if (cams.some((x) => x.churchId === "riverside")) return;
  [["Front entrance", "Camera 1, main doors", "demo/cam-front-entrance.jpg"], ["Side entrance", "Camera 2, east walkway", "demo/cam-side-entrance.jpg"],
    ["Main lobby", "Camera 5, check-in kiosks", "demo/cam-main-lobby.jpg"], ["Cafe and lounge", "Camera 6", "demo/cam-cafe-lounge.jpg"],
    ["Education hall", "Camera 4, kids wing", "demo/cam-education-hall.jpg"], ["Sanctuary", "Camera 7, from the booth", "demo/cam-sanctuary.jpg"]]
    .forEach(([name, area, url], i) => cams.push({ id: `riverside-cam-${i + 1}`, churchId: "riverside", name, area, url, kind: "snapshot", every: 5, order: i, by: "u-dana", updatedAt: new Date().toISOString() }));
}
