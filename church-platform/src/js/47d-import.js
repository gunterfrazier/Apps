// ---------- Moving a church in: import people, households, groups and past gifts, and merge duplicates ----------
// Admin, Import (#admin-import) takes a CSV file exported from another church app (Planning Center, Breeze, Tithely,
// ChurchTrac, a spreadsheet): pick what's in it, match its columns to ours, check a preview that shows every problem and
// every person who may already be here, then import. Two kinds of file:
//  - People: one row per person. Rows with the same household go together as one family, with its children (name,
//    birthday, allergies) and other adults. A Groups column (several separated by ";") adds people to classes and
//    groups that already exist here. People come in without accounts, the way first-time families at the kiosk do,
//    so they're on rosters, check-in and follow-up straight away and become members when they join in the app.
//  - Past gifts: one row per gift, for giving history and year-end statements. Money doesn't move.
// Recurring gifts can't be moved: the card or bank details stay with the old payment provider. The guide on the import
// page says how to ask givers to set them up again.
// Admin, Duplicates (#admin-duplicates) finds people entered twice (same email, phone or name) and merges a record
// without an account into another, carrying family, pickups, check-ins, groups, gifts and follow-up across.

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes. */
function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  const s = String(text || "").replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim()));
}

const IMPORT_TYPES = {
  people: { label: "People and households", perm: () => S.can("manage.people") && S.canAny(["checkin.station", "manage.followup"]),
    fields: [["name", "Full name", /^(full ?name|name|display ?name)$/i], ["first", "First name", /first|given/i], ["last", "Last name", /last|surname|family ?name$/i],
      ["email", "Email", /e-?mail/i], ["phone", "Phone", /phone|mobile|cell/i], ["birth", "Birthday", /birth|dob/i],
      ["household", "Household", /household|family( id| name)?$|home ?id/i], ["kind", "Adult or child", /adult|child|kind|type|member ?type|grade/i],
      ["allergies", "Allergies", /allerg/i], ["groups", "Groups or classes", /group|class|team/i]] },
  gifts: { label: "Past gifts", perm: () => S.can("view.giving"),
    fields: [["date", "Date", /date|received|given/i], ["name", "Giver's name", /name|donor|giver|contributor/i], ["email", "Giver's email", /e-?mail/i],
      ["amount", "Amount", /amount|total|gift/i], ["fund", "Fund", /fund|designation|category/i], ["method", "Method", /method|payment|type/i],
      ["checkNo", "Check number", /check|cheque/i], ["memo", "Memo", /memo|note/i]] },
};
const imp = { type: "", headers: [], rows: [], map: {}, dupes: {}, done: null, file: "" };
const impVal = (row, f) => { const i = imp.map[f]; return i === "" || i == null ? "" : String(row[+i] ?? "").trim(); };
const isoFrom = (v) => {
  const s = String(v || "").trim(); if (!s) return "";
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s); if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s); if (m) { const y = m[3].length === 2 ? (+m[3] > 30 ? `19${m[3]}` : `20${m[3]}`) : m[3]; return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`; }
  const d = new Date(s); return isNaN(d) ? "" : d.toISOString().slice(0, 10);
};

/** Everyone already at this church who an imported person could be: members and people without accounts. */
function peopleHere() {
  const c = S.church();
  return [...S.members().map((m) => S.user(m.userId)), ...Object.values(S.state.users).filter((u) => u.guestOf?.includes(c.id))].filter(Boolean);
}
/** Someone already here with the same email, phone or name. */
function matchPerson({ name, email, phone }, pool = peopleHere()) {
  const e = String(email || "").toLowerCase(), p = digits(phone || ""), n = String(name || "").trim().toLowerCase();
  return pool.find((u) => e && String(u.email || "").toLowerCase() === e) || pool.find((u) => p.length >= 7 && digits(u.phone || "") === p) || pool.find((u) => n && u.name.toLowerCase() === n) || null;
}

/** The import worked out from the file: households (people) or gifts, each with its problems. */
function importPlan() {
  const c = S.church();
  if (imp.type === "gifts") {
    const pool = peopleHere();
    return imp.rows.map((r, i) => {
      const date = isoFrom(impVal(r, "date")), amount = Math.round(parseFloat(impVal(r, "amount").replace(/[^0-9.-]/g, "")) * 100) / 100, name = impVal(r, "name") || "Anonymous";
      const fundName = impVal(r, "fund"), fund = c.funds.find((f) => f.name.toLowerCase() === fundName.toLowerCase());
      const errors = [!date && "no date", !(amount > 0) && "no amount"].filter(Boolean), warns = [fundName && !fund && `fund "${fundName}" isn't here, so it goes to ${c.funds[0]?.name}`].filter(Boolean);
      return { line: i + 2, date, amount, name, email: impVal(r, "email"), fundId: (fund || c.funds[0])?.id, method: impVal(r, "method").toLowerCase().includes("cash") ? "cash" : impVal(r, "method").toLowerCase().includes("check") ? "check" : "other",
        checkNo: impVal(r, "checkNo"), memo: impVal(r, "memo"), who: matchPerson({ name, email: impVal(r, "email") }, pool), errors, warns };
    });
  }
  const people = imp.rows.map((r, i) => {
    const name = impVal(r, "name") || [impVal(r, "first"), impVal(r, "last")].filter(Boolean).join(" ");
    const birth = isoFrom(impVal(r, "birth")), age = birth ? ageFrom(birth) : null, kindRaw = impVal(r, "kind").toLowerCase();
    const child = /child|kid|student|minor|grade|infant|toddler/.test(kindRaw) || (!/adult|parent|head|spouse/.test(kindRaw) && age != null && age < 18);
    return { line: i + 2, name, last: impVal(r, "last") || name.split(" ").slice(-1)[0], email: impVal(r, "email"), phone: impVal(r, "phone"), birth, child,
      household: impVal(r, "household"), allergies: impVal(r, "allergies"), groups: impVal(r, "groups").split(/[;|]/).map((g) => g.trim()).filter(Boolean),
      errors: [!name && "no name", impVal(r, "birth") && !birth && "a birthday it can't read"].filter(Boolean) };
  });
  // Households: the Household column, or else each adult on their own, with children joining the adult above them.
  const homes = []; let last = null;
  people.forEach((p) => {
    const key = p.household ? `h:${p.household.toLowerCase()}` : null;
    let home = key && homes.find((h) => h.key === key);
    if (!home && !key && p.child && last && last.people[0].last.toLowerCase() === p.last.toLowerCase()) home = last;
    if (!home) { home = { key: key || `p:${p.line}`, name: p.household || "", people: [] }; homes.push(home); }
    home.people.push(p); last = home;
  });
  const pool = peopleHere(), groups = S.visible("gatherings", { ignoreCampus: true });
  homes.forEach((h) => {
    h.people.sort((a, b) => a.child - b.child);
    const head = h.people[0];
    h.name ||= `The ${head.last} family`;
    h.errors = [...h.people.flatMap((p) => p.errors.map((e) => `line ${p.line}: ${e}`)), head.child && "no adult in this household"].filter(Boolean);
    h.match = head.child ? null : matchPerson(head, pool);
    h.unknownGroups = [...new Set(h.people.flatMap((p) => p.groups))].filter((g) => !groups.some((x) => x.name.toLowerCase() === g.toLowerCase()));
  });
  return homes;
}

/** Brings the planned households in. Returns counts for the summary. */
function importPeople(homes) {
  const c = S.church(), out = { added: 0, merged: 0, skipped: 0, people: 0, groups: 0 }, groups = S.visible("gatherings", { ignoreCampus: true });
  const stamp = new Date().toISOString();
  homes.forEach((h, i) => {
    if (h.errors.length) { out.skipped++; return; }
    const choice = imp.dupes[i] || (h.match ? "merge" : "new");
    if (choice === "skip") { out.skipped++; return; }
    const head = h.people[0], member = (p) => ({ id: uid(), name: p.name, kind: p.child ? "child" : "adult", birth: p.birth || "", allergies: p.allergies || "", notes: "" });
    let id;
    if (choice === "merge" && h.match) {
      id = h.match.id;
      const u = id === S.me().id ? null : S.user(id), fam = id === S.me().id ? S.me().household : (u.family ||= []);
      h.people.slice(1).forEach((p) => { if (!fam.some((x) => x.name.toLowerCase() === p.name.toLowerCase())) { fam.push(member(p)); out.people++; } });
      if (u && u.guestOf) { if (!u.email && head.email) u.email = head.email; if (!u.phone && head.phone) u.phone = head.phone; }
      out.merged++;
    } else {
      id = `g-${uid()}`;
      S.state.users[id] = { id, name: head.name, household: h.name, phone: head.phone, email: head.email, family: h.people.slice(1).map(member), pickups: [], guestOf: [c.id], imported: stamp };
      out.added++; out.people += h.people.length;
    }
    const fam = familyOf(id);
    if (S.can("manage.classes")) h.people.forEach((p, k) => p.groups.forEach((gname) => {
      const g = groups.find((x) => x.name.toLowerCase() === gname.toLowerCase()); if (!g) return;
      const childId = k === 0 && !p.child ? null : fam.find((x) => x.name.toLowerCase() === p.name.toLowerCase())?.id || null;
      if (!g.members.some((m) => m.userId === id && (m.childId || null) === childId)) { g.members.push({ id: uid(), userId: id, childId, status: "in", at: stamp, imported: true }); out.groups++; }
    }));
  });
  S.save();
  logActivity(`Imported ${plural(out.added, "household")}${out.merged ? ` and added to ${plural(out.merged, "household")} already here` : ""} from ${imp.file || "a file"}`, "people");
  return out;
}
function importGifts(list) {
  const out = { added: 0, skipped: 0, total: 0 }, stamp = new Date().toISOString();
  list.forEach((g) => {
    if (g.errors.length) { out.skipped++; return; }
    S.add("gifts", { by: g.who?.id || `guest-${slugify(g.name)}`, name: g.who?.name || g.name, fundId: g.fundId, category: "tithe", amount: g.amount, frequency: "once", method: g.method,
      checkNo: g.checkNo, memo: g.memo, at: `${g.date}T12:00:00.000Z`, status: "paid", recordedBy: S.me().id, imported: stamp, taxDeductible: true });
    out.added++; out.total += g.amount;
  });
  logActivity(`Imported ${plural(out.added, "past gift")} (${money(out.total)}) from ${imp.file || "a file"}`, "sensitive-finance");
  return out;
}

AdminScreens.import = () => {
  const can = Object.entries(IMPORT_TYPES).filter(([, t]) => t.perm());
  if (!S.isMember() || !can.length) return guard("manage.people");
  const T = IMPORT_TYPES[imp.type];
  const guide = html`<details class="panel" style="margin-top:14px"><summary><b>Moving from another church app</b></summary>
    <ol style="padding-left:1.2em;line-height:1.5">
      <li>In your old app, export people as a CSV file: Planning Center (People, Lists, Export), Breeze or Tithely ChMS (People, Export), ChurchTrac (Reports, People), or save a spreadsheet as CSV.</li>
      <li>Keep a Household or Family column so parents and children come in together, and a Birthday column so kids go to the right room.</li>
      <li>Import people first, then past gifts, so gifts find their givers.</li>
      <li><b>Recurring gifts can't be moved.</b> The card or bank details stay with the old provider. Connect your payment provider here, then email your recurring givers (Admin, Email people) to set their gift up again under Give, and stop the old one after the first gift arrives here.</li>
      <li>Giving history comes in for reports and year-end statements; no money moves.</li>
    </ol></details>`;
  let body;
  if (imp.done) {
    const d = imp.done;
    body = html`<div class="panel" style="margin-top:16px"><p style="margin-top:0"><b>Imported.</b> ${imp.type === "gifts" ? `${plural(d.added, "gift")}, ${money(d.total)} in all.` : `${plural(d.added, "new household")}, ${plural(d.people, "person", "people")}${d.merged ? `, ${plural(d.merged, "household")} added to people already here` : ""}${d.groups ? `, ${plural(d.groups, "place")} in groups and classes` : ""}.`}${d.skipped ? ` ${d.skipped} skipped.` : ""}</p>
      <div class="btns"><a class="btn sm" href="#${imp.type === "gifts" ? "admin-giving" : "admin-duplicates"}">${imp.type === "gifts" ? "See giving" : "Check for duplicates"}</a><button class="btn ghost sm" data-act="import-reset">Import another file</button></div></div>`;
  } else if (!imp.rows.length) {
    body = html`${guide}<form class="panel" data-form="import-none" novalidate>
      <label class="field" style="margin-top:0"><span>What's in the file</span><select data-change="import-type">${can.map(([k, t]) => html`<option value="${k}" ${attr(k === (imp.type || can[0][0]), "selected")}>${t.label}</option>`)}</select></label>
      <label class="field"><span>CSV file</span><input type="file" accept=".csv,text/csv" data-change="import-file"><small>The first row should be the column names.</small></label></form>`;
  } else {
    const plan = importPlan(), bad = plan.filter((x) => x.errors.length).length;
    const mapRow = ([k, label]) => html`<label class="field"><span>${label}</span><select data-change="import-map" data-f="${k}"><option value="">Not in this file</option>${imp.headers.map((h, i) => html`<option value="${i}" ${attr(String(imp.map[k]) === String(i), "selected")}>${h}</option>`)}</select></label>`;
    const preview = imp.type === "gifts"
      ? html`<div class="table-wrap"><table class="mini-table"><thead><tr><th>Line</th><th>Date</th><th>Giver</th><th>Amount</th><th>Fund</th><th></th></tr></thead><tbody>${plan.slice(0, 50).map((g) => html`<tr><td>${g.line}</td><td>${g.date}</td><td>${g.name}${g.who ? html` <span class="tag ok">here</span>` : ""}</td><td>${g.amount > 0 ? money(g.amount) : ""}</td><td>${fundName(g.fundId)}</td><td>${g.errors.length ? html`<span class="tag warn">${g.errors.join(", ")}</span>` : g.warns.join("; ")}</td></tr>`)}</tbody></table></div>`
      : html`<div class="rows">${plan.slice(0, 60).map((h, i) => html`<div class="row import-home"><span class="body"><span class="t">${h.name}</span>
          <span class="s">${h.people.map((p) => `${p.name}${p.child ? ` (child${p.birth ? `, ${ageFrom(p.birth)}` : ""})` : ""}`).join(", ")}</span>
          ${h.errors.length ? html`<span class="s warn-text">${h.errors.join("; ")}. Not imported.</span>` : ""}
          ${h.unknownGroups.length ? html`<span class="s faint">Not found here, so skipped: ${h.unknownGroups.join(", ")}</span>` : ""}
          ${!S.can("manage.classes") && h.people.some((p) => p.groups.length) ? html`<span class="s faint">Groups are skipped: adding people to classes and groups needs "Create and schedule classes and groups".</span>` : ""}</span>
          ${h.match && !h.errors.length ? html`<label class="import-dupe"><span class="faint">Looks like ${h.match.name}</span><select data-change="import-dupe" data-i="${i}">${[["merge", "Add to them"], ["new", "Import as new"], ["skip", "Skip"]].map(([v, l]) => html`<option value="${v}" ${attr((imp.dupes[i] || "merge") === v, "selected")}>${l}</option>`)}</select></label>` : ""}</div>`)}</div>`;
    body = html`<p class="muted" style="margin-top:14px">${imp.file}: ${plural(imp.rows.length, "row")}. ${T.label}.</p>
      <section class="sec"><h2 class="sec-head">Match the columns</h2><div class="panel import-map">${T.fields.map(mapRow)}</div></section>
      <section class="sec"><h2 class="sec-head">Preview</h2>
        <p>${imp.type === "gifts" ? plural(plan.length, "gift") : `${plural(plan.length, "household")}, ${plural(plan.reduce((n, h) => n + h.people.length, 0), "person", "people")}`}${bad ? html`. <b>${bad} with problems won't be imported</b>` : ""}${imp.type !== "gifts" && plan.some((h) => h.match) ? `. ${plural(plan.filter((h) => h.match).length, "household")} may already be here.` : ""}</p>
        ${preview}${plan.length > 60 ? html`<p class="faint">And ${plan.length - 60} more.</p>` : ""}</section>
      <div class="btns"><button class="btn" data-act="import-go" ${attr(bad === plan.length, "disabled")}>Import ${plural(plan.length - bad, imp.type === "gifts" ? "gift" : "household")}</button><button class="btn ghost" data-act="import-reset">Start over</button></div>`;
  }
  return { title: "Import", back: "admin", body };
};
Inputs["import-type"] = (el) => { imp.type = el.value; };
Inputs["import-file"] = (el) => {
  const file = el.files?.[0]; if (!file) return;
  imp.type ||= Object.entries(IMPORT_TYPES).find(([, t]) => t.perm())?.[0];
  if (file.size > 10 * 1024 * 1024) { toast("That file is over 10 MB. Split it into smaller files."); return; }
  const r = new FileReader();
  r.onload = () => {
    const rows = parseCsv(r.result);
    if (rows.length < 2) { toast("That file has no rows under its column names."); return; }
    const [headers, ...data] = rows, map = {};
    IMPORT_TYPES[imp.type].fields.forEach(([k, , re]) => { const i = headers.findIndex((h, n) => re.test(h.trim()) && !Object.values(map).includes(n)); if (i >= 0) map[k] = i; });
    if (map.name != null && (map.first != null || map.last != null) && /^name$/i.test(headers[map.name]) === false) delete map.name;
    Object.assign(imp, { headers: headers.map((h) => h.trim() || "(blank)"), rows: data.slice(0, 5000), map, dupes: {}, done: null, file: file.name });
    render();
  };
  r.readAsText(file);
};
Inputs["import-map"] = (el) => { imp.map[el.dataset.f] = el.value; render(); };
Inputs["import-dupe"] = (el) => { imp.dupes[el.dataset.i] = el.value; };
Actions["import-reset"] = () => { Object.assign(imp, { headers: [], rows: [], map: {}, dupes: {}, done: null, file: "" }); render(); };
Actions["import-go"] = () => {
  const plan = importPlan();
  imp.done = imp.type === "gifts" ? importGifts(plan) : importPeople(plan);
  imp.rows = []; render();
};

// ----- Duplicates -----
/** Groups of people here who look like the same household: [why, [people]]. */
function duplicateGroups() {
  const pool = peopleHere(), seen = new Set(), out = [];
  const keyed = (why, key) => { const by = new Map(); pool.forEach((u) => { const k = key(u); if (k) by.set(k, [...(by.get(k) || []), u]); }); by.forEach((list) => { const ids = list.map((u) => u.id).sort().join(); if (list.length > 1 && !seen.has(ids)) { seen.add(ids); out.push([why, list]); } }); };
  keyed("Same email", (u) => String(u.email || "").toLowerCase());
  keyed("Same phone", (u) => { const d = digits(u.phone || ""); return d.length >= 7 ? d.slice(-10) : ""; });
  keyed("Same name", (u) => u.name.trim().toLowerCase());
  return out.filter(([, list]) => list.some((u) => u.guestOf));
}
/** Moves everything of a record without an account onto another person, then removes it. */
function mergeInto(fromId, intoId) {
  const from = S.user(fromId), into = intoId === S.me().id ? S.me() : S.user(intoId);
  if (!from?.guestOf || !into || fromId === intoId) return false;
  const fam = intoId === S.me().id ? S.me().household : (into.family ||= []), pk = intoId === S.me().id ? (S.me().pickups ||= []) : (into.pickups ||= []);
  const idMap = {};
  (from.family || []).forEach((p) => { const same = fam.find((x) => x.name.toLowerCase() === p.name.toLowerCase()); if (same) { idMap[p.id] = same.id; if (!same.allergies && p.allergies) same.allergies = p.allergies; if (!same.birth && p.birth) same.birth = p.birth; } else fam.push(p); });
  (from.pickups || []).forEach((p) => { if (!pk.some((x) => x.name.toLowerCase() === p.name.toLowerCase())) pk.push(p); });
  if (into.guestOf) { into.email ||= from.email; into.phone ||= from.phone; }
  S.list("checkins").forEach((x) => { if (x.by === fromId) { x.by = intoId; if (idMap[x.childId]) x.childId = idMap[x.childId]; } });
  S.list("followups").forEach((f) => { if (f.personId === fromId) f.personId = intoId; });
  S.list("gifts").forEach((g) => { if (g.by === fromId) { g.by = intoId; g.name = into.name; } });
  S.visible("gatherings", { ignoreCampus: true }).forEach((g) => g.members.forEach((m) => { if (m.userId === fromId) { m.userId = intoId; if (idMap[m.childId]) m.childId = idMap[m.childId]; } }));
  delete S.state.users[fromId];
  S.save(); logActivity(`Merged ${from.name} into ${into.name}`, "people");
  return true;
}
AdminScreens.duplicates = () => {
  if (!S.isMember() || !S.can("manage.people")) return guard("manage.people");
  const groups = duplicateGroups();
  const who = (u) => u.guestOf ? `No account${u.imported ? ", imported" : u.firstVisit ? ", first visit" : ""}` : "Member";
  return { title: "Duplicates", back: "admin", body: html`<p class="muted" style="margin-top:14px">People who may have been entered twice. Merging moves a record without an account (from an import or a first visit) onto the other one, with their family, pickup list, check-ins, groups, gifts and follow-up.</p>
    ${groups.length ? groups.map(([why, list]) => html`<section class="sec"><h2 class="sec-head">${why}</h2><div class="rows">${list.map((u) => html`<div class="row"><span class="body"><span class="t">${u.name}</span><span class="s">${[who(u), u.email, u.phone, plural(familyOf(u.id).length, "family member")].filter(Boolean).join(" · ")}</span></span>
      ${u.guestOf ? html`<span class="row-acts">${list.filter((x) => x.id !== u.id).map((x) => html`<button class="btn ghost sm" data-act="dupe-merge" data-from="${u.id}" data-into="${x.id}">Merge into ${firstName(x.name)}${x.guestOf ? "" : " (member)"}</button>`)}</span>` : ""}</div>`)}</div>
      ${list.filter((u) => !u.guestOf).length > 1 ? html`<p class="faint">Two members can't be merged here: each has their own account. Ask which one they use.</p>` : ""}</section>`)
      : html`<div class="rows" style="margin-top:14px">${empty("No duplicates found.")}</div>`}` };
};
Actions["dupe-merge"] = (el) => {
  const from = S.user(el.dataset.from), into = S.user(el.dataset.into) || (el.dataset.into === S.me().id ? S.me() : null);
  if (!from || !into) return;
  openSheet(`Merge ${from.name}?`, html`<p style="margin-top:0">${from.name}'s family, pickup list, check-ins, groups, gifts and follow-up move to <b>${into.name}</b>, and ${from.name}'s separate record is removed. This can't be undone.</p>
    <div class="btns"><button class="btn" data-act="dupe-merge-yes" data-from="${from.id}" data-into="${into.id}">Merge</button><button class="btn ghost" data-act="close-sheet">Cancel</button></div>`);
};
Actions["dupe-merge-yes"] = (el) => { const ok = mergeInto(el.dataset.from, el.dataset.into); closeSheet(true); toast(ok ? "Merged" : "Those two can't be merged"); render(); };
