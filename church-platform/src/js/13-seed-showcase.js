// ---------- Sample data for the newest features, in Riverside Community Church ----------
// Added to buildSeed after the version 15 samples, so the demo and training open with every recent feature already
// showing something: the church's own look (Appearance) and Home layout, a Sunday school lesson built from a Veritas
// Logos Family Library story, a media library of the church's photos, an audio playlist, and a setup guide partly done.
//
// SEED_VERSION says which sample data a demo or training session was built from. When it goes up, sessions on the
// older sample data start over on the new one (20-store.js), so everyone trying the app sees the latest features.
// Raise it whenever new sample data is added here or in the other seed files.
const SEED_VERSION = 24;

/**
 * What's new, for the card on Home in the demo and training. Newest first. Each row says who may open it (the same
 * check its screen makes), so people only see what their role and privileges let them use.
 */
const WHATS_NEW = [
  ["desktop", "screen", "Made for computers too", "A sidebar, wide pages, Ctrl+K search and keyboard shortcuts", "guide-computer", () => true],
  ["games", "game", "Game night", "Bible party games on the big screen, played on everyone's phone", "games", () => S.on("games") && S.can("host.games")],
  ["booth", "screen", "Booth mode", "Preview, Program and Take, OBS scenes, cues and a look for each screen", "guide-booth", () => S.can("present")],
  ["wall", "layers", "Screen wall", "What every screen in the building is showing, live", "wall", () => canWall()],
  ["offering", "give", "Offering count", "Two-person counting, verification and deposits", "offering", () => canOffering()],
  ["desk", "shield", "Security desk", "A command desk and a toolbar that floats over the cameras", "guide-security", () => isSecurityMember() || securityAdmin()],
  ["nfc", "nfc", "NFC tags", "Tap-to-open tags for giving, the welcome desk and check-in", "nfc", () => S.can("qr.create")],
  ["graphics", "image", "Graphics", "Social posts, slides and flyers, filled in with your church's details", "graphics", () => canGfx()],
  ["storylesson", "book", "Lessons from Bible stories", "Plan a kids lesson from the Family Library in a few taps", "docs-lesson", () => S.on("storylessons") && S.can("build.lessons")],
  ["appearance", "image", "Your app, your look", "Colors, fonts, Home sections and tabs", "admin-appearance", () => S.can("manage.church")],
  ["medialib", "layers", "Media library", "Free photos, videos and motion backgrounds for slides and screens", "medialib", () => canBuild()],
  ["watch", "play", "Watch and listen", "Past services and your own audio playlist", "live", () => true],
  ["setup", "list", "Setup guide", "A checklist for getting your church ready", "admin-setupguide", () => S.can("manage.church")],
  ["radio", "shield", "Security radio", "Push-to-talk and private messages for the safety team", "security", () => isSecurityMember()],
];
/** The What's new rows this person can open: allowed by their role, and the feature is on for this church. */
const whatsNewFor = () => WHATS_NEW.filter(([, , , , route, can]) => !featureOffFor(route) && can());

{
  const featureSeed = buildSeed;
  buildSeed = function () {
    const st = featureSeed();
    try { withZone(SEED_TZ, () => addShowcase(st)); } catch (e) { console.error("Sample data for the newest features wasn't added", e); }
    try { withZone(SEED_TZ, () => addNewest(st)); } catch (e) { console.error("Sample data for Booth mode, screens, graphics and game night wasn't added", e); }
    st.seedVersion = SEED_VERSION;
    return st;
  };
}

function addShowcase(st) {
  const R = "riverside", c = st.churches[R];
  if (!c) return;
  const now = Date.now(), ago = (d, h = 0) => new Date(now - d * DAY - h * 3600e3).toISOString();
  const here = (k) => (st[k] ||= []);
  const MAIN = "riverside-main";

  // ----- Appearance: the published look, the greeting on Home, and the default tabs -----
  c.theme = { font: "modern", corners: "round", header: "light", canvas: "plain", mode: "auto" };
  const layout = homeLayout(c).map((x) => (x.id === "greeting" ? { ...x, on: true } : x));
  c.homeLayout = [layout.find((x) => x.id === "greeting"), ...layout.filter((x) => x.id !== "greeting")];

  // ----- Your audio playlist: the two newest messages -----
  const recent = st.sermons.filter((s) => s.churchId === R && (s.audioUrl || s.videoUrl)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2);
  st.audioPlaylists = { ...(st.audioPlaylists || {}), [R]: recent.map((s) => s.id) };

  // ----- Media library: photos the church saved, ready for slides, screens and the landing page -----
  const lib = here("mediaLibrary"), demo = (f) => `demo/${f}.jpg`;
  [
    ["worship-crowd", "Worship night", "worship, crowd, music"],
    ["campus-cross", "Campus cross at sunrise", "campus, cross, outdoors"],
    ["hands-on-bible", "Open Bible", "bible, study"],
    ["potluck", "Fellowship meal", "food, fellowship"],
    ["chapel", "The chapel", "building, quiet"],
  ].forEach(([f, title, tags], i) => lib.push({ id: `riverside-media-${f}`, churchId: R, kind: "image", url: demo(f), thumb: demo(f), title, tags,
    credit: { name: "Riverside Community Church", source: "Our photos", license: "" }, sourceId: "", by: "u-marcus", at: ago(12 - i) }));

  // ----- A Sunday school lesson from the Family Library. Its blocks are filled from the story when the app loads it. -----
  const elem = st.gatherings.find((g) => g.id === "riverside-elem9");
  if (elem) {
    const next = fromIsoDay(isoAdd(today(), (7 - isoDow(today())) % 7 || 7));
    st.docs.push({ id: "riverside-doc-story", churchId: R, kind: "lesson", title: "The lost sheep", passage: "Luke 15:3-7", topic: "", date: isoDay(next), time: "09:00",
      locationId: MAIN, gatheringId: elem.id, authorId: elem.leaders?.[0] || "u-linda", published: true, shareWithParents: true, resource: "", blocks: [],
      storyId: "lost-sheep", storyPending: { id: "lost-sheep", age: "young", len: 45 }, updated: ago(1) });
    // A second lesson the week after, with the Zacchaeus story pictures behind every slide.
    const after = addDays(next, 7);
    st.docs.push({ id: "riverside-doc-zacchaeus", churchId: R, kind: "lesson", title: "Zacchaeus", passage: "Luke 19:1-10", topic: "", date: isoDay(after), time: "09:00",
      locationId: MAIN, gatheringId: elem.id, authorId: elem.leaders?.[0] || "u-linda", published: false, shareWithParents: true, resource: "", blocks: [], bgStory: "zacchaeus",
      storyId: "zacchaeus", storyPending: { id: "zacchaeus", age: "young", len: 45 }, updated: ago(1) });
    // An unassigned draft (no class, date or time), as if a lesson had been replaced on the calendar.
    st.docs.push({ id: "riverside-doc-draft", churchId: R, kind: "lesson", title: "The vine and the branches", passage: "John 15:1-8", topic: "", date: "", time: "",
      locationId: MAIN, gatheringId: null, formerGatheringId: elem.id, authorId: elem.leaders?.[0] || "u-linda", published: false, shareWithParents: true, resource: "",
      blocks: [{ id: "rdd-1", type: "scripture", ref: "John 15:1-8", translation: "BSB", text: "", show: true, notes: "" }, { id: "rdd-2", type: "point", text: "Stay connected to Jesus", show: true, notes: "" }], updated: ago(3) });
  }

  // ----- Setup guide: the first topics done, so the checklist shows progress -----
  try {
    const selected = setupSelection(c);
    c.setupGuide = { selected, done: Object.fromEntries(selected.slice(0, 4).map((id) => [id, setupTopic(id).steps.map((_, i) => i)])) };
  } catch { /* the setup guide isn't in this build */ }

}

/** The demo's Family Library lesson gets its blocks once the stories have loaded (49f-story-lessons.js). */
function fillPendingStoryLessons() {
  const pending = (S.state.docs || []).filter((d) => d.storyPending);
  if (!pending.length || !familyLib) return;
  for (const d of pending) {
    const s = familyLib.stories.find((x) => x.id === d.storyPending.id);
    if (s) {
      d.blocks = storyBlocks(s, d.storyPending.age, d.storyPending.len, new Set(["game", "scripture", "story", "video", "questions", "craft", "coloring", "pray", "parents", "resources"]));
      d.topic ||= s.topic;
      mergeFamily(d, storyFamily(s, d.storyPending.age), true);
      d.blocks.filter((b) => b.type === "scripture" && !b.text).forEach((b) => fillScripture(b).then(() => S.save()).catch(() => {}));
    }
    delete d.storyPending;
  }
  S.save();
}
setTimeout(() => {
  if (S.state?.docs?.some((d) => d.storyPending)) loadFamilyLib();
  // Say so once when older practice data was rebuilt on the newest sample church.
  if (S.state?.refreshed) { delete S.state.refreshed; S.save(); toast("The sample church was rebuilt with the newest features"); }
}, 0);

/**
 * Sample data for the demo, for the features added since version 23: saved graphics, NFC tag links, presentation screens and
 * workstations for the screen wall, Booth mode with cues and per-screen looks, game night questions and a planned night,
 * and PINs on the lock screen. The demo should open with each of them showing something real.
 */
function addNewest(st) {
  // Only the demo (?demo) gets these: it's the showcase. The plain preview and training keep the baseline sample church,
  // which the tests and the training checklist are written against.
  if (typeof SANDBOX === "undefined" || SANDBOX !== "demo") return;
  const R = "riverside", c = st.churches[R];
  if (!c) return;
  const now = Date.now(), ago = (d, h = 0) => new Date(now - d * DAY - h * 3600e3).toISOString(), soon = (d) => new Date(now + d * DAY).toISOString();
  const here = (k) => (st[k] ||= []);
  const MAIN = "riverside-main", web = "ourfaithfulchurch.com/riverside-marietta";

  // ----- Booth mode is on, so the presenter opens in the Preview / Program view on a computer -----
  c.labs = { ...(c.labs || {}), booth: true };

  // ----- Cues on Sunday's plan: OBS scenes, the stream and a stage message, in Rehearse until someone arms them -----
  const plan = st.services.find((p) => p.id === "riverside-svc-1");
  if (plan) {
    const cue = { welcome: [{ t: "stream", on: true }, { t: "scene", name: "Walk-in" }], song: [{ t: "scene", name: "Worship" }],
      sermon: [{ t: "scene", name: "Sermon" }, { t: "message", text: "Pastor Dana is on. 32 minutes." }], benediction: [{ t: "scene", name: "Closing" }, { t: "record", on: false }] };
    const done = new Set();
    plan.segments = plan.segments.map((sg) => (cue[sg.type] && !done.has(sg.type) ? (done.add(sg.type), { ...sg, cues: cue[sg.type] }) : sg));
  }

  // ----- More screens: the auditorium's presentation screens, the stage, the stream and three shared computers -----
  const dev = (id, name, type, settings, seen) => ({ id, churchId: R, name, type, locationId: MAIN, settings: { exitPin: "", ...settings }, status: "paired", code: "", codeExpires: null,
    deviceUser: `sample-${id}`, lastSeen: seen, at: ago(30) });
  here("devices").push(
    dev("dev-aud", "Auditorium projectors", "display", { look: "full", sampleLive: true }, ago(0, 0.01)),
    dev("dev-side", "Side TVs", "display", { look: "words", sampleLive: true }, ago(0, 0.01)),
    dev("dev-stage", "Stage display", "stage", { sampleLive: true }, ago(0, 0.01)),
    dev("dev-stream", "Livestream overlay", "overlay", { look: "lower", sampleLive: true }, ago(0, 0.02)),
    dev("dev-ws-office", "Church office computer", "workstation", { idle: 10, sampleLive: true }, ago(0, 0.02)),
    dev("dev-ws-count", "Counting room computer", "workstation", { idle: 5, sampleLive: true }, ago(0, 0.05)),
    dev("dev-ws-sec", "Security desk computer", "workstation", { idle: 15, sampleLive: true }, ago(0, 0.01)));
  // The screens that were on when the sample was made keep checking in while the demo is open (sandboxHeartbeat).
  for (const d of st.devices) if (["dev-lobby", "dev-hall", "dev-kiosk", "dev-find", "dev-pay", "dev-booth"].includes(d.id)) d.settings = { ...d.settings, sampleLive: true };

  // ----- One incident still open on the security desk (yesterday morning, so the day's other reports stay newest) -----
  here("securityIncidents").push({ id: `${R}-inc-car`, churchId: R, kind: "MEMBER_ALERT", category: "Suspicious activity", rawCategory: "suspicious", suggestedLevel: 1, severity: "medium", by: "u-daniel",
    reporterName: st.users["u-daniel"]?.name || "", reporterPhone: "", room: "East parking lot", details: "Car idling by the east lot gate for 20 minutes with the engine running. Watching it on camera 4; not approaching yet.",
    gps: null, mapUrl: "", status: "open", at: fromIsoDay(isoDay(ago(1)), "10:40").toISOString() });

  // ----- Names on the workstation lock screen (each person's 6-digit PIN; the preview keeps them in its data) -----
  st.wsPins = { ...(st.wsPins || {}), [R]: { "u-dana": { pin: "482913", enabled: true }, "u-mark": { pin: "604217", enabled: true }, "u-teresa": { pin: "731864", enabled: true } } };

  // ----- Saved graphics: a Sunday invite, an event promo with a photo, and series art -----
  const ev = st.events.filter((e) => e.churchId === R && e.start > new Date().toISOString()).sort((a, b) => a.start.localeCompare(b.start)).find((e) => e.image) || null;
  const gfx = (id, o) => ({ id: `riverside-gfx-${id}`, churchId: R, format: "post", layout: "center", theme: "brand", color: c.color, font: "jakarta", photo: "", dim: 45, logo: !!c.logo,
    ornament: "none", qr: "", kicker: "", headline: "", body: "", details: "", footer: web, source: null, by: "u-mark", updatedAt: ago(2), ...o });
  here("graphics").push(
    gfx("sunday", { title: "Sunday invite", kicker: c.name, headline: "Join us this Sunday", details: "Sundays 9 AM and 11 AM\n2100 Riverbend Rd, Marietta, GA", qr: `page-${R}`, ornament: "sparkle", photo: "demo/campus-cross.jpg", updatedAt: ago(1) }),
    gfx("series", { title: "Abide", format: "slide", layout: "split", font: "fraunces", theme: "night", photo: "demo/hands-on-bible.jpg", kicker: "A sermon series in John 15", headline: "Abide", details: "Sundays at 9 and 11", logo: false, source: { kind: "series", id: "Abide" }, updatedAt: ago(3) }),
    ...(ev ? [gfx("event", { title: ev.title, format: "portrait", layout: "band", photo: ev.image, kicker: ev.category || "You're invited", headline: ev.title, details: `${fmtDay(ev.start)}, ${fmtTime(ev.start)}`, qr: ev.signup ? `register-event-${ev.id}` : `event-${ev.id}`, source: { kind: "event", id: ev.id }, updatedAt: ago(0, 5) })] : []));

  // ----- NFC tag links, with taps counted -----
  const tag = (code, label, target, taps) => ({ id: `riverside-tag-${code}`, churchId: R, code: code === "give" ? "riverside-give" : `riverside-${code}`, label, target, paused: false, taps, by: "u-dana", createdAt: ago(21) });
  here("tagLinks").push(tag("give", "Giving table", `give-${R}`, 214), tag("welcome", "Welcome desk: connect card", `page-${R}`, 96), tag("kids", "Kids check-in", `checkin-${R}`, 151), tag("events", "Lobby events board", `events-${R}`, 38));

  // ----- Game night: a few of the church's own questions, and a planned youth night -----
  const q = (id, game, o) => ({ id: `riverside-gq-${id}`, churchId: R, game, set: "Youth", lvl: "m", by: "u-marcus", at: ago(6), ...o });
  here("gameQuestions").push(
    q("vine", "quiz", { q: "In John 15, who does Jesus say is the gardener?", right: "The Father", wrong: ["Peter", "Moses", "The disciples"], ref: "John 15:1" }),
    q("branches", "quiz", { q: "What does Jesus call his followers in John 15?", right: "The branches", wrong: ["The roots", "The leaves", "The harvest"], ref: "John 15:5" }),
    q("zacchaeus", "scramble", { word: "zacchaeus", hint: "Climbed a tree to see Jesus", ref: "Luke 19:4" }),
    q("david", "who", { name: "David", also: ["King David"], clues: ["I was the youngest of eight brothers.", "I looked after sheep.", "I played the harp for a king.", "I faced a giant with a sling.", "I became Israel's second king."], ref: "1 Samuel 16-17" }));
  here("gameNights").push({ id: "riverside-night-youth", churchId: R, title: "Youth game night", date: isoDay(soon(12)), time: "18:30", level: "mixed", teams: 4,
    games: [{ id: "gn1", kind: "quiz", rounds: 8, level: "", source: "both" }, { id: "gn2", kind: "scramble", rounds: 5, level: "e", source: "builtin" }, { id: "gn3", kind: "who", rounds: 3, level: "", source: "both" }, { id: "gn4", kind: "board", rounds: 1, level: "", source: "builtin" }],
    by: "u-marcus", at: ago(4) });
}

/** In the demo and training, the sample screens that were on keep checking in, so the screen wall shows them online. */
function sandboxHeartbeat() {
  if (typeof SANDBOX === "undefined" || !SANDBOX || !S.state?.devices) return;
  const t = new Date().toISOString();
  for (const d of S.state.devices) if (d.settings?.sampleLive) d.lastSeen = t;
}
