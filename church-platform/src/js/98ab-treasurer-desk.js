// ---------- The treasurer's desk: the accountant's view on a computer (#treasurer, at 1,100 px and wider) ----------
// On a computer, Treasurer & accounting's first tab becomes a desk built for keeping the books:
//   Top: the period's money in, money out and net, the balance of the funds in view, and what's waiting (expenses to
//     approve, offering batches to verify or deposit).
//   Left: the funds with their balances. Picking one narrows everything to that fund.
//   Middle: one ledger of gifts and expenses, newest first, with the balance after each line. A line at the top adds a gift
//     or an expense from the keyboard: Tab moves across, Enter adds it and starts the next, keeping the date, fund and
//     method. Arrow keys move through the ledger; / searches; N starts a new line.
//   Right: the line you picked, to correct, approve or remove; with nothing picked, the fund's summary and what's waiting.
// It uses the same records and rules as the rest of the treasurer pages. Gifts the payment processor recorded can't be
// changed in the app (the database only lets people correct gifts recorded by hand), so they open read-only.
// The other tabs (donations, expenses, budgets, reports) are unchanged; phones keep the phone layout.

const TD = { fund: "all", period: "ytd", kind: "all", q: "", sel: "", focusRow: false };
const TD_PERIODS = [["month", "This month"], ["last", "Last month"], ["quarter", "This quarter"], ["ytd", "This year"]];
const TD_KINDS = [["all", "Everything"], ["in", "Gifts"], ["out", "Expenses"], ["wait", "To approve"]];

/** The period's first day and the day after its last, as ISO days. */
function tdRange(p = TD.period) {
  const now = new Date(), y = +isoDay(now).slice(0, 4), m = +isoDay(now).slice(5, 7);
  const day = (yy, mm) => `${yy}-${String(mm).padStart(2, "0")}-01`;
  const next = (yy, mm) => (mm === 12 ? day(yy + 1, 1) : day(yy, mm + 1));
  if (p === "month") return [day(y, m), next(y, m)];
  if (p === "last") return m === 1 ? [day(y - 1, 12), day(y, 1)] : [day(y, m - 1), day(y, m)];
  if (p === "quarter") { const q = Math.floor((m - 1) / 3) * 3 + 1; return [day(y, q), q === 10 ? day(y + 1, 1) : day(y, q + 3)]; }
  return [day(y, 1), day(y + 1, 1)];
}
const tdInFund = (x) => TD.fund === "all" || x.fundId === TD.fund;

/** Every gift and expense as ledger lines: { key, kind: in|out, rec, date, name, fundId, what, method, ref, amount, editable, waiting }. */
function tdLines() {
  const c = S.church();
  const gifts = S.list("gifts").filter((g) => g.status !== "refunded" && g.status !== "test").map((g) => ({
    key: `g:${g.id}`, kind: "in", rec: g, date: isoDay(g.at), name: g.name || S.userName(g.by) || "Anonymous", fundId: g.fundId, what: giftCatLabel(g.category || "tithe", c),
    method: g.method || "card", ref: [g.checkNo && `#${g.checkNo}`, g.envelopeNo && `env ${g.envelopeNo}`].filter(Boolean).join(", "), amount: +g.amount || 0,
    editable: !!g.recordedBy, waiting: false }));
  const expenses = S.list("expenses").filter((e) => e.status !== "void").map((e) => ({
    key: `e:${e.id}`, kind: "out", rec: e, date: e.date || isoDay(e.at), name: e.payee || "Expense", fundId: e.fundId, what: deptLabel(e.department),
    method: e.method || "check", ref: e.refNo || "", amount: +e.amount || 0, editable: true, waiting: e.status === "pending-approval" }));
  return [...gifts, ...expenses];
}
/** The ledger as shown: in the period and fund, matching the kind and search, newest first, with the balance after each line. */
function tdLedger() {
  const c = S.church(), [from, to] = tdRange(), yearStart = `${isoDay(new Date()).slice(0, 4)}-01-01`;
  const all = tdLines().filter(tdInFund);
  // Opening balances are as of January 1, so the running balance is shown for periods inside this year.
  const opening = (c.funds || []).filter(tdInFund).reduce((n, f) => n + (+f.openingBalance || 0), 0);
  const counts = (x) => !x.waiting; // an expense waiting for approval hasn't left the fund yet
  let balance = from >= yearStart ? opening + all.filter((x) => x.date >= yearStart && x.date < from && counts(x)).reduce((n, x) => n + (x.kind === "in" ? x.amount : -x.amount), 0) : null;
  const inPeriod = all.filter((x) => x.date >= from && x.date < to).sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  for (const x of inPeriod) { if (balance !== null && counts(x)) balance += x.kind === "in" ? x.amount : -x.amount; x.balance = balance; }
  const q = TD.q.trim().toLowerCase();
  const shown = inPeriod.filter((x) => (TD.kind === "all" || (TD.kind === "wait" ? x.waiting : x.kind === TD.kind))
    && (!q || [x.name, x.what, fundName(x.fundId, c), x.ref, x.rec.memo, x.rec.description, money(x.amount)].join(" ").toLowerCase().includes(q))).reverse();
  const sum = (k) => inPeriod.filter((x) => x.kind === k && counts(x)).reduce((n, x) => n + x.amount, 0);
  return { shown, total: inPeriod.length, moneyIn: sum("in"), moneyOut: sum("out"), from, to };
}
/** Each fund's balance now: its opening balance plus this year's gifts, less this year's paid expenses. */
function tdBalances() {
  const c = S.church(), yearStart = `${isoDay(new Date()).slice(0, 4)}-01-01`, lines = tdLines().filter((x) => x.date >= yearStart && !x.waiting);
  return Object.fromEntries((c.funds || []).map((f) => [f.id, (+f.openingBalance || 0) + lines.filter((x) => x.fundId === f.id).reduce((n, x) => n + (x.kind === "in" ? x.amount : -x.amount), 0)]));
}

function treasurerDesk() {
  const c = S.church(), funds = c.funds || [], bal = tdBalances(), L = tdLedger();
  const fundBal = TD.fund === "all" ? Object.values(bal).reduce((n, v) => n + v, 0) : bal[TD.fund] || 0;
  const waitingExp = S.list("expenses").filter((e) => e.status === "pending-approval" && tdInFund(e));
  const batches = S.list("batches"), toVerify = batches.filter((b) => offerStatus(b) === "counted"), toDeposit = batches.filter((b) => offerStatus(b) === "verified");
  const sel = TD.sel && tdLines().find((x) => x.key === TD.sel);
  const periodLabel = TD_PERIODS.find(([k]) => k === TD.period)[1];
  const fund = funds.find((f) => f.id === TD.fund);
  const row = (x) => html`<tr class="${x.key === TD.sel ? "on" : ""} ${x.waiting ? "waiting" : ""}" data-act="td-pick" data-key="${x.key}" tabindex="0" aria-selected="${x.key === TD.sel}">
    <td class="td-date">${fmtShort(fromIsoDay(x.date))}</td>
    <td><b>${x.name}</b>${x.waiting ? html` <span class="tag warn">To approve</span>` : ""}<br><span class="faint">${x.what}${TD.fund === "all" ? ` · ${fundName(x.fundId, c)}` : ""}</span></td>
    <td class="faint">${payMethodFull(x.method)}${x.ref ? html`<br>${x.ref}` : ""}</td>
    <td class="num in">${x.kind === "in" ? money(x.amount) : ""}</td>
    <td class="num out">${x.kind === "out" ? money(x.amount) : ""}</td>
    <td class="num faint">${x.balance === null || x.balance === undefined ? "" : money(Math.round(x.balance * 100) / 100)}</td></tr>`;
  return html`
    <div class="td-stats">
      ${statTile(`In, ${periodLabel.toLowerCase()}`, money(Math.round(L.moneyIn)), fund ? fund.name : "All funds")}
      ${statTile(`Out, ${periodLabel.toLowerCase()}`, money(Math.round(L.moneyOut)), plural(L.shown.filter((x) => x.kind === "out").length, "expense"))}
      ${statTile("Net", `${L.moneyIn - L.moneyOut < 0 ? "−" : ""}${money(Math.abs(Math.round(L.moneyIn - L.moneyOut)))}`, periodLabel)}
      ${statTile(fund ? `${fund.name} balance` : "Balance, all funds", money(Math.round(fundBal)), "Opening balance, plus gifts, less paid expenses")}
      <button type="button" class="td-wait ${waitingExp.length + toVerify.length + toDeposit.length ? "" : "quiet"}" data-act="td-kind" data-kind="wait">
        <span class="t">Waiting</span><span class="s">${plural(waitingExp.length, "expense")} to approve</span>
        <span class="s">${plural(toVerify.length, "batch", "batches")} to verify, ${plural(toDeposit.length, "batch", "batches")} to deposit</span></button>
    </div>
    <div class="td">
      <nav class="td-funds" aria-label="Funds">
        <button class="row ${TD.fund === "all" ? "on" : ""}" data-act="td-fund" data-fund="all" aria-pressed="${TD.fund === "all"}"><span class="body"><span class="t">All funds</span><span class="s">${money(Math.round(Object.values(bal).reduce((n, v) => n + v, 0)))}</span></span></button>
        ${funds.map((f) => html`<button class="row ${TD.fund === f.id ? "on" : ""}" data-act="td-fund" data-fund="${f.id}" aria-pressed="${TD.fund === f.id}"><span class="body"><span class="t">${f.name}</span>
          <span class="s">${money(Math.round(bal[f.id] || 0))}${f.code ? ` · ${f.code}` : ""}</span></span>${f.restricted ? html`<span class="tag warn" title="Restricted: gifts given for this purpose only">R</span>` : ""}</button>`)}
        <div class="btns"><button class="btn ghost sm" data-act="treas-funds-edit">${icon("edit")}Funds and goals</button></div>
      </nav>
      <section class="td-ledger" aria-label="Ledger">
        <div class="td-tools">
          <div class="chips" role="group" aria-label="Period">${TD_PERIODS.map(([k, l]) => html`<button type="button" class="chip" data-act="td-period" data-key="${k}" aria-pressed="${TD.period === k}">${l}</button>`)}</div>
          <div class="chips" role="group" aria-label="Show">${TD_KINDS.map(([k, l]) => html`<button type="button" class="chip" data-act="td-kind" data-kind="${k}" aria-pressed="${TD.kind === k}">${l}</button>`)}</div>
          <label class="td-search"><span class="sr">Search the ledger</span><input type="search" value="${TD.q}" placeholder="Search names, funds, check numbers" data-input="td-search" data-td-search></label>
        </div>
        ${tdEntryForm()}
        <div class="table-wrap td-table-wrap"><table class="mini-table td-table"><thead><tr><th>Date</th><th>Name</th><th>Paid by</th><th class="num">In</th><th class="num">Out</th><th class="num">Balance</th></tr></thead>
          <tbody>${L.shown.length ? L.shown.map(row) : html`<tr><td colspan="6" class="faint">${L.total ? "Nothing matches. Try another kind or search." : `Nothing recorded ${periodLabel.toLowerCase()}${fund ? ` in ${fund.name}` : ""}.`}</td></tr>`}</tbody></table></div>
        <p class="faint td-foot">${plural(L.shown.length, "line")}. ${TD.period === "last" && L.from.slice(0, 4) !== isoDay(new Date()).slice(0, 4) ? "" : "Balance is after each line, from the funds' January 1 balances."} <a href="#treasurer-reports">Weekly and tax reports</a></p>
      </section>
      <aside class="td-detail" aria-label="${sel ? "The line you picked" : "Summary"}">${sel ? tdDetail(sel) : tdSummary(fund, bal, waitingExp, toVerify, toDeposit)}</aside>
    </div>`;
}

let tdEntryKind = "in";
/** The quick-entry line: a gift or an expense, from the keyboard. Date, fund and method carry over to the next line. */
function tdEntryForm() {
  const c = S.church(), last = tdEntryForm.last || {}, out = tdEntryKind === "out";
  const funds = c.funds || [], fundSel = last.fundId || (TD.fund !== "all" ? TD.fund : funds[0]?.id);
  const members = S.members().map((m) => S.user(m.userId)?.name).filter(Boolean).sort();
  const opt = (v, cur, l) => html`<option value="${v}" ${attr(v === cur, "selected")}>${l}</option>`;
  return html`<form class="td-entry" data-form="td-entry" novalidate autocomplete="off">
    <label class="field e-kind"><span>Type</span><select name="kind" data-change="td-entry-kind">${opt("in", tdEntryKind, "Gift")}${opt("out", tdEntryKind, "Expense")}</select></label>
    <label class="field e-date"><span>Date</span><input type="date" name="date" value="${last.date || isoDay(new Date())}" required></label>
    <label class="field e-name"><span>${out ? "Paid to" : "From"}</span><input type="text" name="name" maxlength="80" ${out ? "" : 'list="td-people"'} placeholder="${out ? "Payee" : "Name, or blank for anonymous"}" data-td-first></label>
    <label class="field e-fund"><span>Fund</span><select name="fundId">${funds.map((f) => opt(f.id, fundSel, f.name))}</select></label>
    <label class="field e-what"><span>${out ? "Department" : "For"}</span><select name="what">${out ? BUDGET_DEPARTMENTS.map(([k, l]) => opt(k, last.dept, l)) : giftCategoriesOf(c).map(([k, l]) => opt(k, last.cat || "tithe", l))}</select></label>
    <label class="field e-method"><span>Paid by</span><select name="method">${(out ? [["check", "Check"], ["ach", "ACH / bank draft"], ["card", "Church card"], ["cash", "Petty cash"]] : TREASURER_METHODS).map(([k, l]) => opt(k, out ? last.outMethod || "check" : last.inMethod || "check", l))}</select></label>
    <label class="field e-ref"><span>${out ? "Ref #" : "Check #"}</span><input type="text" name="ref" maxlength="30"></label>
    <label class="field e-amount"><span>Amount</span><input type="text" name="amount" inputmode="decimal" required placeholder="0.00"></label>
    <button class="btn e-add" aria-label="Add this ${out ? "expense" : "gift"}">${icon("plus")}Add</button>
    ${out ? "" : html`<datalist id="td-people">${members.map((n) => html`<option value="${n}">`)}</datalist>`}
    <p class="err" role="alert"></p><p class="faint td-hint">Tab moves across, Enter adds it and starts the next. N starts a new line, / searches, ↑ ↓ move through the ledger.</p></form>`;
}
Inputs["td-entry-kind"] = (el) => { tdEntryKind = el.value === "out" ? "out" : "in"; keepFocus(render); };
Forms["td-entry"] = (d, f) => {
  if (!canTreasurer()) return;
  const amount = cents(String(d.amount || "").replace(/[$,\s]/g, ""));
  if (!(amount > 0)) return formError(f, "Enter the amount.");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d.date || "") ? d.date : isoDay(new Date()), name = String(d.name || "").trim(), ref = String(d.ref || "").trim();
  let rec;
  if (d.kind === "out") {
    if (!name) return formError(f, "Enter who it was paid to.");
    rec = S.add("expenses", { date, payee: name, description: "", fundId: d.fundId, department: d.what || "admin", amount, method: d.method || "check", refNo: ref, status: "paid",
      receiptImg: "", by: S.me().id, approvedBy: S.me().name, at: new Date().toISOString() });
    tdEntryForm.last = { ...tdEntryForm.last, date, fundId: d.fundId, dept: d.what, outMethod: d.method };
    logActivity(`Recorded ${money(amount)} expense to ${name}`, "giving");
  } else {
    const m = name && S.members().find((x) => S.user(x.userId)?.name.toLowerCase() === name.toLowerCase()), u = m && S.user(m.userId);
    const who = u ? u.name : name || "Anonymous";
    rec = S.add("gifts", { by: u ? u.id : `guest-${slugify(who)}`, name: who, fundId: d.fundId, category: d.what || "tithe", amount, frequency: "once", method: d.method || "check",
      checkNo: d.method === "check" ? ref : "", envelopeNo: "", batchId: null, memo: d.method === "check" ? "" : ref, taxDeductible: true, at: `${date}T12:00:00.000Z`, status: "paid", recordedBy: S.me().id });
    tdEntryForm.last = { ...tdEntryForm.last, date, fundId: d.fundId, cat: d.what, inMethod: d.method };
    logActivity(`Recorded ${money(amount)} ${giftCatLabel(d.what)} from ${who}`, "giving");
  }
  // A line dated outside the period in view would vanish; widen to the year so it shows.
  const [from, to] = tdRange(); if (date < from || date >= to) TD.period = "ytd";
  S.save(); render();
  const first = $(".td-entry [data-td-first]"); if (first) { first.focus(); first.select(); }
  toast(`Added ${money(amount)} ${d.kind === "out" ? `to ${name}` : `from ${rec.name}`}`);
};

/** The line you picked: its form to correct it, or (for a gift from the payment processor) its details. */
function tdDetail(x) {
  const c = S.church(), r = x.rec, out = x.kind === "out", funds = c.funds || [];
  const opt = (v, cur, l) => html`<option value="${v}" ${attr(v === cur, "selected")}>${l}</option>`;
  const head = html`<div class="td-detail-head"><span class="tag ${out ? (x.waiting ? "warn" : "") : "ok"}">${out ? (x.waiting ? "Expense to approve" : "Expense") : "Gift"}</span>
    <h2>${money(x.amount)}</h2><p class="muted">${out ? `Paid to ${x.name}` : `From ${x.name}`}, ${fmtDay(fromIsoDay(x.date))}</p>
    <button class="icon-btn td-close" data-act="td-pick" data-key="" aria-label="Close">${icon("x")}</button></div>`;
  if (!x.editable) return html`${head}<dl class="td-facts"><dt>Fund</dt><dd>${fundName(r.fundId, c)}</dd><dt>For</dt><dd>${x.what}</dd><dt>Paid by</dt><dd>${payMethodFull(x.method)}</dd>
      ${r.memo ? html`<dt>Memo</dt><dd>${r.memo}</dd>` : ""}<dt>Tax</dt><dd>${r.taxDeductible === false ? "Not deductible" : "Deductible, on the year-end statement"}</dd></dl>
    <p class="faint">${icon("lock")} Recorded by the payment processor, so it can't be changed here. Refunds and corrections go through the payment processor.</p>`;
  if (out) return html`${head}<form data-form="td-save" novalidate><input type="hidden" name="key" value="${x.key}">
      <label class="field"><span>Paid to</span><input type="text" name="payee" value="${r.payee || ""}" maxlength="80" required></label>
      <div class="td-pair"><label class="field"><span>Date</span><input type="date" name="date" value="${x.date}"></label><label class="field"><span>Amount</span><input type="text" name="amount" inputmode="decimal" value="${x.amount.toFixed(2)}" required></label></div>
      <div class="td-pair"><label class="field"><span>Fund</span><select name="fundId">${funds.map((f) => opt(f.id, r.fundId, f.name))}</select></label>
        <label class="field"><span>Department</span><select name="department">${BUDGET_DEPARTMENTS.map(([k, l]) => opt(k, r.department, l))}</select></label></div>
      <div class="td-pair"><label class="field"><span>Paid by</span><select name="method">${[["check", "Check"], ["ach", "ACH / bank draft"], ["card", "Church card"], ["cash", "Petty cash"]].map(([k, l]) => opt(k, r.method, l))}</select></label>
        <label class="field"><span>Ref #</span><input type="text" name="refNo" value="${r.refNo || ""}" maxlength="30"></label></div>
      <label class="field"><span>Description</span><input type="text" name="description" value="${r.description || ""}" maxlength="160"></label>
      ${r.receiptImg ? html`<button type="button" class="btn ghost sm" data-act="treas-receipt-img" data-id="${r.id}">${icon("image")}See the receipt</button>` : ""}
      ${r.by && r.by !== S.me().id ? html`<p class="faint">Submitted by ${S.userName(r.by)}${r.approvedBy ? `, approved by ${r.approvedBy}` : ""}.</p>` : ""}
      <div class="btns">${x.waiting ? html`<button type="button" class="btn" data-act="td-approve" data-key="${x.key}">${icon("check")}Approve and mark paid</button>` : ""}
        <button class="btn ${x.waiting ? "ghost" : ""}">Save changes</button><button type="button" class="btn ghost danger" data-act="td-delete" data-key="${x.key}">${icon("trash")}Remove</button></div>
      <p class="err" role="alert"></p></form>`;
  const batch = r.batchId && S.get("batches", r.batchId);
  return html`${head}<form data-form="td-save" novalidate><input type="hidden" name="key" value="${x.key}">
      <label class="field"><span>From</span><input type="text" name="name" value="${r.name || ""}" maxlength="80"></label>
      <div class="td-pair"><label class="field"><span>Date</span><input type="date" name="date" value="${x.date}"></label><label class="field"><span>Amount</span><input type="text" name="amount" inputmode="decimal" value="${x.amount.toFixed(2)}" required></label></div>
      <div class="td-pair"><label class="field"><span>Fund</span><select name="fundId">${funds.map((f) => opt(f.id, r.fundId, f.name))}</select></label>
        <label class="field"><span>For</span><select name="category">${giftCategoriesOf(c).map(([k, l]) => opt(k, r.category || "tithe", l))}</select></label></div>
      <div class="td-pair"><label class="field"><span>Paid by</span><select name="method">${TREASURER_METHODS.map(([k, l]) => opt(k, r.method, l))}</select></label>
        <label class="field"><span>Check #</span><input type="text" name="checkNo" value="${r.checkNo || ""}" maxlength="30"></label></div>
      <label class="field"><span>Memo</span><input type="text" name="memo" value="${r.memo || ""}" maxlength="140"></label>
      <label class="check"><input type="checkbox" name="taxDeductible" ${attr(r.taxDeductible !== false, "checked")}><span>Tax-deductible, on the year-end statement</span></label>
      ${batch ? html`<p class="faint">Part of <a href="#offering-${batch.id}">${batch.title} (${fmtShort(fromIsoDay(batch.date))})</a>, ${OFFER_STATUS[offerStatus(batch)][0].toLowerCase()}.</p>` : ""}
      <div class="btns"><button class="btn">Save changes</button><button type="button" class="btn ghost danger" data-act="td-delete" data-key="${x.key}">${icon("trash")}Remove</button></div>
      <p class="err" role="alert"></p></form>`;
}
/** With nothing picked: the fund (or all funds) at a glance, and what's waiting. */
function tdSummary(fund, bal, waitingExp, toVerify, toDeposit) {
  const c = S.church(), year = yearOf(), yearStart = `${year}-01-01`;
  const lines = tdLines().filter((x) => tdInFund(x) && x.date >= yearStart && !x.waiting);
  const inYear = lines.filter((x) => x.kind === "in").reduce((n, x) => n + x.amount, 0), outYear = lines.filter((x) => x.kind === "out").reduce((n, x) => n + x.amount, 0);
  const goal = fund ? +fund.goalAmount || 0 : 0, pctGoal = goal ? Math.min(100, Math.round((inYear / goal) * 100)) : 0;
  const opening = fund ? +fund.openingBalance || 0 : (c.funds || []).reduce((n, f) => n + (+f.openingBalance || 0), 0);
  return html`<div class="td-detail-head"><h2>${fund ? fund.name : "All funds"}</h2><p class="muted">${fund ? `${fund.restricted ? "Restricted: for its purpose only" : "Unrestricted"}${fund.code ? `, ${fund.code}` : ""}` : `${plural((c.funds || []).length, "fund")}, ${year}`}</p></div>
    <dl class="td-facts"><dt>January 1</dt><dd>${money(Math.round(opening))}</dd><dt>Gifts this year</dt><dd class="in">+${money(Math.round(inYear))}</dd>
      <dt>Expenses this year</dt><dd class="out">−${money(Math.round(outYear))}</dd><dt>Balance now</dt><dd><b>${money(Math.round(fund ? bal[fund.id] || 0 : Object.values(bal).reduce((n, v) => n + v, 0)))}</b></dd></dl>
    ${goal ? html`<p class="td-goal"><span>${pctGoal}% of the ${money(goal)} goal</span><span class="progress"><i style="width:${pctGoal}%"></i></span></p>` : ""}
    <h3>Waiting</h3>
    <div class="rows">${waitingExp.map((e) => html`<button class="row" data-act="td-pick" data-key="e:${e.id}"><span class="lead-ic">${icon("card")}</span><span class="body"><span class="t">${e.payee}, ${money(+e.amount || 0)}</span><span class="s">Expense to approve${e.by ? `, from ${S.userName(e.by)}` : ""}</span></span></button>`)}
      ${[...toVerify, ...toDeposit].map((b) => html`<a class="row" href="#offering-${b.id}"><span class="lead-ic">${icon("give")}</span><span class="body"><span class="t">${b.title} (${fmtShort(fromIsoDay(b.date))})</span><span class="s">${OFFER_STATUS[offerStatus(b)][0]}</span></span></a>`)}
      ${waitingExp.length + toVerify.length + toDeposit.length ? "" : html`<p class="faint" style="margin:0">Nothing waiting. Expenses people submit, and offering counts to verify or deposit, show here.</p>`}</div>
    <p class="faint">Pick a line in the ledger to correct, approve or remove it.</p>`;
}

const tdFind = (key) => tdLines().find((x) => x.key === key);
Forms["td-save"] = (d, f) => {
  const x = tdFind(d.key); if (!x || !x.editable || !canTreasurer()) return;
  const amount = cents(String(d.amount || "").replace(/[$,\s]/g, ""));
  if (!(amount > 0)) return formError(f, "Enter the amount.");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d.date || "") ? d.date : x.date;
  if (x.kind === "out") {
    if (!String(d.payee || "").trim()) return formError(f, "Enter who it was paid to.");
    S.update("expenses", x.rec.id, { payee: d.payee.trim(), date, amount, fundId: d.fundId, department: d.department, method: d.method, refNo: String(d.refNo || "").trim(), description: String(d.description || "").trim() });
  } else {
    S.update("gifts", x.rec.id, { name: String(d.name || "").trim() || "Anonymous", at: `${date}T12:00:00.000Z`, amount, fundId: d.fundId, category: d.category, method: d.method,
      checkNo: d.method === "check" ? String(d.checkNo || "").trim() : "", memo: String(d.memo || "").trim(), taxDeductible: !!d.taxDeductible, recordedBy: x.rec.recordedBy });
  }
  S.save(); render(); toast("Saved");
};
Actions["td-approve"] = (el) => {
  const x = tdFind(el.dataset.key); if (!x || x.kind !== "out" || !canTreasurer()) return;
  S.update("expenses", x.rec.id, { status: "paid", approvedBy: S.me().name }); S.save(); render(); toast("Approved and marked paid");
};
Actions["td-delete"] = (el) => {
  const x = tdFind(el.dataset.key); if (!x?.editable) return;
  openSheet(`Remove this ${x.kind === "out" ? "expense" : "gift"}?`, html`<p style="margin-top:0">${money(x.amount)} ${x.kind === "out" ? "to" : "from"} ${x.name}, ${fmtDay(fromIsoDay(x.date))}. It comes off the ledger, the fund's balance and the reports.</p>
    <div class="btns"><button class="btn danger" data-act="td-delete-yes" data-key="${x.key}">${icon("trash")}Remove</button><button class="btn ghost" data-act="close-sheet">Keep it</button></div>`);
};
Actions["td-delete-yes"] = (el) => {
  const x = tdFind(el.dataset.key); if (!x?.editable) return;
  S.remove(x.kind === "out" ? "expenses" : "gifts", x.rec.id); if (TD.sel === x.key) TD.sel = "";
  S.save(); closeSheet(true); render(); toast("Removed");
};
Actions["td-pick"] = (el) => {
  TD.sel = el.dataset.key === TD.sel && !el.closest(".td-detail") ? "" : el.dataset.key || "";
  TD.focusRow = !!el.closest(".td-table"); render();
};
Actions["td-fund"] = (el) => { TD.fund = el.dataset.fund || "all"; TD.sel = ""; render(); };
Actions["td-period"] = (el) => { TD.period = TD_PERIODS.some(([k]) => k === el.dataset.key) ? el.dataset.key : "ytd"; render(); };
Actions["td-kind"] = (el) => { TD.kind = TD_KINDS.some(([k]) => k === el.dataset.kind) ? el.dataset.kind : "all"; render(); };
let tdSearchTimer = 0;
Inputs["td-search"] = (el) => { TD.q = el.value; clearTimeout(tdSearchTimer); tdSearchTimer = setTimeout(() => keepFocus(render), 180); };

// Arrow keys move through the ledger; / searches; N starts a new line (not while typing).
document.addEventListener("keydown", (e) => {
  if (!$(".td") || e.ctrlKey || e.metaKey || e.altKey) return;
  const row = e.target.closest?.(".td-table tbody tr[data-key]");
  if (row && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    const rows = $$(".td-table tbody tr[data-key]"), next = rows[rows.indexOf(row) + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) { e.preventDefault(); TD.sel = next.dataset.key; TD.focusRow = true; render(); }
    return;
  }
  if (row && e.key === "Enter") { e.preventDefault(); row.click(); return; }
  if (typeof isTyping === "function" && isTyping(e.target)) return;
  if (e.key === "/") { const q = $("[data-td-search]"); if (q) { e.preventDefault(); q.focus(); q.select(); } }
  else if (e.key === "n" || e.key === "N") { const first = $(".td-entry [data-td-first]"); if (first) { e.preventDefault(); first.focus(); } }
});
if (typeof shortcut === "function") {
  const onDesk = () => !!document.querySelector(".td");
  shortcut("Treasurer's desk", ["N"], "Start a new ledger line", onDesk);
  shortcut("Treasurer's desk", ["/"], "Search the ledger", onDesk);
  shortcut("Treasurer's desk", ["↑", "↓"], "Move through the ledger", onDesk);
  shortcut("Treasurer's desk", ["Enter"], "Add the line you're typing", onDesk);
}

// On a computer, the treasurer's first tab is the desk; the other tabs and phones are unchanged.
{
  const phone = Screens.treasurer;
  Screens.treasurer = (tail = "") => {
    if (!isDesktop() || !canTreasurer() || (tail && tail !== "overview")) return phone(tail);
    const v = phone("overview");
    return { ...v, wide: true, body: html`${treasurerSeg("treasurer")}${treasurerDesk()}`,
      after() { v.after?.(); if (TD.focusRow) { $(".td-table tr.on")?.focus({ preventScroll: false }); TD.focusRow = false; } } };
  };
}
