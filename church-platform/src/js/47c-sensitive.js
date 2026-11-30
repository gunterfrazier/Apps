// ---------- Sensitive records: who can see children's, prayer and finance records, and who has opened them ----------
// Three kinds of record need more care than the rest: children (allergies, care notes, pickup lists, check-in), private
// prayer requests, and money (gifts, givers, counts and deposits). This page shows, for each, the permissions that open
// it, every role and person who has one of them, and the history of who opened or downloaded those records. Opening one
// of their screens, or downloading from one, adds a line to the activity log (once per screen per sign-in, so the log
// stays readable). The database already limits who can read each kind of record (supabase/schema.sql, can()); the
// activity log can only be added to, never changed or deleted, so this history can't be tidied away.

const SENSITIVE_AREAS = [
  { id: "kids", label: "Children", icon: "kid", about: "Allergies, care notes, pickup lists, check-in and check-out",
    perms: ["checkin.station", "manage.people", "teach.classes", "lead.groups"],
    routes: [["admin-checkin", "Opened the check-in roster"], ["kiosk", "Opened the check-in kiosk"], ["household", null], ["admin-people", "Opened the people and families list"]] },
  { id: "prayer", label: "Private prayer requests", icon: "pray", about: "Requests sent only to the pastors, and connect cards",
    perms: ["manage.prayer"],
    routes: [["admin-prayer", "Opened private prayer requests"], ["admin-cards", "Opened connect cards"]] },
  { id: "finance", label: "Giving and finance", icon: "give", about: "Gifts and givers, funds, statements, offering counts and deposits",
    perms: ["view.giving", "count.offering", "deposit.offering", "take.payments"],
    routes: [["admin-giving", "Opened giving records"], ["treasurer", "Opened Finance"], ["reports-giving", "Opened the giving report"], ["offering", "Opened the offering count"]] },
];
/** Downloads from these screens are logged as well: [action, area, words]. */
const SENSITIVE_DOWNLOADS = [["statements-all", "finance", "Downloaded year-end giving statements"], ["statements-csv", "finance", "Downloaded all gifts (CSV)"]];

const sensitiveSeen = new Set();
/** One line in the activity log when someone opens a sensitive screen, once per screen per sign-in. */
function sensitiveNote(route) {
  if (!S.state?.current || !S.church() || !S.isMember() || SANDBOX === "demo") return;
  for (const a of SENSITIVE_AREAS) for (const [r, what] of a.routes) {
    if (!what || !(route === r || route.startsWith(`${r}-`))) continue;
    const key = `${S.state.current}|${S.me().id}|${r}`;
    if (sensitiveSeen.has(key)) return;
    sensitiveSeen.add(key);
    if (typeof logActivity === "function") logActivity(what, `sensitive-${a.id}`);
    return;
  }
}
addEventListener("hashchange", () => { try { sensitiveNote(location.hash.slice(1)); } catch (e) { console.error(e); } });
// A sensitive screen opened straight from a link or a reload counts too, once the church has loaded.
setTimeout(() => { try { sensitiveNote(location.hash.slice(1)); } catch (e) { console.error(e); } }, 3000);
document.addEventListener("click", (e) => {
  const el = e.target.closest?.("[data-act]"), d = el && SENSITIVE_DOWNLOADS.find(([act]) => act === el.dataset.act);
  if (d && typeof logActivity === "function") logActivity(d[2], `sensitive-${d[1]}`);
}, true);

/** Who holds a permission: [roles with it, people with it through their role or as primary]. */
function holdersOf(perms) {
  const c = S.church(), roles = c.roles.filter((r) => perms.some((p) => r.perms?.[p]));
  const roleIds = new Set(roles.map((r) => r.id));
  const people = S.members().filter((m) => roleIds.has(m.roleId) || m.userId === c.ownerId);
  return [roles, people];
}

AdminScreens.sensitive = () => {
  const stop = guard("manage.church"); if (stop) return stop;
  const log = S.list("activity").filter((a) => String(a.area || "").startsWith("sensitive-")).sort((a, b) => b.at.localeCompare(a.at));
  const permName = (p) => PERMS.find(([, k]) => k === p)?.[2] || p;
  return {
    title: "Sensitive records", back: "admin",
    body: html`<p class="muted" style="margin-top:14px">Who can open the records at ${S.church().name} that need the most care, and who has. Change who has each permission under Admin, People and roles.</p>
      ${SENSITIVE_AREAS.map((a) => {
        const [roles, people] = holdersOf(a.perms), mine = log.filter((x) => x.area === `sensitive-${a.id}`);
        return html`<section class="sec"><h2 class="sec-head">${icon(a.icon)} ${a.label}</h2><div class="panel">
          <p style="margin-top:0">${a.about}.</p>
          <p class="faint" style="margin:0 0 6px">Opened with any of: ${a.perms.map(permName).join("; ")}.</p>
          <p style="margin:0"><b>${plural(people.length, "person", "people")}</b>${roles.length ? `, through ${listJoin(roles.map((r) => r.name))}` : ""}${people.some((m) => m.userId === S.church().ownerId) ? ", plus the primary account holder" : ""}.</p>
          ${people.length ? html`<details style="margin-top:8px"><summary>Who</summary><div class="rows">${people.map((m) => html`<div class="row"><span class="body"><span class="t">${S.userName(m.userId)}</span><span class="s">${m.userId === S.church().ownerId ? "Primary account holder" : S.church().roles.find((r) => r.id === m.roleId)?.name || ""}</span></span></div>`)}</div></details>` : ""}
          <h3 class="sub-head">Recently opened</h3>
          ${mine.length ? html`<div class="rows">${mine.slice(0, 8).map((x) => html`<div class="row"><span class="body"><span class="t">${x.name || nameOf(x.by) || "Someone"}</span><span class="s">${x.what}, ${fmtWhen(x.at)}</span></span></div>`)}</div>`
            : html`<p class="faint" style="margin:0">Nobody has opened these records since the history started.</p>`}
        </div></section>`;
      })}
      <p class="faint">The full history is in Admin, Activity log. It can only be added to: nobody, including administrators, can change or remove a line.</p>`,
  };
};
