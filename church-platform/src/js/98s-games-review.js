// ---------- Game night: reviewing a plan's questions ----------
// A planned game can have its questions prepared ahead: picked at its level from its source and kept in the plan. Each
// one is shown with its answer to approve, edit, replace or flag. A flag says what's wrong (accuracy, wording, format,
// too easy, too hard, or "give me a new one") with a note; "Fix flagged" sends the notes to the drafting AI and brings
// back fixed versions to check again, or picks a new question for a replacement. On the night, a game whose questions
// are all approved plays exactly those, in order (gameEntry, 98p-games-questions.js).

const GP_FLAGS = [["accuracy", "Check that it's accurate"], ["reword", "Reword it"], ["format", "Change the format"], ["harder", "Too easy: make it harder"],
  ["easier", "Too hard: make it easier"], ["replace", "Remove it and give me a new one"]];
const GP_FLAG_NAMES = Object.fromEntries(GP_FLAGS);
let gpFlagOpen = "", gpBusy = "";
const gpShown = new Set();

/** A question's parts by name, from the shape the games play (98m-games-bank.js). */
function gqObj(kind, t) {
  if (kind === "quiz") return { q: t[0], right: t[1][0], wrong: t[1].slice(1), ref: t[2] || "" };
  if (kind === "scramble") return { word: t[0], hint: t[1], ref: t[2] || "" };
  if (kind === "order") return { title: t[0], events: t[1].map(([x, ref]) => ({ t: x, ref: ref || "" })) };
  if (kind === "who") return { name: t[0], clues: t[1], ref: t[2] || "", also: t[3] || [] };
  if (kind === "fake") return { q: t[0], answer: t[1], ref: t[2] || "" };
  return { cat: t[0], clues: t[1].map((c) => gqObj("quiz", c)) };
}
/** Checks a question's parts and turns them back into the shape the games play: [tuple] or a message. */
function gqBack(kind, o) {
  if (kind === "board") {
    const cat = String(o?.cat || "").trim().slice(0, 30), clues = (o?.clues || []).slice(0, 5).map((c) => gqClean("quiz", c || {}));
    if (!cat) return "Name the category.";
    if (clues.length < 5) return "A category needs five clues.";
    const bad = clues.find((c) => typeof c === "string"); if (bad) return bad;
    return [[cat, clues.map((c) => [c.q, [c.right, ...c.wrong], c.ref])]];
  }
  const c = gqClean(kind, o || {});
  return typeof c === "string" ? c : [gqTuple({ game: kind, ...c })];
}

/** Picks a game's questions at its level, none already in this plan. Mixed runs from easier to harder. */
function gpPrepare(plan, g) {
  const level = gpLevel(plan, g), taken = new Set(plan.games.filter((x) => x.kind === g.kind && x.id !== g.id).flatMap((x) => (x.items || []).map((i) => i.key)));
  let pool = gqForLevel(gqPool(g.kind, g.source || "both"), level, g.rounds).filter(([key]) => !taken.has(key));
  const rank = (t) => "kemh".indexOf(t || "m"), out = [];
  for (let r = 0; r < g.rounds && pool.length; r++) {
    let pick = pool;
    if (level === "mixed") { const want = Math.min(3, Math.floor((r * 4) / g.rounds)), best = Math.min(...pool.map(([, , t]) => Math.abs(rank(t) - want))); pick = pool.filter(([, , t]) => Math.abs(rank(t) - want) === best); }
    const [key, t, tag] = pick[Math.floor(Math.random() * pick.length)];
    out.push({ key, t, tag: tag || "m", ok: false, flag: null }); pool = pool.filter(([k]) => k !== key);
  }
  return out;
}
/** A line naming a question, so a new one isn't the same. */
const gqSummaryOf = (kind, t) => { const o = gqObj(kind, t); return o.q || o.word || o.title || o.name || o.cat || ""; };
const gpSave = (plan) => S.update("gameNights", plan.id, { games: plan.games, updated: new Date().toISOString() });
const gpGame = (plan, gid) => plan?.games.find((g) => g.id === gid);
const gpReady = (g) => !g.items?.length || g.items.every((i) => i.ok);

// ----- Showing a question -----
function gpItemView(kind, t) {
  const o = gqObj(kind, t), ref = (r) => r ? html` <small class="faint">${r}</small>` : "";
  if (kind === "quiz") return html`<b>${o.q}</b>${ref(o.ref)}<ul class="gp-ans"><li class="right">${o.right}</li>${o.wrong.map((w) => html`<li>${w}</li>`)}</ul>`;
  if (kind === "scramble") return html`<b>${o.word}</b> · ${o.hint}${ref(o.ref)}`;
  if (kind === "order") return html`<b>${o.title}</b><ol class="gp-ans">${o.events.map((e) => html`<li>${e.t}${ref(e.ref)}</li>`)}</ol>`;
  if (kind === "who") return html`<b>${o.name}</b>${o.also.length ? html` <small class="faint">(also ${o.also.join(", ")})</small>` : ""}${ref(o.ref)}<ol class="gp-ans">${o.clues.map((c) => html`<li>${c}</li>`)}</ol>`;
  if (kind === "fake") return html`<b>${o.q}</b> <span class="gp-right">${o.answer}</span>${ref(o.ref)}`;
  return html`<b>${o.cat}</b><ol class="gp-ans">${o.clues.map((c, i) => html`<li><small class="faint">${BOARD_VALUES[i]}</small> ${c.q} <span class="gp-right">${c.right}</span><small class="faint"> (also: ${c.wrong.join(", ")})</small>${ref(c.ref)}</li>`)}</ol>`;
}
const GP_TAG_NAMES = { k: "Kids", e: "Easy", m: "Medium", h: "Hard" };
function gpReviewSection(plan, g) {
  const items = g.items || [], ok = items.filter((i) => i.ok).length, flagged = items.filter((i) => i.flag).length;
  if (!items.length) return html`<div class="gp-review"><p class="faint">${g.source === "veritas" ? "Generate this game's questions from its topics, then review and approve them before the night." : "Questions are picked at random on the night. Prepare them now to review and print them."}</p>
    <button class="btn ghost sm" data-act="gp-prepare" data-gid="${g.id}" ${attr(gpBusy, "disabled")}>${icon("check")}${gpBusy === g.id ? (g.source === "veritas" ? "Generating…" : "Preparing…") : g.source === "veritas" ? "Generate questions to review" : "Prepare questions to review"}</button></div>`;
  const shown = gpShown.has(g.id) || flagged || gpFlagOpen.startsWith(`${g.id}:`);
  return html`<div class="gp-review">
    <div class="gp-rhead"><span class="gp-status ${ok === items.length ? "ready" : ""}">${ok === items.length ? html`${icon("check")}All ${items.length} approved` : `${ok} of ${items.length} approved`}${flagged ? `, ${flagged} flagged` : ""}</span>
      <button class="btn ghost sm" data-act="gp-show" data-gid="${g.id}">${shown ? "Hide questions" : "Review questions"}</button>
      ${ok < items.length ? html`<button class="btn ghost sm" data-act="gp-approve-all" data-gid="${g.id}">Approve all</button>` : ""}
      ${flagged ? html`<button class="btn sm" data-act="gp-fix" data-gid="${g.id}" ${attr(gpBusy, "disabled")}>${gpBusy === g.id ? "Fixing…" : `Fix ${plural(flagged, "flagged question")}`}</button>` : ""}
      <button class="btn ghost sm" data-act="gp-prepare" data-gid="${g.id}" ${attr(gpBusy, "disabled")}>Pick them all again</button></div>
    ${shown ? html`<ol class="gp-items">${items.map((it, i) => { const k = `${g.id}:${i}`; return html`<li class="gp-item ${it.ok ? "ok" : ""} ${it.flag ? "flagged" : ""}">
      <div class="gp-iq"><span class="tag">${GP_TAG_NAMES[it.tag] || "Medium"}</span> ${gpItemView(g.kind, it.t)}${it.from ? html`<small class="gp-from">From Veritas Logos: ${it.from}</small>` : ""}</div>
      ${it.flag ? html`<p class="gp-flagnote">${icon("flag")}<b>${GP_FLAG_NAMES[it.flag.what]}</b>${it.flag.part ? ` (the ${BOARD_VALUES[it.flag.part - 1]} clue)` : ""}${it.flag.note ? html`: ${it.flag.note}` : ""}</p>` : ""}
      ${it.change ? html`<p class="gp-change">${it.change}</p>` : ""}
      ${gpFlagOpen === k ? gpFlagForm(g, i, it) : html`<div class="btns gp-ibtns">
        ${it.ok ? html`<span class="gp-okmark">${icon("check")}Approved</span>` : html`<button class="btn sm" data-act="gp-approve" data-gid="${g.id}" data-i="${i}">${icon("check")}Approve</button>`}
        <button class="btn ghost sm" data-act="gp-flag" data-gid="${g.id}" data-i="${i}">${icon("flag")}${it.flag ? "Change flag" : "Flag"}</button>
        ${it.flag ? html`<button class="btn ghost sm" data-act="gp-unflag" data-gid="${g.id}" data-i="${i}">Remove flag</button>` : ""}
        <button class="btn ghost sm" data-act="gp-item-edit" data-gid="${g.id}" data-i="${i}">${icon("edit")}Edit</button></div>`}</li>`; })}</ol>` : ""}
  </div>`;
}
function gpFlagForm(g, i, it) {
  return html`<form data-form="gp-flag-save" class="gp-flagform"><input type="hidden" name="gid" value="${g.id}"><input type="hidden" name="i" value="${i}">
    <fieldset class="field" style="border:0;padding:0;margin:0"><legend>What needs to be done?</legend><div class="radios gp-flagkinds">
      ${GP_FLAGS.map(([k, l]) => html`<label><input type="radio" name="what" value="${k}" ${attr((it.flag?.what || "accuracy") === k, "checked")}><span>${l}</span></label>`)}</div></fieldset>
    ${g.kind === "board" ? html`<label class="field"><span>Which clue</span><select name="part"><option value="">The whole category</option>${BOARD_VALUES.map((v, n) => html`<option value="${n + 1}" ${attr(it.flag?.part === n + 1, "selected")}>The ${v} clue</option>`)}</select></label>` : ""}
    <label class="field"><span>Explain what needs to be done <small class="faint">(optional for a new one)</small></span><textarea name="note" rows="3" maxlength="400" placeholder="Like: the answer should be Philip, not Peter. Or: use simpler words for the kids.">${it.flag?.note || ""}</textarea></label>
    <div class="btns"><button class="btn sm">${icon("flag")}Save flag</button><button type="button" class="btn ghost sm" data-act="gp-flag-cancel">Cancel</button></div></form>`;
}

// ----- Actions -----
/** Prepares one game: picked from its source, or generated from Veritas Logos. */
async function gpPrepareOne(p, g) {
  if (g.source !== "veritas") { g.items = gpPrepare(p, g); return; }
  g.items = await vsGenerate(p, g, g.rounds);
}
Actions["gp-prepare"] = async (el) => {
  const p = gpPlan(), g = gpGame(p, el.dataset.gid); if (!g || gpBusy) return;
  gpBusy = g.id; render();
  try { await gpPrepareOne(p, g); } catch (e) { toast(e.message || "Couldn't prepare them. Try again."); }
  gpBusy = ""; gpShown.add(g.id); gpSave(p); render();
  if (g.items && g.items.length < g.rounds) toast(`Only ${g.items.length} questions fit this level and source`);
};
Actions["gp-prepare-all"] = async () => {
  const p = gpPlan(); if (!p || gpBusy) return;
  gpBusy = "all"; render();
  let failed = "";
  for (const g of p.games) if (!g.items?.length) { try { await gpPrepareOne(p, g); } catch (e) { failed ||= e.message; } }
  gpBusy = ""; gpSave(p); render();
  toast(failed || "Questions prepared. Review each game's questions.");
};
Actions["gp-show"] = (el) => { if (gpShown.has(el.dataset.gid)) gpShown.delete(el.dataset.gid); else gpShown.add(el.dataset.gid); render(); };
Actions["gp-approve"] = (el) => { const p = gpPlan(), it = gpGame(p, el.dataset.gid)?.items?.[+el.dataset.i]; if (!it) return; it.ok = true; it.flag = null; gpSave(p); render(); };
Actions["gp-approve-all"] = (el) => {
  const p = gpPlan(), g = gpGame(p, el.dataset.gid); if (!g?.items) return;
  const flagged = g.items.filter((i) => i.flag).length;
  for (const it of g.items) if (!it.flag) it.ok = true;
  gpSave(p); render(); toast(flagged ? `Approved all but the ${plural(flagged, "flagged question")}` : "All approved");
};
Actions["gp-flag"] = (el) => { gpFlagOpen = `${el.dataset.gid}:${el.dataset.i}`; render(); $(".gp-flagform textarea")?.focus(); };
Actions["gp-flag-cancel"] = () => { gpFlagOpen = ""; render(); };
Actions["gp-unflag"] = (el) => { const p = gpPlan(), it = gpGame(p, el.dataset.gid)?.items?.[+el.dataset.i]; if (!it) return; it.flag = null; gpSave(p); render(); };
Forms["gp-flag-save"] = (d, f) => {
  const p = gpPlan(), it = gpGame(p, d.gid)?.items?.[+d.i]; if (!it) return;
  const note = String(d.note || "").trim().slice(0, 400);
  if (!GP_FLAG_NAMES[d.what]) return formError(f, "Pick what needs to be done.");
  if (!note && !["replace", "easier", "harder"].includes(d.what)) return formError(f, "Explain what needs to be done.");
  it.flag = { what: d.what, note, part: +d.part || 0 }; it.ok = false; gpFlagOpen = "";
  gpSave(p); render(); toast("Flagged. Fix it when you're ready.");
};

/** Fixes a game's flagged questions: a new pick for "give me a new one", and the AI for the rest (with the host's note). */
Actions["gp-fix"] = async (el) => {
  const p = gpPlan(), g = gpGame(p, el.dataset.gid); if (!g?.items || gpBusy) return;
  gpBusy = g.id; render();
  let fixed = 0, left = 0;
  try {
    for (const it of g.items.filter((x) => x.flag)) {
      const r = await gpFixOne(p, g, it);
      if (r) fixed++; else left++;
    }
  } finally { gpBusy = ""; }
  gpSave(p); render();
  toast(left ? `${plural(fixed, "question")} fixed. ${plural(left, "question")} couldn't be: edit ${left === 1 ? "it" : "them"} by hand.` : `${plural(fixed, "question")} fixed. Check ${fixed === 1 ? "it" : "them"} and approve.`);
};
async function gpFixOne(p, g, it) {
  const level = gpLevel(p, g), rankOf = (t) => "kemh".indexOf(t || "m");
  // A new one, or easier or harder without the AI: another question from the same source, a level apart if asked.
  const pickNew = (shift) => {
    const want = Math.max(0, Math.min(3, rankOf(it.tag) + shift)), taken = new Set(p.games.flatMap((x) => (x.items || []).map((i) => i.key)));
    const pool = gqPool(g.kind, g.source || "both").filter(([key]) => !taken.has(key));
    const best = pool.length ? Math.min(...pool.map(([, , t]) => Math.abs(rankOf(t) - want))) : 0;
    const near = pool.filter(([, , t]) => Math.abs(rankOf(t) - want) === best);
    if (!near.length) return false;
    const [key, t, tag] = near[Math.floor(Math.random() * near.length)];
    Object.assign(it, { key, t, tag: tag || "m", ok: false, flag: null, change: `A new question${shift ? (shift > 0 ? ", a little harder" : ", a little easier") : ""}.` });
    return true;
  };
  const what = it.flag.what;
  // A generated game gets its replacement generated from the same topics.
  if (g.source === "veritas" && what === "replace" && !(g.kind === "board" && it.flag.part)) {
    try {
      const [fresh] = await vsGenerate(p, g, 1, g.items.map((x) => gqSummaryOf(g.kind, x.t)));
      if (!fresh) return false;
      Object.assign(it, fresh, { change: "A new question from the same topics." }); return true;
    } catch { return false; }
  }
  if (what === "replace" && !(g.kind === "board" && it.flag.part)) return pickNew(0);
  if (!gqCanDraft()) return what === "easier" ? pickNew(-1) : what === "harder" ? pickNew(1) : false;
  const ask = { accuracy: "Check it against Scripture and correct anything that isn't accurate, including the answer and the reference.",
    reword: "Reword it as the host asks, keeping the same answer.", format: "Change its format as the host asks, keeping it a fair question for this game.",
    easier: "Make it easier (and the wording simpler if it's for kids).", harder: "Make it harder: a lesser-known detail, still answerable from Scripture.",
    replace: "Replace that clue with a new one on the same category at the same value." }[what];
  try {
    const out = await AI.json(`${AI_RULES}

You're fixing one question for a church game night. The game: ${GAME_KINDS[g.kind].name}, ${GAME_KINDS[g.kind].blurb} Level: ${GAME_LEVEL_NAMES[level]} (${GAME_LEVEL_HELP[level]}).
The question as JSON: ${JSON.stringify(gqObj(g.kind, it.t))}
${g.kind === "board" && it.flag.part ? `The host means the clue worth ${BOARD_VALUES[it.flag.part - 1]} (clue ${it.flag.part}). Leave the other clues as they are.\n` : ""}The host flagged it: ${GP_FLAG_NAMES[what]}.${it.flag.note ? ` Their note: "${it.flag.note}"` : ""}
${ask} Every answer must be right according to the Bible, with a reference.
Reply with the fixed question in exactly the same JSON shape, plus "change": one short sentence telling the host what you changed (or, if it was already right, why).`);
    const back = gqBack(g.kind, out);
    if (typeof back === "string") return false;
    const tag = what === "easier" ? "kemh"[Math.max(0, rankOf(it.tag) - 1)] : what === "harder" ? "kemh"[Math.min(3, rankOf(it.tag) + 1)] : it.tag;
    Object.assign(it, { key: `a${uid()}`, t: back[0], tag, ok: false, flag: null, change: String(out?.change || "Fixed as you asked.").slice(0, 300) });
    return true;
  } catch { return false; }
}

// ----- Editing one by hand -----
Actions["gp-item-edit"] = (el) => {
  const p = gpPlan(), g = gpGame(p, el.dataset.gid), it = g?.items?.[+el.dataset.i]; if (!it) return;
  const o = gqObj(g.kind, it.t);
  const fields = g.kind === "board" ? html`<label class="field"><span>Category</span><input type="text" name="cat" value="${o.cat}" maxlength="30" required></label>
    ${o.clues.map((c, n) => html`<fieldset class="gp-clue"><legend>${BOARD_VALUES[n]}</legend>
      <label class="field"><span>Clue</span><input type="text" name="q${n}" value="${c.q}" maxlength="140" required></label>
      <label class="field"><span>Right answer</span><input type="text" name="right${n}" value="${c.right}" maxlength="60" required></label>
      ${[0, 1, 2].map((w) => html`<label class="field"><span>Wrong answer ${w + 1}</span><input type="text" name="wrong${n}_${w}" value="${c.wrong[w] || ""}" maxlength="60" required></label>`)}
      <label class="field"><span>Reference</span><input type="text" name="ref${n}" value="${c.ref}" maxlength="40"></label></fieldset>`)}` : gqFields(g.kind, o);
  openSheet("Edit this question", html`<form data-form="gp-item-save"><input type="hidden" name="gid" value="${g.id}"><input type="hidden" name="i" value="${el.dataset.i}">
    ${fields}<button class="btn">Save and approve</button></form>`, { wide: g.kind === "board" });
};
Forms["gp-item-save"] = (d, f) => {
  const p = gpPlan(), g = gpGame(p, d.gid), it = g?.items?.[+d.i]; if (!it) return;
  const o = g.kind === "board" ? { cat: d.cat, clues: [0, 1, 2, 3, 4].map((n) => ({ q: d[`q${n}`], right: d[`right${n}`], wrong: [0, 1, 2].map((w) => d[`wrong${n}_${w}`]), ref: d[`ref${n}`] })) } : d;
  const back = gqBack(g.kind, o);
  if (typeof back === "string") return formError(f, back);
  Object.assign(it, { key: `h${uid()}`, t: back[0], ok: true, flag: null, change: "Edited by hand." });
  gpSave(p); closeSheet(true); render(); toast("Saved and approved");
};
