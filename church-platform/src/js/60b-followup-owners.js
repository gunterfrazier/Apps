// ---------- Follow-up: who owns each person, the history of hand-offs, reminders, and whether people were reached ----------
// Adds to 60-followup.js:
//  - Every hand-off and status change goes in the person's history, with who made it.
//  - A reminder date for whoever is following up: on the day, they get a notification.
//  - Someone still waiting for a first contact after three days is flagged in the list.
//  - "Who's following up" on the Follow-up page: for each person, how many they have open, how many were reached in
//    the last 90 days, and how long a first contact took on average.

const FOLLOW_LATE_DAYS = 3;
function followHistory(f, text) { (f.history ||= []).push({ id: uid(), by: S.me().id, at: new Date().toISOString(), text }); }
const markFirstContact = (f) => { if (!f.firstContactAt && f.status !== "new") f.firstContactAt = new Date().toISOString(); };
{
  const assign = Inputs["follow-assign"];
  Inputs["follow-assign"] = (el) => {
    const f = S.get("followups", el.dataset.id), was = f?.assignedTo || null, now = el.value || null;
    if (f && was !== now) followHistory(f, now ? `Handed ${was ? `from ${S.userName(was)} ` : ""}to ${S.userName(now)}` : `Unassigned from ${S.userName(was)}`);
    return assign(el);
  };
  const status = Actions["follow-status"];
  Actions["follow-status"] = (el) => {
    const f = S.get("followups", el.dataset.id), was = f?.status;
    if (f && was !== el.dataset.v) followHistory(f, `${FOLLOW_STATUS[was]?.[0] || was} to ${FOLLOW_STATUS[el.dataset.v]?.[0] || el.dataset.v}`);
    const out = status(el); if (f) { markFirstContact(f); S.save(); } return out;
  };
  const step = Actions["follow-step"];
  Actions["follow-step"] = (el) => { const out = step(el), f = S.get("followups", el.dataset.id); if (f) { markFirstContact(f); S.save(); } return out; };
  const row = followRow;
  followRow = (f) => {
    const late = f.status === "new" && Date.now() - new Date(f.at).getTime() > FOLLOW_LATE_DAYS * DAY;
    const due = f.remindAt && f.status !== "closed" && f.remindAt <= today();
    const r = row(f);
    if (!late && !due) return r;
    const tag = html`<span class="tag warn">${late ? `No contact in ${Math.floor((Date.now() - new Date(f.at)) / DAY)} days` : "Reminder due"}</span>`;
    return raw(String(r).replace(/<\/a>$/, `${flat(tag)}</a>`));
  };
}

// ----- Reminders -----
Forms["follow-remind"] = (d) => {
  const f = S.get("followups", d.id); if (!f) return;
  f.remindAt = d.date || null; f.reminded = null;
  if (f.remindAt) followHistory(f, `Reminder set for ${fmtShort(fromIsoDay(f.remindAt))}`);
  S.save(); toast(f.remindAt ? "Reminder set" : "Reminder cleared"); render();
};
/** Sends each due reminder once, to whoever is following up. Runs on any staff device that's open. */
function followRemindTick() {
  if (!S.state?.current || !S.church() || !S.isMember() || !canFollow()) return;
  const t = today(), due = S.list("followups").filter((f) => f.remindAt && f.reminded !== f.remindAt && f.remindAt <= t && f.status !== "closed" && f.assignedTo);
  if (!due.length) return;   // nothing to send: nothing saved, so a tab left open in the background changes nothing
  due.forEach((f) => {
    f.reminded = f.remindAt;
    notify(f.assignedTo, { kind: "follow", title: `Reminder: follow up with ${f.name}`, body: f.reason || "", link: `#guest-${f.id}` });
  });
  S.save();
}
setInterval(() => { try { followRemindTick(); } catch (e) { console.error(e); } }, 5 * 60e3);
addEventListener("hashchange", () => { if (/^#(followup|guest-)/.test(location.hash)) try { followRemindTick(); } catch (e) { console.error(e); } });

{
  const guest = Screens.guest;
  Screens.guest = (id) => {
    const v = guest(id), f = S.get("followups", id);
    if (!f || !v.body) return v;
    const hist = (f.history || []).slice().reverse();
    v.body = html`${v.body}
      <section class="sec"><h2 class="sec-head">Reminder</h2><form class="panel" data-form="follow-remind" novalidate><input type="hidden" name="id" value="${f.id}">
        <label class="field" style="margin-top:0"><span>Remind ${f.assignedTo === S.me().id ? "me" : f.assignedTo ? firstName(S.userName(f.assignedTo)) : "whoever follows up"} on</span><input type="date" name="date" value="${f.remindAt || ""}" min="${today()}"></label>
        <div class="btns"><button class="btn ghost sm">Save</button>${f.remindAt ? html`<span class="faint">${f.reminded === f.remindAt ? "Sent" : `Set for ${fmtShort(fromIsoDay(f.remindAt))}`}</span>` : ""}</div></form></section>
      <section class="sec"><h2 class="sec-head">History</h2><div class="rows">${hist.length ? hist.map((h) => html`<div class="row"><span class="body"><span class="t">${h.text}</span><span class="s">${S.userName(h.by)}, ${ago(h.at)}</span></span></div>`)
        : empty("Hand-offs, status changes and reminders show here.")}</div></section>`;
    return v;
  };
  const list = Screens.followup;
  Screens.followup = () => {
    const v = list();
    if (!v.body || !canFollow()) return v;
    const cut = Date.now() - 90 * DAY, all = S.list("followups");
    const rows = followers().map((u) => {
      const mine = all.filter((f) => f.assignedTo === u), open = mine.filter((f) => f.status === "new" || f.status === "contacted").length;
      const recent = mine.filter((f) => new Date(f.at) >= cut), reached = recent.filter((f) => f.status === "contacted" || f.status === "connected" || f.firstContactAt).length;
      const waits = mine.filter((f) => f.firstContactAt).map((f) => (new Date(f.firstContactAt) - new Date(f.at)) / DAY);
      return [S.userName(u), open, recent.length ? `${reached} of ${recent.length}` : "None", waits.length ? `${(waits.reduce((a, b) => a + b, 0) / waits.length).toFixed(1)} days` : ""];
    }).filter((r) => r[1] || r[2] !== "None");
    v.body = html`${v.body}${rows.length ? html`<section class="sec"><h2 class="sec-head">Who's following up</h2><div class="table-wrap"><table class="mini-table"><thead><tr><th>Person</th><th>Open</th><th>Reached, last 90 days</th><th>First contact took</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr>${r.map((x) => html`<td>${x}</td>`)}</tr>`)}</tbody></table></div></section>` : ""}`;
    return v;
  };
}
