// ---------- What's new: each feature opens a box with more detail, a way to try it, and a link to its page ----------
// The list (WHATS_NEW, 13-seed-showcase.js) shows in the demo bar, on Home in a training church, and under Me, What's new
// in every church. Tapping a feature no longer jumps straight to a screen; it opens a box that says what the feature does,
// who it's for and what to try. In the demo, "Try it in the demo" opens the feature with that step waiting in the demo
// bar (the booth and kids lessons open their guided walk-throughs). Anywhere else, "Go to" opens the feature's page.

const WHATS_NEW_MORE = {
  guides: { who: "Everyone", more: ["Short guides for the booth, game night, service planning, check-in and more, each a few steps long.", "Open one beside the screen it's about, and follow along."], tryIt: "Open a guide, then follow its first step." },
  games: { who: "Youth leaders and anyone hosting a game night", more: ["Six Bible games on the big screen: quiz, name scramble, put in order, who am I, fake out and a game board.", "Everyone joins on their own phone with a code. Write your own questions, or draft them from Sunday's sermon."], tryIt: "Start a game night, then join it from your phone with the code on the screen." },
  booth: { who: "The booth and production team", more: ["Preview shows what goes up next and Program what the room sees now. Take sends Preview live.", "Rehearse a service without changing the screens, run cues for OBS, move slides from a phone, and watch every screen in the building on the screen wall."], tryIt: "Walk through a Sunday: the plan, the band's set list, the booth, the stage display and the screen wall.", demoRoute: "boothdemo" },
  offering: { who: "Counters and the treasurer", more: ["Count bills, coins and checks into a batch. A second person verifies the count before it's ready to deposit.", "Deposits then match the bank statement under Treasurer, Bank and books."], tryIt: "Open the waiting batch, verify the count as the second counter, then record the deposit." },
  computers: { who: "Staff and volunteers who share a church computer", more: ["Each person signs in to a shared computer with their name and a PIN, and it locks itself when they walk away.", "Admins see who signed in where, and set how soon each computer locks."], tryIt: "Set your PIN, then lock this computer and sign back in." },
  nfc: { who: "The welcome team and communications", more: ["Program NFC tags and stickers that open giving, the connect card, check-in or any page in the app with a tap.", "Print matching QR codes for phones without NFC."], tryIt: "Make a tag for the welcome desk and look at its printable sticker." },
  graphics: { who: "Communications and anyone making slides", more: ["Social posts, slides, lobby screens and flyers filled in with your service times, events and logo.", "Move and lock every piece, take colors from a photo, then send it to the media library or a screen, or keep designing in Canva."], tryIt: "Make a graphic for an upcoming event, then save it to the media library." },
  storylesson: { who: "Kids ministry teachers", more: ["Pick the class and the Sunday, then start from a Bible story in the Veritas Logos Family Library.", "It's written for the class's age, with the story, questions, a craft, a game and a coloring page, timed to 45 or 60 minutes."], tryIt: "Open The lost sheep, press Present, then choose what parents get at home.", demoRoute: "kidsdemo-lesson" },
  appearance: { who: "Administrators", more: ["Your church's colors, fonts, corners and header, the sections on Home and their order, and the tabs along the bottom.", "Changes stay a draft that only you see until you publish them."], tryIt: "Change the accent color, look at Home, then discard the draft." },
  medialib: { who: "Anyone building sermons, lessons or slides", more: ["Free photos, videos and motion backgrounds, plus the church's own pictures, ready for slides, screens and the landing page.", "Search by what's in the picture; each keeps its credit."], tryIt: "Search for \"cross\", then add a picture to the library." },
  watch: { who: "Everyone", more: ["Watch the service live or catch up on past services.", "Make your own audio playlist of messages to listen to later."], tryIt: "Play the latest message, then add it to your playlist." },
  setup: { who: "Administrators setting up a church", more: ["A checklist for getting a church ready: details and logo, locations and service times, giving, roles, check-in and the first content.", "Each step opens the page that does it and checks itself off."], tryIt: "Open the next unfinished step in the checklist." },
  radio: { who: "The security team", more: ["Push-to-talk and private messages for the safety team, on phones and the security desk.", "Drills, door checks, roll call and child reunification live in Security Command."], tryIt: "Open Security Command and send a message on the security channel." },
};
const whatsNewRow = ([id, ic, t, s]) => html`<button type="button" class="row" data-act="whats-new-open" data-id="${id}"><span class="lead-ic">${icon(ic)}</span><span class="body"><span class="t">${t}</span><span class="s">${s}</span></span>${icon("chev")}</button>`;
const whatsNewList = (rows) => html`<div class="rows">${rows.map(whatsNewRow)}</div>`;

function whatsNewDetail(id) {
  const row = whatsNewFor().find((r) => r[0] === id); if (!row) return;
  const [, ic, title, sub, route] = row, d = WHATS_NEW_MORE[id] || { more: [sub] }, demo = SANDBOX === "demo";
  openSheet(title, html`<div class="wn-detail">
      <div class="wn-head"><span class="lead-ic">${icon(ic)}</span><p>${sub}</p></div>
      ${d.who ? html`<p class="wn-who"><b>For</b> ${d.who}</p>` : ""}
      ${d.more.map((p) => html`<p>${p}</p>`)}
      ${d.tryIt ? html`<p class="wn-try"><b>${demo ? "Try this" : "To try it"}</b> ${d.tryIt}</p>` : ""}
      <div class="btns">
        ${demo ? html`<button type="button" class="btn" data-act="whats-new-try" data-id="${id}">${icon("play")}Try it in the demo</button>` : html`<button type="button" class="btn" data-act="whats-new-go" data-id="${id}">Go to ${title}</button>`}
        <button type="button" class="btn ghost" data-act="whats-new-back">Back to What's new</button>
      </div></div>`);
}
/** The whole list as a box (the demo bar, and the training church's banner). */
function whatsNewSheet() {
  const rows = whatsNewFor();
  openSheet("What's new", rows.length ? html`<p class="muted" style="margin-top:0">Tap a feature to see what it does${SANDBOX === "demo" ? " and try it here" : " and open it"}.</p>${whatsNewList(rows)}` : html`<p class="muted" style="margin:0">Nothing new for this role yet.</p>`);
}
Actions["whats-new"] = whatsNewSheet;
Actions["whats-new-back"] = whatsNewSheet;
Actions["whats-new-open"] = (el) => whatsNewDetail(el.dataset.id);
Actions["whats-new-go"] = (el) => { const r = whatsNewFor().find((x) => x[0] === el.dataset.id); closeSheet(true); if (r) go(r[4]); };
Actions["whats-new-try"] = (el) => {
  const id = el.dataset.id, r = whatsNewFor().find((x) => x[0] === id), d = WHATS_NEW_MORE[id] || {};
  if (!r) return;
  // The step waits in the demo bar, like the one the demo starts with.
  if (d.tryIt) { S.state.demoStart = { ...(S.state.demoStart || {}), id: S.state.demoStart?.id || "", task: d.tryIt, done: false, at: new Date().toISOString() }; S.save(); }
  closeSheet(true); go(d.demoRoute || r[4]);
};

// Under Me in every church (not only the demo and training), and as its own page.
Screens.whatsnew = () => {
  if (!S.church()) return { redirect: "churches" };
  const rows = whatsNewFor();
  return { title: "What's new", back: "me", tab: "me",
    body: html`<p class="muted" style="margin-top:14px">New in the Our Faithful app. Tap a feature to see what it does and open it.</p>
      ${rows.length ? whatsNewList(rows) : html`<div class="panel"><p style="margin:0">Nothing new for your role yet.</p></div>`}` };
};
