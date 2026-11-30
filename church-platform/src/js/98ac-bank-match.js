// ---------- Treasurer: accounting export, and matching deposits to the bank statement (#treasurer-bank) ----------
// What happens after the deposit:
//  - Accounting export: a month (or any dates) of gifts and expenses as a journal for the church's books, as a CSV that
//    QuickBooks Online and Xero import, or an IIF file for QuickBooks Desktop. Each fund is a class, each gift is a
//    debit to the deposit account and a credit to the fund's contributions, and each paid expense the reverse.
//  - Matching: the bank statement (a CSV download from the bank) against what should have arrived: each counted and
//    deposited offering, and each day's online gifts from the payment provider (paid out a few days later, less its
//    fees). Each bank line is matched to one expected deposit with the same amount (or, for online gifts, the amount
//    less fees of up to 6%) within five days. What's left unmatched on either side is listed for the treasurer to look
//    into. The statement stays in this browser; nothing from it is saved.

const DEPOSIT_ACCOUNT = "Undeposited Funds", BANK_ACCOUNT = "Checking";
const isOnlineGift = (g) => !["cash", "check"].includes(g.method) && g.status !== "test" && !g.demo;
const bankState = { from: "", to: "", lines: null, file: "", result: null };

function journalRows(from, to) {
  const c = S.church(), fund = (id) => c.funds.find((f) => f.id === id)?.name || "General";
  const rows = [];
  let n = 1;
  S.list("gifts").filter((g) => g.status !== "test" && !g.demo && isoDay(g.at) >= from && isoDay(g.at) <= to).sort((a, b) => a.at.localeCompare(b.at)).forEach((g) => {
    const date = isoDay(g.at), memo = `${g.method || "gift"}${g.checkNo ? ` #${g.checkNo}` : ""}${g.memo ? `: ${g.memo}` : ""}`;
    rows.push([n, date, DEPOSIT_ACCOUNT, cents(g.amount), "", memo, g.name || "", fund(g.fundId)], [n, date, `Contributions:${fund(g.fundId)}`, "", cents(g.amount), memo, g.name || "", fund(g.fundId)]);
    n++;
  });
  S.list("expenses").filter((e) => e.status === "paid" && e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date)).forEach((e) => {
    const dept = BUDGET_DEPARTMENTS.find(([k]) => k === e.department)?.[1] || "Expenses", memo = `${e.description || ""}${e.refNo ? ` (${e.refNo})` : ""}`;
    rows.push([n, e.date, `Expenses:${dept}`, cents(e.amount), "", memo, e.payee, fund(e.fundId)], [n, e.date, BANK_ACCOUNT, "", cents(e.amount), memo, e.payee, fund(e.fundId)]);
    n++;
  });
  return rows;
}
const csvCell = (x) => (/[",\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : String(x));
function journalCsv(from, to) {
  return [["Journal No", "Date", "Account", "Debit", "Credit", "Description", "Name", "Class"], ...journalRows(from, to)].map((r) => r.map(csvCell).join(",")).join("\n");
}
/** QuickBooks Desktop's IIF: one TRNS line and its SPL lines per entry, tab-separated. */
function journalIif(from, to) {
  const rows = journalRows(from, to), out = ["!TRNS\tTRNSTYPE\tDATE\tACCNT\tNAME\tCLASS\tAMOUNT\tMEMO", "!SPL\tTRNSTYPE\tDATE\tACCNT\tNAME\tCLASS\tAMOUNT\tMEMO", "!ENDTRNS"];
  const us = (d) => { const [y, m, dd] = d.split("-"); return `${m}/${dd}/${y}`; }, clean = (s) => String(s || "").replace(/[\t\n]/g, " ");
  for (let i = 0; i < rows.length; i += 2) {
    const [a, b] = [rows[i], rows[i + 1]], amt = +(a[3] || a[4]);
    out.push(["TRNS", "GENERAL JOURNAL", us(a[1]), a[2], clean(a[6]), clean(a[7]), a[3] ? amt.toFixed(2) : (-amt).toFixed(2), clean(a[5])].join("\t"));
    out.push(["SPL", "GENERAL JOURNAL", us(b[1]), b[2], clean(b[6]), clean(b[7]), b[3] ? (+b[3]).toFixed(2) : (-(+b[4])).toFixed(2), clean(b[5])].join("\t"), "ENDTRNS");
  }
  return out.join("\r\n");
}

/** What should reach the bank: [{ kind, date, amount, net range, label }]. */
function expectedDeposits(from, to) {
  const out = [];
  S.list("batches").filter((b) => offerStatus(b) === "closed").forEach((b) => {
    const total = b.totals?.total ?? batchTotals(b).total;
    if (total > 0 && b.date >= isoAdd(from, -7) && b.date <= to) out.push({ kind: "offering", date: b.date, amount: cents(total), min: cents(total), label: `${b.title || "Offering"}${b.depositRef ? `, deposit ${b.depositRef}` : ""}` });
  });
  const byDay = new Map();
  S.list("gifts").filter(isOnlineGift).forEach((g) => { const d = isoDay(g.at); if (d >= isoAdd(from, -7) && d <= to) byDay.set(d, cents((byDay.get(d) || 0) + (+g.amount || 0))); });
  byDay.forEach((amount, d) => out.push({ kind: "online", date: isoAdd(d, 2), from: d, amount, min: cents(amount * 0.94), label: `Online gifts on ${fmtShort(fromIsoDay(d))}` }));
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
/** Pairs bank lines with expected deposits. Pure: lines [{date, amount, text}], expected as above. */
function matchDeposits(lines, expected) {
  const left = expected.map((e, i) => ({ ...e, i })), matched = [], extra = [];
  const days = (a, b) => Math.abs((fromIsoDay(a) - fromIsoDay(b)) / DAY);
  lines.filter((l) => l.amount > 0).sort((a, b) => a.date.localeCompare(b.date)).forEach((l) => {
    const fits = left.filter((e) => days(e.date, l.date) <= 5 && (Math.abs(e.amount - l.amount) < 0.01 || (e.kind === "online" && l.amount >= e.min - 0.01 && l.amount <= e.amount + 0.01)));
    fits.sort((a, b) => Math.abs(a.amount - l.amount) - Math.abs(b.amount - l.amount) || days(a.date, l.date) - days(b.date, l.date));
    const e = fits[0];
    if (e) { left.splice(left.indexOf(e), 1); matched.push({ line: l, expected: e, fees: cents(e.amount - l.amount) }); } else extra.push(l);
  });
  return { matched, extra, missing: left };
}
/** A bank statement CSV: finds the date, amount (or credit and debit) and description columns. */
function readStatement(text) {
  const rows = parseCsv(text); if (rows.length < 2) return [];
  const h = rows[0].map((x) => x.trim().toLowerCase()), col = (re) => h.findIndex((x) => re.test(x));
  const di = col(/date|posted/), ai = col(/^amount|amount$/), ci = col(/credit|deposit/), xi = col(/debit|withdrawal/), ti = col(/desc|memo|payee|detail|name/);
  const num = (s) => { const v = String(s || "").replace(/[$,\s]/g, ""); const neg = /^\(.*\)$/.test(v); const n = parseFloat(v.replace(/[()]/g, "")); return isNaN(n) ? 0 : neg ? -n : n; };
  return rows.slice(1).map((r) => ({ date: isoFrom(r[di]), amount: cents(ai >= 0 ? num(r[ai]) : num(r[ci]) - Math.abs(num(r[xi]))), text: ti >= 0 ? r[ti] : "" })).filter((l) => l.date);
}

function renderTreasurerBank() {
  const month = today().slice(0, 7), from = bankState.from || isoAddMonths(`${month}-01`, -1), to = bankState.to || isoAdd(`${month}-01`, -1);
  const r = bankState.result;
  return html`<section class="sec"><h2 class="sec-head">Accounting export</h2><form class="panel" data-form="bank-export" novalidate>
      <p style="margin-top:0">Gifts and paid expenses as a journal for your books. Each fund is a class.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><label class="field"><span>From</span><input type="date" name="from" value="${from}"></label><label class="field"><span>To</span><input type="date" name="to" value="${to}"></label></div>
      <label class="field"><span>Format</span><select name="as"><option value="csv">Journal CSV: QuickBooks Online, Xero</option><option value="iif">IIF: QuickBooks Desktop</option></select></label>
      <div class="btns"><button class="btn sm">${icon("download")}Download</button></div>
      <p class="faint" style="margin-bottom:0">The CSV imports into QuickBooks Online (Journal entries) and Xero (Manual journals). Rename "${DEPOSIT_ACCOUNT}", "${BANK_ACCOUNT}" and the Contributions and Expenses accounts to match your chart of accounts if they differ.</p></form></section>
    <section class="sec"><h2 class="sec-head">Match the bank statement</h2><div class="panel">
      <p style="margin-top:0">Download a CSV of the account from your bank's website, then choose it here. Offerings and each day's online gifts are matched to what arrived. The file stays on this computer.</p>
      <label class="field"><span>Bank statement (CSV)</span><input type="file" accept=".csv,text/csv" data-change="bank-file"></label>
      ${r ? html`<p><b>${bankState.file}</b>: ${plural(r.matched.length, "deposit")} matched, ${plural(r.missing.length, "expected deposit")} not found, ${plural(r.extra.length, "other credit")}.${r.matched.some((m) => m.fees > 0) ? ` Fees kept by the payment provider: ${money(r.matched.reduce((n, m) => n + m.fees, 0))}.` : ""}</p>
        ${r.missing.length ? html`<h3 class="sub-head">Expected but not on the statement</h3><div class="rows">${r.missing.map((e) => html`<div class="row"><span class="body"><span class="t">${e.label}</span><span class="s">${money(e.amount)}, expected about ${fmtShort(fromIsoDay(e.date))}</span></span><span class="tag warn">Not found</span></div>`)}</div>` : ""}
        ${r.extra.length ? html`<h3 class="sub-head">On the statement, not expected</h3><div class="rows">${r.extra.map((l) => html`<div class="row"><span class="body"><span class="t">${l.text || "Credit"}</span><span class="s">${money(l.amount)}, ${fmtShort(fromIsoDay(l.date))}</span></span></div>`)}</div>` : ""}
        ${r.matched.length ? html`<details style="margin-top:10px"><summary>Matched (${r.matched.length})</summary><div class="rows">${r.matched.map((m) => html`<div class="row"><span class="body"><span class="t">${m.expected.label}</span><span class="s">${money(m.line.amount)} on ${fmtShort(fromIsoDay(m.line.date))}${m.fees > 0 ? `, ${money(m.fees)} fees` : ""}</span></span><span class="tag ok">Matched</span></div>`)}</div></details>` : ""}
        <div class="btns"><button class="btn ghost sm" data-act="bank-report">${icon("download")}Matching report (CSV)</button><button class="btn ghost sm" data-act="bank-clear">Clear</button></div>` : ""}
    </div></section>`;
}
Forms["bank-export"] = (d, f) => {
  if (!d.from || !d.to || d.from > d.to) return formError(f, "Choose a start date before the end date.");
  Object.assign(bankState, { from: d.from, to: d.to });
  const as = d.as === "iif" ? "iif" : "csv", name = `${slugify(S.church().name)}-journal-${d.from}-to-${d.to}.${as}`;
  if (!journalRows(d.from, d.to).length) return formError(f, "No gifts or paid expenses in those dates.");
  downloadText(name, as === "iif" ? journalIif(d.from, d.to) : journalCsv(d.from, d.to));
  logActivity(`Exported the accounting journal, ${d.from} to ${d.to}`, "sensitive-finance");
};
Inputs["bank-file"] = (el) => {
  const file = el.files?.[0]; if (!file) return;
  file.text().then((text) => {
    const lines = readStatement(text);
    if (!lines.length) { toast("No dated lines found. Check the file has Date and Amount columns."); return; }
    const from = lines.reduce((a, l) => (l.date < a ? l.date : a), lines[0].date), to = lines.reduce((a, l) => (l.date > a ? l.date : a), lines[0].date);
    Object.assign(bankState, { file: file.name, result: matchDeposits(lines, expectedDeposits(from, to)) });
    render();
  });
};
Actions["bank-clear"] = () => { Object.assign(bankState, { result: null, file: "" }); render(); };
Actions["bank-report"] = () => {
  const r = bankState.result; if (!r) return;
  const rows = [["Status", "Expected", "Expected amount", "Expected date", "Bank date", "Bank amount", "Fees", "Bank description"],
    ...r.matched.map((m) => ["Matched", m.expected.label, m.expected.amount, m.expected.date, m.line.date, m.line.amount, m.fees, m.line.text]),
    ...r.missing.map((e) => ["Not found", e.label, e.amount, e.date, "", "", "", ""]),
    ...r.extra.map((l) => ["Not expected", "", "", "", l.date, l.amount, "", l.text])];
  downloadText(`${slugify(S.church().name)}-deposit-matching.csv`, rows.map((x) => x.map(csvCell).join(",")).join("\n"));
};
{
  const treas = Screens.treasurer;
  Screens.treasurer = (tail = "") => {
    if (tail !== "bank") return treas(tail);
    if (!canTreasurer()) return guard("view.giving");
    return { title: "Treasurer & accounting", back: "admin", body: html`${treasurerSeg("treasurer-bank")}${renderTreasurerBank()}` };
  };
  const seg0 = treasurerSeg;
  treasurerSeg = (active) => raw(String(seg0(active === "treasurer-bank" ? "" : active)).replace(/<\/nav>\s*$/, `<a href="#treasurer-bank" ${active === "treasurer-bank" ? 'aria-current="page"' : ""}>Bank and books</a></nav>`));
}
