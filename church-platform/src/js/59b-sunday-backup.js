// ---------- When something breaks on a Sunday morning ----------
// Name tags that didn't print, a pickup that was interrupted, and a one-page plan for the check-in desk, the booth
// and the office when a printer, a screen or the internet stops working.
//  - The kiosk's "done" screen has "Tags didn't print?": print again, choose another printer, or show the tags large
//    enough to copy by hand. The check-in team gets a note so someone can come and help.
//  - The check-in roster has "Print roster": every room, each child's pickup code and allergies, and who may pick up.
//    Printed before the service starts, it's the paper copy if every screen goes dark.
//  - A pickup that was opened but not finished (the phone locked, the page closed, the volunteer was called away)
//    shows at the top of the roster with the kids still waiting, and opens again in one tap.
//  - Admin, If it breaks on Sunday: a page to print and leave at the check-in desk and in the booth.

// ----- Name tags that didn't print -----
Actions["kiosk-tags-help"] = () => {
  const recs = kiosk.records || [];
  openSheet("Tags didn't print?", html`<div class="rows">
      <button type="button" class="row" data-act="kiosk-tags-again"><span class="lead-ic">${icon("print")}</span><span class="body"><span class="t">Print again</span><span class="s">Check the printer has labels and is switched on first</span></span></button>
      ${S.can?.("manage.devices") || !thisDevice() ? html`<button type="button" class="row" data-act="printers-setup"><span class="lead-ic">${icon("gear")}</span><span class="body"><span class="t">Choose another printer</span><span class="s">For this kiosk</span></span></button>` : ""}
      <button type="button" class="row" data-act="kiosk-tags-hand"><span class="lead-ic">${icon("edit")}</span><span class="body"><span class="t">Write the tags by hand</span><span class="s">Shows each child's name, room, pickup code and allergies, large</span></span></button>
    </div>
    <p class="faint" style="margin-bottom:0">The check-in team has been told, and the kids are checked in either way. ${recs[0]?.code ? `Your pickup code is ${recs[0].code}.` : ""}</p>`);
  kioskTagsTell(recs);
};
Actions["kiosk-tags-again"] = () => { closeSheet(true); printLabels(kiosk.records); };
Actions["kiosk-tags-hand"] = () => {
  const recs = kiosk.records || [];
  openSheet("Copy these onto blank tags", html`<div class="hand-tags">${recs.map((r) => html`<div class="hand-tag"><b>${r.childName}</b><span>${r.room}</span><span class="code">${r.code}</span>${r.allergies ? html`<span class="allergy-note">${icon("info")}Allergy: ${r.allergies}</span>` : ""}</div>`)}
    <div class="hand-tag parent"><b>Pickup tag</b><span>${recs[0]?.parentName || ""}</span><span class="code">${recs[0]?.code || ""}</span></div></div>`, { wide: true });
};
/** Tells the people who run check-in that a kiosk's tags didn't print, once per family. */
const tagsTold = new Set();
function kioskTagsTell(recs) {
  const key = recs.map((r) => r.id).join(",");
  if (!recs.length || tagsTold.has(key)) return;
  tagsTold.add(key);
  const c = S.church(), where = thisDevice()?.name || "The check-in kiosk";
  const team = S.members().filter((m) => { const r = c.roles.find((x) => x.id === m.roleId); return r?.perms?.["checkin.station"] || m.userId === c.ownerId; }).map((m) => m.userId);
  try { team.forEach((u) => notify(u, { kind: "checkin", title: `Name tags didn't print at ${where}`, body: `${listJoin(recs.map((r) => r.childName))}, pickup code ${recs[0].code}. They're checked in.`, link: "#admin-checkin" })); }
  catch (e) { console.warn("check-in team not told", e); }
}

// ----- An interrupted pickup -----
{
  const open = releaseSheet;
  releaseSheet = (hits) => {
    S.state.pickupOpen = { ids: hits.map((h) => h.id), code: hits[0].code, serviceKey: hits[0].serviceKey, at: new Date().toISOString(), by: S.me().id };
    S.save();
    return open(hits);
  };
  const release = Actions.release;
  Actions.release = (el) => { delete S.state.pickupOpen; return release(el); };
}
/** The pickup this person opened and didn't finish, with the kids still checked in, for up to three hours. */
function pickupWaiting() {
  const p = S.state.pickupOpen;
  if (!p || p.by !== S.me().id || Date.now() - new Date(p.at).getTime() > 3 * 3600e3) return null;
  const left = p.ids.map((id) => S.get("checkins", id)).filter((x) => x && !x.out);
  return left.length ? { ...p, left } : null;
}
Actions["pickup-continue"] = () => { const w = pickupWaiting(); if (w) releaseSheet(w.left); };
Actions["pickup-forget"] = () => { delete S.state.pickupOpen; S.save(); render(); };

// ----- The roster on paper -----
function rosterPrintHtml(serviceKeyNow) {
  const c = S.church(), list = S.list("checkins").filter((x) => x.serviceKey === serviceKeyNow && !x.out);
  const rooms = [...new Set(list.map((x) => x.room))];
  const allowed = (x) => listJoin([x.parentName, ...pickupsOf(x.by).map((p) => p.name)].filter(Boolean));
  return flat(html`<div class="pj-report"><h1>${c.name}: check-in roster</h1><p>${list[0]?.serviceName || ""}, printed ${fmtClock(new Date())}. ${plural(list.length, "child", "children")} checked in.</p>
    ${rooms.map((room) => html`<h2>${room}</h2><table><thead><tr><th>Child</th><th>Code</th><th>Allergies</th><th>May pick up</th><th>Out</th></tr></thead><tbody>
      ${list.filter((x) => x.room === room).sort((a, b) => a.childName.localeCompare(b.childName)).map((x) => html`<tr><td>${x.childName}</td><td><b>${x.code}</b></td><td>${x.allergies || ""}</td><td>${allowed(x)}</td><td></td></tr>`)}</tbody></table>`)}
    <p>Release a child only to someone listed, who has the matching code. Anyone else: don't release, call the parent.</p></div>`);
}
Actions["roster-print"] = () => {
  const key = typeof rosterService !== "undefined" ? rosterService : "";
  if (!S.list("checkins").some((x) => x.serviceKey === key && !x.out)) { toast("Nobody is checked in for this service yet."); return; }
  if (typeof logActivity === "function") logActivity("Printed the check-in roster", "sensitive-kids");
  printJob("report", rosterPrintHtml(key), { title: "Check-in roster" });
};
{
  const roster = AdminScreens.checkin;
  AdminScreens.checkin = () => {
    const v = roster();
    if (!v || !v.body) return v;
    const w = pickupWaiting();
    v.body = html`${w ? html`<div class="alert ask" role="status" style="margin-top:14px">${icon("hand")}<div><b>A pickup wasn't finished</b><span>Code ${w.code}: ${listJoin(w.left.map((x) => firstName(x.childName)))} ${w.left.length === 1 ? "is" : "are"} still checked in. Opened at ${fmtClock(new Date(w.at))}.</span>
        <span class="btns" style="margin-top:6px"><button class="btn sm" data-act="pickup-continue">Continue pickup</button><button class="btn ghost sm" data-act="pickup-forget">Dismiss</button></span></div></div>` : ""}
      ${v.body}
      <div class="btns"><button class="btn ghost sm" data-act="roster-print">${icon("print")}Print roster</button><a class="btn ghost sm" href="#admin-sundaybackup">${icon("info")}If it breaks on Sunday</a></div>`;
    return v;
  };
}

// ----- If it breaks on Sunday: one page for the check-in desk and the booth -----
AdminScreens.sundaybackup = () => {
  if (!S.isMember() || !S.canAny(["checkin.station", "manage.devices", "present", "manage.church"])) return { redirect: "admin" };
  const c = S.church(), svc = upcomingServices(c, 1)[0];
  const who = (perm) => S.members().filter((m) => { const r = c.roles.find((x) => x.id === m.roleId); return r?.perms?.[perm]; }).map((m) => S.user(m.userId)).filter(Boolean);
  const callList = [...new Map([S.user(c.ownerId), ...who("checkin.station"), ...who("manage.devices")].filter(Boolean).map((u) => [u.id, u])).values()].slice(0, 6);
  const section = (title, items) => html`<section class="sec backup-sec"><h2 class="sec-head">${title}</h2><ol>${items.map((i) => html`<li>${i}</li>`)}</ol></section>`;
  const body = html`<div class="backup-page" id="sunday-backup">
    <h1 class="backup-h">If it breaks on Sunday</h1>
    <p class="muted">${c.name}${svc ? `. Next service: ${serviceName(svc)}` : ""}. Print this and leave a copy at the check-in desk and in the booth.</p>
    ${section("The internet goes down", [
      "Keep going. The app keeps working on each phone, tablet and computer that already had it open: check-in, pickup, the booth, the screens and lessons.",
      "Changes are saved on each device and sync by themselves when the internet is back. Don't sign out, and don't clear the browser.",
      "Giving, email, texts and notifications wait until you're back online. Pass the offering plates as usual.",
      "A phone's hotspot can bring one computer or kiosk back online if you need it.",
    ])}
    ${section("Name tags won't print", [
      "Check the printer has labels, is switched on, and is connected to the kiosk's computer. Then tap \"Tags didn't print?\" and Print again.",
      "Still nothing: tap Write the tags by hand, and copy each child's name, room, pickup code and allergies onto a blank sticker. Give the parent the code.",
      "Allergies go on the tag every time, in large letters.",
    ])}
    ${section("A check-in screen stops working", [
      "Before the service, print the roster from Admin, Check-in roster, Print roster. It lists every child, their room, pickup code, allergies and who may pick them up.",
      "Check kids in on any staff phone from Check-in roster, or on paper: name, room, a pickup code you write on both halves of the tag, and allergies.",
      "At pickup, match the code and check the name against the printed list. Someone not on the list? Don't release, call the parent.",
    ])}
    ${section("A screen in the room goes dark", [
      "In the booth, use Black screen or Logo while you sort it out, so nobody sees a desktop or an error.",
      "Screens reconnect by themselves. If one doesn't within a minute, reload its browser; it stays paired.",
      "As a last resort, plug a laptop straight into the projector and open the service plan's presenter.",
    ])}
    <section class="sec backup-sec"><h2 class="sec-head">Who to call</h2>
      ${callList.length ? html`<ul>${callList.map((u) => html`<li><b>${u.name}</b>${u.phone ? `, ${u.phone}` : ""}</li>`)}</ul>` : html`<p class="faint">Add phone numbers to the check-in team and the screens team so they show here.</p>`}
      <p class="faint">App support: support@mail.ourfaithfulchurch.com</p></section>
  </div>
  <div class="btns no-print"><button class="btn" data-act="sunday-backup-print">${icon("print")}Print this page</button></div>`;
  return { title: "If it breaks on Sunday", back: S.can("checkin.station") ? "admin-checkin" : "admin", body };
};
Actions["sunday-backup-print"] = () => { const el = $("#sunday-backup"); if (el) printJob("report", `<div class="pj-report">${el.innerHTML}</div>`, { title: "If it breaks on Sunday" }); };
