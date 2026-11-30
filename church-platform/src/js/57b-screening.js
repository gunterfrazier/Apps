// ---------- Volunteer screening: who's cleared to serve with kids, and when it runs out ----------
// The church chooses which teams need a background check or other screening (Kids ministry, Nursery, Youth). For each
// person on those teams, schedulers record the status (cleared, waiting, not cleared) with the date it was done and when
// it expires (two years to start). Admin, Volunteer screening lists everyone, with those expiring in the next 30 days
// and those already expired first. It's kept on the person's team records, so the people who schedule the team see it.
//  - Someone whose screening isn't current can't check in to serve on one of those teams, and the check-in team sees a
//    flag beside them on the roster.

const SCREEN_STATUS = { cleared: ["Cleared", "ok"], waiting: ["Waiting", "brand"], denied: ["Not cleared", "warn"] };
const screeningTeams = (c = S.church()) => c?.screeningTeams || [];
const needsScreening = (team, c = S.church()) => screeningTeams(c).includes(team);
/** A person's screening: from their team records, the most recent. */
function screeningOf(userId) {
  return S.list("teamMembers").filter((m) => m.userId === userId && m.screening).map((m) => m.screening).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))[0] || null;
}
/** "current", "expiring" (within 30 days), "expired", "waiting", "denied" or "none". */
function screeningState(userId) {
  const s = screeningOf(userId);
  if (!s) return "none";
  if (s.status !== "cleared") return s.status;
  if (s.expires && s.expires < today()) return "expired";
  if (s.expires && s.expires <= isoDay(new Date(Date.now() + 30 * DAY))) return "expiring";
  return "current";
}
const SCREEN_WORDS = { current: ["Cleared", "ok"], expiring: ["Expires soon", "warn"], expired: ["Expired", "warn"], waiting: ["Waiting", "brand"], denied: ["Not cleared", "warn"], none: ["Not screened", "warn"] };
const screenTag = (userId) => { const [l, cls] = SCREEN_WORDS[screeningState(userId)]; return html`<span class="tag ${cls}">${l}</span>`; };
const screeningOk = (userId) => ["current", "expiring"].includes(screeningState(userId));

AdminScreens.screening = () => {
  if (!S.isMember() || !S.canAny(["schedule.teams", "manage.church"])) return { redirect: "admin" };
  const c = S.church(), teams = screeningTeams(c);
  const people = [...new Set(S.list("teamMembers").filter((m) => teams.includes(m.team) && m.status !== "requested").map((m) => m.userId))].filter((u) => S.user(u) || u === S.me().id);
  const order = { expired: 0, denied: 1, none: 2, expiring: 3, waiting: 4, current: 5 };
  people.sort((a, b) => order[screeningState(a)] - order[screeningState(b)] || S.userName(a).localeCompare(S.userName(b)));
  return {
    title: "Volunteer screening", back: "admin",
    body: html`<form class="panel" data-form="screening-teams" style="margin-top:16px" novalidate><p style="margin-top:0"><b>Teams that need screening</b></p>
        <div class="checks">${c.teams.map((t) => html`<label class="check"><input type="checkbox" name="t-${slugify(t)}" value="${t}" ${attr(teams.includes(t), "checked")} ${attr(!S.can("manage.church"), "disabled")}><span>${t}</span></label>`)}</div>
        <label class="field"><span>A screening lasts</span><select name="years" ${attr(!S.can("manage.church"), "disabled")}>${[1, 2, 3, 5].map((y) => html`<option value="${y}" ${attr((c.screeningYears || 2) === y, "selected")}>${plural(y, "year")}</option>`)}</select></label>
        ${S.can("manage.church") ? html`<button class="btn ghost sm">Save</button>` : ""}</form>
      ${!teams.length ? html`<p class="muted">Choose the teams above to list their people.</p>` : html`<section class="sec"><h2 class="sec-head">People on those teams</h2><div class="rows">${people.length ? people.map((u) => {
        const s = screeningOf(u);
        return html`<button class="row" data-act="screening-edit" data-id="${u}"><span class="body"><span class="t">${S.userName(u)}</span><span class="s">${s ? `${SCREEN_STATUS[s.status]?.[0] || s.status}${s.date ? `, ${fmtShort(fromIsoDay(s.date))}` : ""}${s.expires ? `, expires ${fmtShort(fromIsoDay(s.expires))}` : ""}` : "No screening recorded"}</span></span>${screenTag(u)}</button>`;
      }) : empty("Nobody is on those teams yet.")}</div></section>`}`,
  };
};
Forms["screening-teams"] = (d, f, fd) => {
  if (!S.can("manage.church")) return;
  S.updateChurch({ screeningTeams: S.church().teams.filter((t) => fd.has(`t-${slugify(t)}`)), screeningYears: +d.years || 2 });
  toast("Saved"); render();
};
Actions["screening-edit"] = (el) => {
  const u = el.dataset.id, s = screeningOf(u) || {}, years = S.church().screeningYears || 2;
  openSheet(`Screening: ${S.userName(u)}`, html`<form data-form="screening-save" novalidate><input type="hidden" name="user" value="${u}">
    <label class="field" style="margin-top:0"><span>Status</span><select name="status">${Object.entries(SCREEN_STATUS).map(([k, [l]]) => html`<option value="${k}" ${attr((s.status || "waiting") === k, "selected")}>${l}</option>`)}</select></label>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><label class="field"><span>Done on</span><input type="date" name="date" value="${s.date || today()}"></label>
      <label class="field"><span>Expires</span><input type="date" name="expires" value="${s.expires || ""}" placeholder="${years} years after"><small>Blank: ${plural(years, "year")} after it was done</small></label></div>
    <label class="field"><span>Note (who did it, reference number)</span><input type="text" name="note" value="${s.note || ""}" maxlength="120"></label>
    <button class="btn block">Save</button></form>`);
};
Forms["screening-save"] = (d) => {
  const years = S.church().screeningYears || 2;
  const expires = d.expires || (d.status === "cleared" && d.date ? d.date.replace(/^\d{4}/, (y) => String(+y + years)) : "");
  const rec = { status: d.status, date: d.date || "", expires, note: d.note || "", by: S.me().id, at: new Date().toISOString() };
  const mine = S.list("teamMembers").filter((m) => m.userId === d.user);
  if (!mine.length) { toast("They aren't on a team yet."); return; }
  mine.forEach((m) => S.update("teamMembers", m.id, { screening: rec }));
  logActivity(`Recorded screening for ${S.userName(d.user)}: ${SCREEN_STATUS[d.status]?.[0]}`, "sensitive-kids");
  closeSheet(); toast("Saved"); render();
};

// Checking in to serve with kids needs a current screening.
{
  const serve = Forms.serve;
  Forms.serve = (d, f) => {
    if (needsScreening(d.team) && !screeningOk(S.me().id)) {
      toast(`${d.team} needs a current screening, and yours ${screeningState(S.me().id) === "expired" ? "has expired" : "isn't on file"}. Please see the ${d.team} leader before you serve.`);
      return;
    }
    return serve(d, f);
  };
  const roster = AdminScreens.checkin;
  AdminScreens.checkin = () => {
    const v = roster();
    if (!v?.body || !screeningTeams().length) return v;
    const key = /<option value="([^"]+)" selected>/.exec(String(v.body))?.[1] || "";
    const flagged = S.list("serving").filter((x) => x.serviceKey === key && needsScreening(x.team) && !screeningOk(x.by));
    if (!flagged.length) return v;
    v.body = html`<div class="allergy-note" style="margin-top:14px">${icon("info")}<span><b>Screening:</b> ${flagged.map((x) => `${x.name} (${x.team}): ${SCREEN_WORDS[screeningState(x.by)][0].toLowerCase()}`).join(". ")}.</span></div>${v.body}`;
    return v;
  };
}
