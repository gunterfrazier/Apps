// ---------- Game night: a church's own questions ----------
// Hosts write their own questions for each game, alone or drafted from a sermon (AI, checked by a person before they're
// added). Each is a gameQuestions record: only people who can host read them (upgrade-33.sql), so players can't look up
// the answers. A night can use the built-in questions, the church's, both, or one set of the church's.

const GQ_GAMES = { quiz: "Bible Quiz", scramble: "Name Scramble", order: "In Order", who: "Who Am I?", fake: "Fake Out", board: "Bible Board" };
const gqAll = (game) => (S.state.gameQuestions || []).filter((q) => q.churchId === S.state.current && (!game || q.game === game));
const gqSets = () => [...new Set(gqAll().map((q) => q.set).filter(Boolean))].sort();

/** A church question in the same shape as the built-in banks (98m-games-bank.js). */
function gqTuple(q) {
  if (q.game === "quiz") return [q.q, [q.right, ...(q.wrong || [])], q.ref || ""];
  if (q.game === "scramble") return [q.word, q.hint, q.ref || ""];
  if (q.game === "who") return [q.name, q.clues || [], q.ref || "", q.also || []];
  if (q.game === "fake") return [q.q, q.answer, q.ref || ""];
  return [q.title, (q.events || []).map((e) => [e.t, e.ref || ""])];
}
// ----- Difficulty -----
const GAME_LEVEL_NAMES = { kids: "Kids", easy: "Easy", medium: "Medium", hard: "Hard", mixed: "Mixed" };
const GAME_LEVEL_HELP = { kids: "Simple wording, the best-known stories and people", easy: "What most churchgoers know", medium: "Details, and better-known minor figures",
  hard: "Lesser-known people, places and numbers", mixed: "Starts easy and gets harder as the rounds go on" };
// Which tags (k kids, e easy, m medium, h hard) a level draws on, and the wider set if that runs short.
const LEVEL_TAGS = { kids: "k", easy: "ke", medium: "em", hard: "mh", mixed: "kemh" };
const LEVEL_WIDER = { kids: "ke", easy: "kem", medium: "kemh", hard: "emh", mixed: "kemh" };
const LEVEL_TIME = { kids: 1.5, easy: 1.25 };
const gqTag = (q) => "kemh".includes(q.lvl) && q.lvl ? q.lvl : "m";

/** The questions a night draws on for each game: { quiz: [[key, tuple, tag]], ... }. */
function gqBank(source) {
  const out = {};
  for (const kind of Object.keys(GAME_KINDS)) out[kind] = gqPool(kind, source);
  out.boardFinal = GAME_FINAL;
  return out;
}
/** One game's questions from a source (both, builtin, ours or set:Name): [[key, tuple, tag]]. */
function gqPool(kind, source) {
  const tags = GAME_LEVELS[kind] || "", builtIn = source === "both" || source === "builtin", ours = source !== "builtin";
  const mine = gqAll(kind).filter((q) => !source.startsWith("set:") || q.set === source.slice(4));
  if (kind === "board") {
    // A church category goes on the board once it has a clue at each of the five values.
    const cats = {}; for (const q of mine) (cats[q.cat] ||= [])[q.level - 1] ||= q;
    const full = Object.entries(cats).filter(([, l]) => [0, 1, 2, 3, 4].every((i) => l[i])).map(([name, l]) => [`c${name}`, [name, l.map((q) => [q.q, [q.right, ...(q.wrong || [])], q.ref || ""])], gqTag(l[2])]);
    return [...(builtIn ? GAME_BOARD.map((t, i) => [`b${i}`, t, tags[i] || "m"]) : []), ...(ours ? full : [])];
  }
  const built = { quiz: GAME_QUIZ, scramble: GAME_NAMES, order: GAME_ORDER, who: GAME_WHO, fake: GAME_FAKE }[kind] || [];
  return [...(builtIn ? built.map((t, i) => [`b${i}`, t, tags[i] || "m"]) : []), ...(ours ? mine.map((q) => [`c${q.id}`, gqTuple(q), gqTag(q)]) : [])];
}
/** The questions for one game of the night, at its level. A level that runs short widens to its neighbors. */
function gqForLevel(pool, level, need) {
  const at = (tags) => pool.filter(([, , t]) => tags.includes(t));
  let out = at(LEVEL_TAGS[level] || LEVEL_TAGS.mixed);
  if (out.length < need) out = at(LEVEL_WIDER[level] || LEVEL_WIDER.mixed);
  return out.length ? out : pool;
}
/** A game for the night: what it is, how long, how hard, and its questions. */
function gameEntry({ kind, rounds, level = "mixed", source = "both", items }) {
  // A planned game with its questions prepared and approved plays exactly those, in order.
  if (items?.length) return { kind, rounds, level, source, fixed: true, bank: items.map((i) => [i.key, i.t, i.tag || "m"]) };
  return { kind, rounds, level, source, bank: gqForLevel(gqPool(kind, source), level, rounds) };
}
const gqSummary = (q) => q.game === "board" ? `${q.cat} · ${BOARD_VALUES[q.level - 1]}: ${q.q}` : q.game === "quiz" ? q.q : q.game === "scramble" ? `${q.word}: ${q.hint}` : q.game === "who" ? `${q.name}: ${(q.clues || [])[0] || ""}` : q.game === "fake" ? `${q.q} (${q.answer})` : `${q.title}: ${(q.events || []).map((e) => e.t).join(" → ")}`;

Screens.gameqs = (tail) => {
  if (!S.on("games")) return { redirect: "home" };
  if (!S.can("host.games")) return { redirect: "games" };
  const game = GQ_GAMES[tail] ? tail : "quiz", list = gqAll(game), sets = gqSets();
  const bySet = {}; for (const q of list) (bySet[q.set || ""] ||= []).push(q);
  return {
    title: "Your questions", back: "games", tab: "games",
    body: html`<p class="muted" style="margin-top:14px">Questions your church writes, for game nights here. Only people who can host see them, so players can't look up the answers.</p>
      <div class="seg" role="group" aria-label="Game" style="margin-top:10px">${Object.entries(GQ_GAMES).map(([k, l]) => html`<a href="#gameqs-${k}" ${attr(k === game, 'aria-current="page"')}>${l} <small class="faint">${gqAll(k).length}</small></a>`)}</div>
      <div class="btns" style="margin:14px 0"><button class="btn" data-act="gq-edit" data-game="${game}">${icon("plus")}Add ${{ quiz: "a question", scramble: "a name", order: "events", who: "a person", fake: "a fact", board: "a clue" }[game]}</button>
        ${gqCanDraft() ? html`<button class="btn ghost" data-act="gq-ai">${icon("bolt")}Make questions from a sermon</button>` : ""}</div>
      ${list.length ? Object.entries(bySet).sort(([a], [b]) => a.localeCompare(b)).map(([set, qs]) => html`<section class="sec"><h2 class="sec-head">${set || "No set"} <small class="faint">${qs.length}</small></h2>
        <div class="rows">${qs.map((q) => html`<div class="row"><span class="body"><span class="t">${gqSummary(q)}</span><span class="s">${q.game === "quiz" ? `Answer: ${q.right}${q.ref ? ` · ${q.ref}` : ""}` : q.ref || ""}</span></span>
          <button class="icon-btn" data-act="gq-edit" data-id="${q.id}" aria-label="Edit">${icon("edit")}</button><button class="icon-btn" data-act="gq-del" data-id="${q.id}" aria-label="Delete">${icon("trash")}</button></div>`)}</div></section>`)
        : html`<div class="empty panel"><p>No ${GQ_GAMES[game]} questions of your own yet.</p></div>`}
      ${sets.length ? html`<p class="faint">Sets: ${sets.join(", ")}. When you open a room you can play just one set.</p>` : ""}`,
  };
};

// ----- Writing one by hand -----
Actions["gq-edit"] = (el) => {
  const q = el.dataset.id ? S.get("gameQuestions", el.dataset.id) : null, game = q?.game || el.dataset.game || "quiz";
  const v = (k) => q?.[k] || "", sets = gqSets();
  const setField = html`<label class="field"><span>Set <small class="faint">(optional)</small></span><input type="text" name="set" value="${v("set")}" maxlength="60" list="gq-sets" placeholder="Like: Advent series"><datalist id="gq-sets">${sets.map((s) => html`<option value="${s}">`)}</datalist></label>`;
  const fields = gqFields(game, q);
  openSheet(q ? "Edit question" : `Add to ${GQ_GAMES[game]}`, html`<form data-form="gq-save"><input type="hidden" name="id" value="${q?.id || ""}"><input type="hidden" name="game" value="${game}">
    ${fields}${game === "board" ? "" : html`<label class="field"><span>Level</span><select name="lvl">${[["k", "Kids"], ["e", "Easy"], ["m", "Medium"], ["h", "Hard"]].map(([k, l]) => html`<option value="${k}" ${attr((q ? gqTag(q) : "m") === k, "selected")}>${l}</option>`)}</select></label>`}
    ${setField}<button class="btn">${q ? "Save" : "Add"}</button></form>`);
};
/** The fields for writing one question of a game (a record, or a plan's question as an object, or nothing for a new one). */
function gqFields(game, q) {
  const v = (k) => q?.[k] || "";
  if (game === "board") return html`<label class="field"><span>Category</span><input type="text" name="cat" value="${v("cat")}" maxlength="30" required list="gq-cats" placeholder="Like: Parables"><datalist id="gq-cats">${[...new Set(gqAll("board").map((x) => x.cat))].map((c) => html`<option value="${c}">`)}</datalist>
      <small>A category goes on the board once it has a clue at all five values.</small></label>
    <label class="field"><span>Value</span><select name="level">${BOARD_VALUES.map((val, i) => html`<option value="${i + 1}" ${attr(q?.level === i + 1, "selected")}>${val}${i === 0 ? " (easiest)" : i === 4 ? " (hardest)" : ""}</option>`)}</select></label>
    <label class="field"><span>Clue</span><input type="text" name="q" value="${v("q")}" maxlength="140" required></label>
    <label class="field"><span>Right answer</span><input type="text" name="right" value="${v("right")}" maxlength="60" required></label>
    ${[0, 1, 2].map((i) => html`<label class="field"><span>Wrong answer ${i + 1}</span><input type="text" name="wrong${i}" value="${q?.wrong?.[i] || ""}" maxlength="60" required></label>`)}
    <label class="field"><span>Bible reference</span><input type="text" name="ref" value="${v("ref")}" maxlength="40"></label>`;
  if (game === "quiz") return html`<label class="field"><span>Question</span><input type="text" name="q" value="${v("q")}" maxlength="140" required></label>
    <label class="field"><span>Right answer</span><input type="text" name="right" value="${v("right")}" maxlength="60" required></label>
    ${[0, 1, 2].map((i) => html`<label class="field"><span>Wrong answer ${i + 1}</span><input type="text" name="wrong${i}" value="${q?.wrong?.[i] || ""}" maxlength="60" required></label>`)}
    <label class="field"><span>Bible reference</span><input type="text" name="ref" value="${v("ref")}" maxlength="40" placeholder="John 3:16"></label>`;
  if (game === "scramble") return html`<label class="field"><span>Name or place</span><input type="text" name="word" value="${v("word")}" maxlength="12" required><small>One word, 3 to 12 letters. Players unscramble it.</small></label>
    <label class="field"><span>Clue</span><input type="text" name="hint" value="${v("hint")}" maxlength="80" required></label>
    <label class="field"><span>Bible reference</span><input type="text" name="ref" value="${v("ref")}" maxlength="40"></label>`;
  if (game === "who") return html`<label class="field"><span>Who</span><input type="text" name="name" value="${v("name")}" maxlength="30" required placeholder="Like: Barnabas"></label>
    <label class="field"><span>Also accept <small class="faint">(optional)</small></span><input type="text" name="also" value="${(q?.also || []).join(", ")}" maxlength="80" placeholder="Other names, with commas: Joseph of Cyprus"></label>
    <p class="faint" style="margin:0">Five clues, hardest first. They show one at a time.</p>
    ${[0, 1, 2, 3, 4].map((i) => html`<label class="field"><span>Clue ${i + 1}</span><input type="text" name="c${i}" value="${q?.clues?.[i] || ""}" maxlength="100" required></label>`)}
    <label class="field"><span>Bible reference</span><input type="text" name="ref" value="${v("ref")}" maxlength="40"></label>`;
  if (game === "fake") return html`<label class="field"><span>Fact with a blank</span><input type="text" name="q" value="${v("q")}" maxlength="140" required placeholder="Lydia sold ____ cloth."><small>Write ____ where the answer goes. Pick something few people know, so fakes sound true.</small></label>
    <label class="field"><span>The real answer</span><input type="text" name="answer" value="${v("answer")}" maxlength="40" required placeholder="Purple"></label>
    <label class="field"><span>Bible reference</span><input type="text" name="ref" value="${v("ref")}" maxlength="40"></label>`;
  return html`<label class="field"><span>Title</span><input type="text" name="title" value="${v("title")}" maxlength="60" required placeholder="Like: Paul's journeys"></label>
    <p class="faint" style="margin:0">Four events, in the order they happened. Players see them shuffled.</p>
    ${[0, 1, 2, 3].map((i) => html`<div class="gq-ev"><label class="field"><span>${["First", "Second", "Third", "Last"][i]}</span><input type="text" name="e${i}" value="${q?.events?.[i]?.t || ""}" maxlength="70" required></label>
      <label class="field"><span>Reference</span><input type="text" name="r${i}" value="${q?.events?.[i]?.ref || ""}" maxlength="40"></label></div>`)}`;
}
/** A question from a form or a draft, checked: { ...fields } or a message saying what's missing. */
function gqClean(game, d) {
  const t = (s, n) => String(s || "").trim().slice(0, n);
  if (game === "board") {
    const cat = t(d.cat, 30), level = Math.round(+d.level);
    if (!cat) return "Name the category.";
    if (!(level >= 1 && level <= 5)) return "Pick a value.";
    const quiz = gqClean("quiz", d);
    return typeof quiz === "string" ? quiz : { cat, level, ...quiz };
  }
  if (game === "quiz") {
    const out = { q: t(d.q, 140), right: t(d.right, 60), wrong: [0, 1, 2].map((i) => t(d.wrong?.[i] ?? d[`wrong${i}`], 60)), ref: t(d.ref, 40) };
    if (!out.q || !out.right || out.wrong.some((w) => !w)) return "Fill in the question, the right answer and three wrong ones.";
    if (new Set([out.right, ...out.wrong].map((x) => x.toLowerCase())).size < 4) return "The four answers need to be different.";
    return out;
  }
  if (game === "scramble") {
    const word = gameNorm(d.word);
    if (word.length < 3 || word.length > 12) return "The name is one word of 3 to 12 letters.";
    if (!t(d.hint, 80)) return "Add a clue.";
    return { word, hint: t(d.hint, 80), ref: t(d.ref, 40) };
  }
  if (game === "who") {
    const clues = (d.clues || [0, 1, 2, 3, 4].map((i) => d[`c${i}`])).map((c) => t(c, 100)).filter(Boolean).slice(0, 5);
    const name = t(d.name, 30), also = (Array.isArray(d.also) ? d.also : String(d.also || "").split(",")).map((x) => t(x, 30)).filter(Boolean).slice(0, 4);
    if (!gameNorm(name)) return "Say who it is.";
    if (clues.length < 5) return "Write five clues.";
    if (clues.some((c) => gameNorm(c).includes(gameNorm(name)))) return "A clue gives the name away. Leave the name out of the clues.";
    return { name, also, clues, ref: t(d.ref, 40) };
  }
  if (game === "fake") {
    let text = t(d.q, 140); const answer = t(d.answer, 40);
    if (!text || !answer) return "Write the fact and its real answer.";
    if (!text.includes("____")) text = text.replace(/_{2,}/, "____");
    if (!text.includes("____")) return "Put ____ where the answer goes.";
    return { q: text, answer, ref: t(d.ref, 40) };
  }
  const events = (d.events || [0, 1, 2, 3].map((i) => ({ t: d[`e${i}`], ref: d[`r${i}`] }))).slice(0, 4).map((e) => ({ t: t(e?.t, 70), ref: t(e?.ref, 40) }));
  if (!t(d.title, 60) || events.length < 4 || events.some((e) => !e.t)) return "Add a title and four events.";
  return { title: t(d.title, 60), events };
}
Forms["gq-save"] = (d, f) => {
  if (!S.can("host.games")) return;
  const clean = gqClean(d.game, d);
  if (typeof clean === "string") return formError(f, clean);
  const rec = { game: d.game, ...clean, set: String(d.set || "").trim().slice(0, 60), by: S.me().id, at: new Date().toISOString() };
  if (d.game !== "board") rec.lvl = "kemh".includes(d.lvl) && d.lvl ? d.lvl : "m";
  if (d.id) S.update("gameQuestions", d.id, rec); else S.add("gameQuestions", rec);
  closeSheet(true); toast(d.id ? "Saved" : "Added"); render();
};
Actions["gq-del"] = (el) => {
  const q = S.get("gameQuestions", el.dataset.id); if (!q) return;
  S.remove("gameQuestions", q.id); render(); toast("Deleted");
};

// ----- Drafting from a sermon -----
const gqCanDraft = () => S.isMember() && AI.possible() && S.canAny(["host.games", "build.studies", "build.lessons", "build.sermons", "lead.groups", "teach.classes", "manage.sermons"]);
let gqDraft = null;
const gqSermons = () => (S.state.sermons || []).filter((s) => s.churchId === S.state.current && s.passage).sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 25);
Actions["gq-ai"] = () => {
  const sermons = gqSermons();
  openSheet("Make questions from a sermon", html`<form data-form="gq-ai">
    ${sermons.length ? html`<label class="field"><span>Sermon</span><select name="sermon"><option value="">A passage instead</option>${sermons.map((s, i) => html`<option value="${s.id}" ${attr(!i, "selected")}>${s.title}${s.date ? ` (${s.date})` : ""} · ${s.passage}</option>`)}</select></label>` : ""}
    <label class="field"><span>${sermons.length ? "Or a passage" : "Passage"}</span><input type="text" name="passage" maxlength="40" placeholder="Luke 15:11-32"></label>
    <fieldset class="field" style="border:0;padding:0"><legend>Make</legend>
      ${Object.entries(GQ_GAMES).map(([k, l]) => html`<label class="check"><input type="checkbox" name="m_${k}" checked><span>${l}</span></label>`)}</fieldset>
    <button class="btn">${icon("bolt")}Draft questions</button>
    <p class="faint">You check every question before it's added.</p></form>`);
};
Forms["gq-ai"] = async (d, f) => {
  const s = d.sermon ? S.get("sermons", d.sermon) : null, ref = s ? s.passage : String(d.passage || "").trim();
  if (!s && !parseRef(ref)) return formError(f, "Pick a sermon or type a passage, like Luke 15:11-32.");
  const want = Object.keys(GQ_GAMES).filter((k) => d[`m_${k}`]);
  if (!want.length) return formError(f, "Pick at least one game.");
  aiSheet("Make questions from a sermon", aiWorking("questions"));
  try {
    const text = await passageText(ref);
    const context = s ? sermonContext(s, text) : `Passage: ${ref}.\nPassage text (BSB): ${text || "(not available)"}`;
    const ask = [want.includes("quiz") && `"quiz": 8 multiple-choice questions, each with one right answer and three wrong but believable answers (each answer under 60 characters)`,
      want.includes("scramble") && `"names": up to 6 people or places named in the passage, each one word of 3 to 12 letters, with a short clue that doesn't contain the word`,
      want.includes("who") && `"who": up to 3 people from the passage, each with exactly 5 clues from hardest to easiest that never say their name`,
      want.includes("fake") && `"fake": up to 5 lesser-known facts from the passage, each a sentence with ____ where a short answer (1 to 3 words) goes, and that answer`,
      want.includes("board") && `"board": one or two categories for a quiz board, each a short category name and exactly 5 multiple-choice clues from easiest to hardest, each with one right answer and three wrong but believable answers`,
      want.includes("order") && `"order": up to 2 sets of exactly 4 events from the passage, listed in the order they happened (an empty list if the passage doesn't tell events in order)`].filter(Boolean).join("; ");
    const out = await AI.json(`${AI_RULES}

${context}

Write questions for a church game night about this ${s ? "sermon and its passage" : "passage"}, for all ages. Every answer must come straight from the passage${s ? " or the sermon" : ""}. Give a Bible reference for each, inside ${ref}.
Write: ${ask}.
JSON shape: {"quiz":[{"q":"...","right":"...","wrong":["...","...","..."],"ref":"..."}],"names":[{"word":"...","hint":"...","ref":"..."}],"order":[{"title":"...","events":[{"t":"...","ref":"..."}]}],"who":[{"name":"...","clues":["..."],"ref":"..."}],"fake":[{"q":"... ____ ...","answer":"...","ref":"..."}],"board":[{"cat":"...","clues":[{"q":"...","right":"...","wrong":["...","...","..."],"ref":"..."}]}]}`);
    const items = [];
    for (const x of (want.includes("quiz") ? out?.quiz : null) || []) { const c = gqClean("quiz", x); if (typeof c !== "string") items.push({ game: "quiz", ...c }); }
    for (const x of (want.includes("scramble") ? out?.names : null) || []) { const c = gqClean("scramble", x); if (typeof c !== "string") items.push({ game: "scramble", ...c }); }
    for (const x of (want.includes("order") ? out?.order : null) || []) { const c = gqClean("order", x); if (typeof c !== "string") items.push({ game: "order", ...c }); }
    for (const x of (want.includes("who") ? out?.who : null) || []) { const c = gqClean("who", x); if (typeof c !== "string") items.push({ game: "who", ...c }); }
    for (const x of (want.includes("fake") ? out?.fake : null) || []) { const c = gqClean("fake", x); if (typeof c !== "string") items.push({ game: "fake", ...c }); }
    for (const b of (want.includes("board") ? out?.board : null) || []) {
      const clues = (b?.clues || []).slice(0, 5).map((x, i) => gqClean("board", { ...x, cat: b.cat, level: i + 1 }));
      if (clues.length === 5 && clues.every((c) => typeof c !== "string")) for (const c of clues) items.push({ game: "board", ...c });
    }
    if (!items.length) throw { code: "bad" };
    gqDraft = { items, set: s ? `From "${s.title}"` : `From ${ref}` };
    gqDraftShow();
  } catch (e) { const box = $("#scrim .ai-sheet"); if (box) box.innerHTML = flat(html`<p class="err" role="alert">${aiError(e)}</p><button class="btn ghost" data-act="gq-ai">Try again</button>`); }
};
function gqDraftShow() {
  const d = gqDraft; if (!d) return;
  openSheet("Check the questions", html`<form data-form="gq-ai-add">
    <p class="faint">Drafted with Veritas Logos. Uncheck any you don't want. You can edit them after they're added.</p>
    <div class="gq-draft">${d.items.map((q, i) => html`<label class="check gq-draft-item"><input type="checkbox" name="k${i}" checked><span><small class="tag">${GQ_GAMES[q.game]}</small> <b>${gqSummary(q)}</b>
      ${q.game === "quiz" ? html`<br><small>Right: ${q.right}. Wrong: ${q.wrong.join(", ")}.${q.ref ? ` ${q.ref}` : ""}</small>` : q.game === "who" ? html`<br><small>${q.clues.join(" · ")}</small>` : q.ref ? html`<br><small>${q.ref}</small>` : ""}</span></label>`)}</div>
    <label class="field"><span>Set</span><input type="text" name="set" value="${d.set}" maxlength="60" required><small>Play just this set on the night, or mix it with the rest.</small></label>
    <button class="btn">Add the checked questions</button></form>`, { wide: true });
}
Forms["gq-ai-add"] = (d, f) => {
  if (!gqDraft || !S.can("host.games")) return;
  const set = String(d.set || "").trim().slice(0, 60), at = new Date().toISOString();
  const keep = gqDraft.items.filter((_, i) => d[`k${i}`]);
  if (!keep.length) return formError(f, "Check at least one question.");
  for (const q of keep) S.add("gameQuestions", { ...q, set, by: S.me().id, at });
  gqDraft = null; closeSheet(true);
  toast(`Added ${plural(keep.length, "question")}`);
  go(`gameqs-${keep[0].game}`);
};
