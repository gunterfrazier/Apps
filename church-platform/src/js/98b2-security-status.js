// ---------- Security Command: the status bar at the top of every section ----------
// One line anyone on the team can read at a glance, from the design review (Kids check-in and Security Command):
//  - the campus in view (or every campus),
//  - the mode: Normal, DRILL or LIVE with the protocol's code, in large type when a drill or protocol is on,
//  - how fresh the updates are: "Updates current" while the device is online, or since when it last heard while offline,
//  - during a drill or protocol, Assigned tasks (this person's steps and door checks) and Acknowledgments (each team or
//    room from the roll call, Acknowledged once everyone in it is marked safe, otherwise Pending with how many are left).
// Names of people stay in Roll Call; the bar shows teams and rooms only, so it's safe on a screen others can see.

const secFresh = { at: Date.now() };
/** Marks that this device just sent or heard a safety update. */
const secFreshNow = () => { secFresh.at = Date.now(); };
{
  const send = broadcastSafetyUpdate;
  broadcastSafetyUpdate = (payload) => { secFreshNow(); return send(payload); };
  const heard = heardOnChurchChannel;
  heardOnChurchChannel = async (m) => { const r = await heard(m); if (m?.type === "safety-alert") { secFreshNow(); if (/^#security/.test(location.hash)) render(); } return r; };
}

/** The mode Security Command is in: "normal", "drill" or "live", with the protocol that's on. */
function securityMode(c = S.church()) {
  const a = c?.activeAlert?.active ? c.activeAlert : null;
  if (a) return { mode: a.isDrill ? "drill" : "live", alert: a };
  if (c?.activeDrill?.active) return { mode: "drill", alert: null };
  return { mode: "normal", alert: null };
}
/** Teams and rooms from the roll call: how many are marked safe in each. */
function securityAcks() {
  const groups = new Map();
  for (const r of S.list("securityRollCall")) {
    const k = r.group || "Everyone else", g = groups.get(k) || { name: k, total: 0, safe: 0 };
    g.total++; if (r.status === "safe") g.safe++; groups.set(k, g);
  }
  return [...groups.values()].sort((a, b) => (a.safe === a.total) - (b.safe === b.total) || a.name.localeCompare(b.name));
}
/** This person's steps for the protocol that's on, and their door checks. */
function securityMyTasks(c = S.church()) {
  const { alert } = securityMode(c);
  const proto = alert && (c.securityProtocols || defaultSecurityProtocols()).find((p) => +p.level === +alert.level);
  const steps = proto ? myProtocolSteps(proto) : [];
  const doors = typeof doorChecksActive === "function" && doorChecksActive(c) && typeof myRequiredDoors === "function" ? myRequiredDoors(c) : [];
  return { steps, doors };
}
function securityStatusBar(c = S.church()) {
  if (!c) return "";
  const { mode, alert } = securityMode(c), cur = S.campus?.() || "all", locs = S.visibleLocations();
  const campus = cur !== "all" ? locName(cur) : locs.length === 1 ? locs[0].name : "Every campus";
  const off = typeof Offline !== "undefined" && Offline.now();
  const fresh = off ? `Offline: last update ${fmtClock(new Date(secFresh.at))}` : "Updates current";
  const acks = mode === "normal" ? [] : securityAcks(), pending = acks.filter((g) => g.safe < g.total).length;
  const { steps, doors } = mode === "normal" ? { steps: [], doors: [] } : securityMyTasks(c);
  const word = mode === "drill" ? "DRILL" : mode === "live" ? "LIVE" : "Normal operations";
  return html`<section class="sec-status ${mode}" aria-label="Security status">
    <div class="sec-status-top"><span class="sec-campus">${icon("pin")}${campus}</span><span class="sec-fresh ${off ? "stale" : ""}" role="status">${fresh}</span></div>
    <p class="sec-mode">${word}${alert ? html`<small>${String(alert.code || "").replace(/^🧪 \[DRILL\] /, "")}: ${String(alert.name || "").replace(/^🧪 \[DRILL\] /, "")}</small>` : mode === "drill" ? html`<small>Practice only. Nothing here is a real emergency.</small>` : ""}</p>
    ${mode !== "normal" ? html`<div class="sec-status-btns">
      <button type="button" class="btn ghost" data-act="sec-my-tasks">Assigned tasks${steps.length + doors.length ? html` <span class="sec-n">${steps.length + doors.length}</span>` : ""}</button>
      <button type="button" class="btn ghost" data-act="sec-acks">Acknowledgments${acks.length ? html` <span class="sec-n ${pending ? "warn" : ""}">${pending ? `${pending} pending` : "All in"}</span>` : ""}</button></div>` : ""}
    <p class="sec-last faint">Last update: ${fmtClock(new Date(secFresh.at))}</p>
  </section>`;
}
Actions["sec-my-tasks"] = () => {
  const { steps, doors } = securityMyTasks();
  openSheet("Your assigned tasks", html`${steps.length ? html`<ol class="steps-list">${steps.map((s) => html`<li>${s}</li>`)}</ol>` : html`<p class="muted" style="margin-top:0">No steps for your role in this protocol. Stay with your group and follow the security team's instructions.</p>`}
    ${doors.length ? html`<h3>Your door checks</h3><div class="rows">${doors.map((d) => html`<a class="row" href="#security-doors"><span class="lead-ic">${icon("lock")}</span><span class="body"><span class="t">${d.name || "Door"}</span>${d.zone ? html`<span class="s">${d.zone}</span>` : ""}</span>${icon("chev")}</a>`)}</div>` : ""}`);
};
Actions["sec-acks"] = () => {
  const acks = securityAcks();
  openSheet("Acknowledgments", html`<p class="muted" style="margin-top:0">Each team and room is Acknowledged once everyone in it is marked safe. Names are in Roll Call.</p>
    ${acks.length ? html`<div class="rows">${acks.map((g) => { const done = g.safe >= g.total;
      return html`<div class="row"><span class="body"><span class="t">${g.name}</span><span class="s">${g.safe} of ${g.total} marked safe</span></span><span class="tag ${done ? "ok" : "warn"}">${done ? "Acknowledged" : "Pending"}</span></div>`; })}</div>
      ${securitySections().rollcall ? html`<div class="btns"><a class="btn ghost" href="#security-rollcall">Open Roll Call</a></div>` : ""}` : html`<p class="muted">No one is on the roll call yet.</p>`}`);
};
{
  const screen = Screens.security;
  Screens.security = (tail = "") => {
    const out = screen(tail);
    if (!out || out.redirect || tail.startsWith("message-") || !out.body) return out;
    return { ...out, body: html`${securityStatusBar()}${out.body}` };
  };
}
