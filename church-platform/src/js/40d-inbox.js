// ---------- Notifications: new first, then saved, with earlier ones a tap away ----------
// One list for announcements and the notifications sent to you. New ones are listed first, important and
// sign-up ones at the top; once read they move to Earlier notifications. Each one can be saved (it stays on the
// first page), deleted, turned into a reminder or added to a calendar, and one with a sign-up or other next step
// has a button for it. Tapping twice on an open notification does that step too.
// Saved, deleted and reminders belong to the person, in this church, on this device.

const inboxOf = () => {
  const all = (S.state.inbox ||= {}), key = `${S.state.current}:${S.me().id}`;
  const box = (all[key] ||= { saved: [], hidden: [] });
  box.saved ||= []; box.hidden ||= [];
  return box;
};
const inboxHidden = (key) => inboxOf().hidden.includes(key);
const inboxSaved = (key) => inboxOf().saved.includes(key);

/** The next step an announcement or notification leads to: where it goes, and what the button says. */
function inboxAction(route) {
  if (!route) return null;
  const to = route.replace(/^#/, "");
  if (!to || to === "alerts" || featureOffFor(`#${to}`)) return null;
  const ev = /^event-(.+)$/.exec(to);
  if (ev) {
    const e = S.get("events", ev[1]);
    if (!e) return null;
    const mine = myRegistration(e);
    return { to, event: e, label: e.signup && !mine && new Date(e.end) > new Date() ? "Sign up" : mine ? "See your sign-up" : "Open the event" };
  }
  const labels = [[/^serving/, "Respond"], [/^thread-|^chat/, "Open the conversation"], [/^form-/, "Fill in the form"], [/^give/, "Give"], [/^gathering-|^group-/, "Open the group"],
    [/^sermon-/, "Open the message"], [/^guest-/, "Follow up"], [/^gameplan-|^games/, "Open game night"]];
  return { to, label: labels.find(([re]) => re.test(to))?.[1] || "Open" };
}

/** Every announcement and notification for this person, newest first, as one kind of item. */
function inboxItems() {
  const announcements = readableAnnouncements(), shown = new Set(announcements.map((n) => n.id));
  const items = announcements.map((n) => ({
    key: `news:${n.id}`, kind: "news", id: n.id, title: n.title, body: n.body, at: n.at, urgent: !!n.urgent,
    unread: !S.state.seen.includes(n.id), place: n.locationId ? locName(n.locationId) : "", action: inboxAction(n.action),
  }));
  for (const n of myNotifications()) {
    if (n.kind === "security-radio" && !SecurityRadio.allowed()) continue;
    const ann = announcementIdInNotice(n) || announcementForNotice(n, announcements)?.id;
    if (ann && shown.has(ann)) continue;   // the announcement itself stands for it
    items.push({ key: `note:${n.id}`, kind: "note", id: n.id, title: n.title, body: n.body || "", at: n.at, urgent: n.kind === "security" || n.kind === "security-radio",
      unread: !n.read, place: "", action: n.kind === "security-radio" ? null : inboxAction(n.link), note: n });
  }
  return items.filter((i) => !inboxHidden(i.key)).sort((a, b) => new Date(b.at) - new Date(a.at));
}
/** New ones in order of what needs attention: important, then a step to take, then newest. */
const inboxRank = (i) => (i.urgent ? 0 : i.action && i.action.label !== "Open" ? 1 : 2);
const inboxNew = () => inboxItems().filter((i) => i.unread).sort((a, b) => inboxRank(a) - inboxRank(b) || new Date(b.at) - new Date(a.at));
const inboxFind = (key) => inboxItems().find((i) => i.key === key);

function inboxRow(i) {
  const tags = [i.urgent && html`<span class="tag warn">Important</span>`, i.action && i.action.label !== "Open" && html`<span class="tag">${i.action.label}</span>`,
    inboxSaved(i.key) && html`<span class="tag ok">${icon("bookmark")}Saved</span>`, inboxReminder(i.key) && html`<span class="tag">${icon("clock")}${fmtShort(inboxReminder(i.key).at)} ${fmtTime(inboxReminder(i.key).at)}</span>`].filter(Boolean);
  return html`<div class="row inbox-row ${i.unread ? "unread" : ""}" data-key="${i.key}">
    <button type="button" class="inbox-open" data-act="inbox-open" data-key="${i.key}">
      <span class="lead-ic">${icon(i.kind === "news" ? "bell" : i.note?.kind === "chat" ? "chat" : i.note?.kind === "serve" ? "hand" : i.note?.kind === "event" ? "calendar" : "bell")}${i.unread ? html`<span class="inbox-dot" aria-hidden="true"></span>` : ""}</span>
      <span class="body"><span class="t">${i.unread ? html`<span class="sr">Unread: </span>` : ""}${i.title}</span>
        <span class="s">${[ago(i.at), i.place].filter(Boolean).join(" · ")}</span>
        ${tags.length ? html`<span class="row-tags">${tags}</span>` : ""}</span></button>
    <button type="button" class="icon-btn inbox-more" data-act="inbox-menu" data-key="${i.key}" aria-label="More for ${i.title}">${icon("dots")}</button>
  </div>`;
}

Screens.alerts = () => {
  const all = inboxItems(), fresh = inboxNew(), saved = all.filter((i) => !i.unread && inboxSaved(i.key));
  const earlier = all.filter((i) => !i.unread && !inboxSaved(i.key));
  return {
    title: "Notifications", back: "home", tab: "home",
    body: html`<section class="sec"><div class="sec-head"><h2>New</h2>${fresh.length > 1 ? html`<button class="btn ghost sm" data-act="inbox-read-all">Mark all read</button>` : ""}</div>
        <div class="rows">${fresh.length ? fresh.map(inboxRow) : empty("You're all caught up. New announcements and notifications show here until you read them.")}</div></section>
      ${saved.length ? html`<section class="sec"><h2 class="sec-head">Saved</h2><div class="rows">${saved.map(inboxRow)}</div></section>` : ""}
      <div class="btns" style="margin-top:18px"><a class="btn ghost block" href="#alerts-earlier">${icon("inbox")}Earlier notifications${earlier.length ? ` (${earlier.length})` : ""}</a></div>`,
  };
};
Screens["alerts-earlier"] = () => {
  const earlier = inboxItems().filter((i) => !i.unread && !inboxSaved(i.key));
  return {
    title: "Earlier notifications", back: "alerts", tab: "home",
    body: html`<p class="faint">Ones you've read. Save one to keep it on the first page, or delete the ones you're done with.</p>
      <section class="sec"><div class="sec-head"><h2>Read</h2>${earlier.length ? html`<button class="btn ghost sm" data-act="inbox-clear-read">Delete all read</button>` : ""}</div>
      <div class="rows">${earlier.length ? earlier.map(inboxRow) : empty("Nothing here yet.")}</div></section>`,
  };
};

/** Marks one item read: the announcement as seen, and any notification about it. */
function inboxMarkRead(i, read = true) {
  if (i.kind === "news") {
    const seen = S.state.seen, at = seen.indexOf(i.id);
    if (read && at < 0) seen.push(i.id); else if (!read && at >= 0) seen.splice(at, 1);
    myNotifications().filter((n) => announcementIdInNotice(n) === i.id).forEach((n) => { n.read = read; });
  } else if (i.note) i.note.read = read;
}

Actions["inbox-open"] = (el) => {
  const i = inboxFind(el.dataset.key);
  if (!i) return;
  if (i.kind === "news") { go(`news-${i.id}`); return; }
  Actions["notes-open"]({ dataset: { id: i.id } });
};
Actions["inbox-read-all"] = () => { inboxNew().forEach((i) => inboxMarkRead(i)); S.save(); render(); toast("All marked read"); };
Actions["inbox-clear-read"] = () => {
  const read = inboxItems().filter((i) => !i.unread && !inboxSaved(i.key));
  read.forEach((i) => inboxDelete(i, true)); S.save(); render(); toast(`Deleted ${plural(read.length, "notification")}`);
};

function inboxDelete(i, quiet = false) {
  const box = inboxOf();
  box.saved = box.saved.filter((k) => k !== i.key);
  if (i.kind === "note") S.state.notifications = S.state.notifications.filter((n) => n.id !== i.id);
  else { if (!box.hidden.includes(i.key)) box.hidden.push(i.key); inboxMarkRead(i); }
  inboxCancelReminder(i.key);
  if (!quiet) { S.save(); toast("Deleted"); }
}

/** The menu for one item: open its step, save, remind me, add to calendar, mark read or unread, delete. */
Actions["inbox-menu"] = (el) => {
  const i = inboxFind(el.dataset.key);
  if (!i) return;
  openSheet(i.title, html`<div class="rows">${inboxMenuRows(i)}</div>`);
};
function inboxMenuRows(i) {
  const b = (act, ic, t, s = "") => html`<button type="button" class="row" data-act="${act}" data-key="${i.key}"><span class="lead-ic">${icon(ic)}</span><span class="body"><span class="t">${t}</span>${s ? html`<span class="s">${s}</span>` : ""}</span></button>`;
  const rem = inboxReminder(i.key);
  return html`${i.action ? b("inbox-do", "next", i.action.label) : ""}
    ${b("inbox-save", "bookmark", inboxSaved(i.key) ? "Remove from saved" : "Save", inboxSaved(i.key) ? "" : "Keep it on the first page")}
    ${b("inbox-remind", "clock", rem ? "Change the reminder" : "Remind me", rem ? `${fmtShort(rem.at)} at ${fmtTime(rem.at)}` : "")}
    ${b("inbox-calendar", "calendar", "Add to calendar", i.action?.event ? `${fmtShort(i.action.event.start)} at ${fmtTime(i.action.event.start)}` : "")}
    ${b("inbox-toggle-read", i.unread ? "check" : "eye", i.unread ? "Mark as read" : "Mark as unread")}
    ${b("inbox-delete", "trash", "Delete")}`;
}
/** The buttons under an open announcement or notification. */
function inboxButtons(i) {
  if (!i) return "";
  const rem = inboxReminder(i.key);
  return html`<div class="btns inbox-btns">
    ${i.action ? html`<a class="btn" href="#${i.action.to}" data-act="inbox-do" data-key="${i.key}">${icon(i.action.event ? "calendar" : "next")}${i.action.label}</a>` : ""}
    <button type="button" class="btn ghost sm" data-act="inbox-save" data-key="${i.key}" aria-pressed="${inboxSaved(i.key)}">${icon("bookmark")}${inboxSaved(i.key) ? "Saved" : "Save"}</button>
    <button type="button" class="btn ghost sm" data-act="inbox-remind" data-key="${i.key}">${icon("clock")}${rem ? `Reminder ${fmtShort(rem.at)} ${fmtTime(rem.at)}` : "Remind me"}</button>
    <button type="button" class="btn ghost sm" data-act="inbox-calendar" data-key="${i.key}">${icon("calendar")}Add to calendar</button>
    <button type="button" class="btn ghost sm" data-act="inbox-delete" data-key="${i.key}">${icon("trash")}Delete</button>
  </div>
  ${i.action ? html`<p class="faint inbox-hint">Tip: tap twice on the message to ${i.action.label.toLowerCase()}.</p>` : ""}`;
}

Actions["inbox-do"] = (el) => {
  const i = inboxFind(el.dataset.key);
  if (!i?.action) return;
  inboxMarkRead(i); S.save(); closeSheet(true);
  go(i.action.to);
};
Actions["inbox-save"] = (el) => {
  const box = inboxOf(), key = el.dataset.key, on = !box.saved.includes(key);
  box.saved = on ? [...box.saved, key] : box.saved.filter((k) => k !== key);
  S.save(); closeSheet(true); render(); toast(on ? "Saved. It stays on the first page of Notifications." : "Removed from saved");
};
Actions["inbox-toggle-read"] = (el) => {
  const i = inboxFind(el.dataset.key);
  if (!i) return;
  inboxMarkRead(i, i.unread); S.save(); closeSheet(true); render();
};
Actions["inbox-delete"] = (el) => {
  const i = inboxFind(el.dataset.key);
  if (!i) return;
  inboxDelete(i); closeSheet(true);
  if (/^#news-/.test(location.hash)) go("alerts"); else render();
};

// ----- Remind me -----
// Reminders come back as a new notification at the chosen time while the app is open, or the next time it opens.
const inboxReminders = () => (S.state.inboxReminders ||= []);
const inboxReminder = (key) => inboxReminders().find((r) => r.key === key && r.userId === S.me().id && r.churchId === S.state.current);
function inboxCancelReminder(key) { S.state.inboxReminders = inboxReminders().filter((r) => !(r.key === key && r.userId === S.me().id && r.churchId === S.state.current)); }

function reminderChoices(i) {
  const now = new Date(), at = (d, h, m = 0) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x; };
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
  const list = [["In 1 hour", new Date(now.getTime() + 3600e3)]];
  if (now.getHours() < 18) list.push(["This evening", at(now, 19)]);
  list.push(["Tomorrow morning", at(tomorrow, 9)]);
  const e = i.action?.event;
  if (e) {
    const start = new Date(e.start);
    const dayBefore = at(new Date(start.getTime() - DAY), 9);
    if (dayBefore > now) list.push([`The day before (${fmtShort(dayBefore)})`, dayBefore]);
    const twoBefore = new Date(start.getTime() - 2 * 3600e3);
    if (twoBefore > now) list.push(["2 hours before it starts", twoBefore]);
  }
  return list;
}
Actions["inbox-remind"] = (el) => {
  const i = inboxFind(el.dataset.key);
  if (!i) return;
  const rem = inboxReminder(i.key);
  openSheet("Remind me", html`<div class="rows">${reminderChoices(i).map(([l, d]) => html`<button type="button" class="row" data-act="inbox-remind-set" data-key="${i.key}" data-at="${d.toISOString()}"><span class="lead-ic">${icon("clock")}</span><span class="body"><span class="t">${l}</span><span class="s">${fmtWhen(d)}</span></span></button>`)}</div>
    <form data-form="inbox-remind-at" data-key="${i.key}" class="inbox-remind-at" novalidate><label class="field"><span class="flabel">Or pick a time</span><input type="datetime-local" name="at" required></label><button class="btn" type="submit">Set reminder</button></form>
    ${rem ? html`<div class="btns"><button type="button" class="btn ghost" data-act="inbox-remind-off" data-key="${i.key}">Cancel the reminder for ${fmtWhen(rem.at)}</button></div>` : ""}`);
};
function inboxSetReminder(key, when) {
  const i = inboxFind(key);
  if (!i || isNaN(when) || when <= new Date()) return toast("Pick a time later than now");
  inboxCancelReminder(key);
  inboxReminders().push({ id: uid(), key, userId: S.me().id, churchId: S.state.current, at: when.toISOString(), title: i.title, body: i.body.slice(0, 140),
    link: i.kind === "news" ? `#news-${i.id}` : i.action ? `#${i.action.to}` : "#alerts" });
  S.save(); closeSheet(true); render(); toast(`We'll remind you ${fmtWhen(when)}`);
}
Actions["inbox-remind-set"] = (el) => inboxSetReminder(el.dataset.key, new Date(el.dataset.at));
Forms["inbox-remind-at"] = (d, f) => {
  const [day, hm] = String(d.at || "").split("T");
  if (!day || !hm) return formError(f, "Pick a day and time.");
  const [y, m, dd] = day.split("-").map(Number), [h, mi] = hm.split(":").map(Number);
  inboxSetReminder(f.dataset.key, new Date(y, m - 1, dd, h, mi));
};
Actions["inbox-remind-off"] = (el) => { inboxCancelReminder(el.dataset.key); S.save(); closeSheet(true); render(); toast("Reminder canceled"); };
function runInboxReminders() {
  if (!S.state?.inboxReminders?.length || !S.church()) return;
  const now = Date.now(), due = S.state.inboxReminders.filter((r) => new Date(r.at).getTime() <= now && r.userId === S.me().id && r.churchId === S.state.current);
  if (!due.length) return;
  S.state.inboxReminders = S.state.inboxReminders.filter((r) => !due.includes(r));
  due.forEach((r) => notify(r.userId, { kind: "reminder", title: `Reminder: ${r.title}`, body: r.body, link: r.link }, r.churchId));
  S.save(); render();
}
setInterval(() => { try { runInboxReminders(); } catch (e) { console.error(e); } }, 30e3);
setTimeout(() => { try { runInboxReminders(); } catch { /* the store isn't ready yet; the next tick runs them */ } }, 3000);

// ----- Add to calendar -----
// An event's own time when it leads to one; otherwise a 30-minute block at the reminder's time, or tomorrow morning.
Actions["inbox-calendar"] = (el) => {
  const i = inboxFind(el.dataset.key);
  if (!i) return;
  const e = i.action?.event, rem = inboxReminder(i.key);
  const start = e ? new Date(e.start) : rem ? new Date(rem.at) : (() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d; })();
  const end = e ? new Date(e.end) : new Date(start.getTime() + 30 * 60e3);
  const title = e ? e.title : i.title, where = e ? fullAddress(e) : "", details = e ? e.description || i.body : i.body;
  openSheet("Add to calendar", html`<p class="faint">${title}, ${fmtWhen(start)}${e ? "" : ". Change the time in your calendar if you like."}</p>
    <div class="rows"><button type="button" class="row" data-act="inbox-ics" data-key="${i.key}" data-start="${start.toISOString()}" data-end="${end.toISOString()}"><span class="lead-ic">${icon("download")}</span><span class="body"><span class="t">Apple, Outlook or another calendar</span><span class="s">Downloads a calendar file to open</span></span></button>
      <a class="row" href="${gcalLink(title, start, end, details, where)}" target="_blank" rel="noopener"><span class="lead-ic">${icon("calendar")}</span><span class="body"><span class="t">Google Calendar</span></span>${icon("chev")}</a></div>`);
};
Actions["inbox-ics"] = (el) => {
  const i = inboxFind(el.dataset.key);
  if (!i) return;
  const e = i.action?.event, title = e ? e.title : i.title;
  const stamp = (d) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (c) => `\\${c}`);
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Our Faithful Church//EN", "BEGIN:VEVENT", `UID:${i.key.replace(":", "-")}@ourfaithful.church`, `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(el.dataset.start)}`, `DTEND:${stamp(el.dataset.end)}`, `SUMMARY:${esc(title)}`, `DESCRIPTION:${esc(`${e?.description || i.body}\n\n${S.church().name}`)}`,
    e ? `LOCATION:${esc(fullAddress(e))}` : "", "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
  saveFile(`${title.replace(/[^\w ]+/g, "").trim().slice(0, 40) || "reminder"}.ics`, new Blob([ics], { type: "text/calendar" }));
  closeSheet(true);
};

// ----- Tap twice on an open notification to take its step -----
let inboxTap = { at: 0, key: "" };
document.addEventListener("pointerup", (ev) => {
  const box = ev.target.closest?.("[data-dbl-key]");
  if (!box || ev.target.closest("a, button, input, textarea, select")) return;
  const now = Date.now(), key = box.dataset.dblKey;
  if (inboxTap.key === key && now - inboxTap.at < 400) { inboxTap = { at: 0, key: "" }; try { getSelection().removeAllRanges(); } catch { /* nothing selected */ } Actions["inbox-do"]({ dataset: { key } }); return; }
  inboxTap = { at: now, key };
});
