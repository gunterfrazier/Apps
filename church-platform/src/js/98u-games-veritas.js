// ---------- Game night: questions generated from Veritas Logos ----------
// A planned game can generate new questions from Veritas Logos: people, places, Bible stories, scripture, the Bible
// timeline, church history and topics. The night has its topics (sources, and specific picks such as Moses or Acts 2),
// and each game uses them at random or has its own. The veritas server function (supabase/functions/veritas) returns
// short source cards at the game's level; the drafting AI writes the questions from those cards only, each naming its
// card and a Bible reference; then they go into the same review as every prepared question (98s-games-review.js).

const VS_SOURCES = [["people", "People"], ["places", "Places"], ["stories", "Bible stories"], ["scriptures", "Scriptures"], ["timeline", "Bible timeline"], ["history", "Church history"], ["topics", "Topics"]];
const VS_NAMES = Object.fromEntries(VS_SOURCES);
const vsPossible = () => !!window.__veritasStub || (Backend.on && !!Backend.user);
/** Asks the veritas function (or, in tests, a stand-in). */
async function vsCall(body) {
  const b = { ...body, churchId: S.state.current };
  if (window.__veritasStub) return window.__veritasStub(b);
  if (!Backend.on || !Backend.user) throw new Error("Veritas Logos sources need the app's server, so they aren't available in this preview.");
  return Backend.call("veritas", b);
}
/** What a game is about: its own topics, or the night's. */
const vsAbout = (plan, g) => (g.topics?.own ? g.topics : plan.about) || { sources: [], picks: [] };

// ----- Picking topics: sources, and specific items -----
let vsFind = { scope: "", type: "people", q: "", results: [], busy: false };
function vsPicker(plan, scope) {
  const about = scope === "night" ? plan.about || { sources: [], picks: [] } : plan.games.find((g) => g.id === scope)?.topics || { sources: [], picks: [] };
  const all = VS_SOURCES.every(([k]) => about.sources?.includes(k)), open = vsFind.scope === scope;
  return html`<div class="vs-picker" data-scope="${scope}">
    <div class="vs-sources"><label class="check"><input type="checkbox" data-change="vs-all" data-scope="${scope}" ${attr(all, "checked")}><span><b>All sources</b></span></label>
      ${VS_SOURCES.map(([k, l]) => html`<label class="check"><input type="checkbox" data-change="vs-source" data-scope="${scope}" data-k="${k}" ${attr(about.sources?.includes(k), "checked")}><span>${l}</span></label>`)}</div>
    ${about.picks?.length ? html`<div class="vs-chips">${about.picks.map((p, i) => html`<span class="vs-chip"><small>${VS_NAMES[p.type] || p.type}</small> ${p.name}<button class="icon-btn" data-act="vs-unpick" data-scope="${scope}" data-i="${i}" aria-label="Remove ${p.name}">${icon("x")}</button></span>`)}</div>` : ""}
    ${open ? html`<div class="vs-find">
      <select data-change="vs-type" aria-label="Kind of topic">${VS_SOURCES.map(([k, l]) => html`<option value="${k}" ${attr(vsFind.type === k, "selected")}>${l}</option>`)}</select>
      ${vsFind.type === "scriptures" ? html`<form data-form="vs-ref" class="vs-refform"><input type="text" name="ref" maxlength="40" placeholder="Like: Acts 2:1-13 or Psalm 23" aria-label="Scripture reference" required><button class="btn sm">Add</button></form>`
        : html`<input type="search" data-input="vs-q" value="${vsFind.q}" placeholder="Search ${VS_NAMES[vsFind.type].toLowerCase()}" aria-label="Search ${VS_NAMES[vsFind.type]}" autocomplete="off">`}
      <button class="btn ghost sm" data-act="vs-find-close">Done</button>
      ${vsFind.type !== "scriptures" ? html`<div class="vs-results">${vsFind.busy ? html`<p class="faint">Searching…</p>` : vsFind.results.map((r) => html`<button class="vs-result" data-act="vs-pick" data-scope="${scope}" data-id="${r.id}" data-name="${r.name}"><b>${r.name}</b> <small class="faint">${r.note || ""}</small></button>`)}
        ${!vsFind.busy && vsFind.q && !vsFind.results.length ? html`<p class="faint">Nothing found.</p>` : ""}</div>` : ""}</div>`
      : html`<button class="btn ghost sm" data-act="vs-find" data-scope="${scope}" ${attr(!vsPossible(), "disabled")}>${icon("search")}Add specific people, places, stories, scriptures…</button>`}
  </div>`;
}
/** The night's topics: shown when a game generates from Veritas Logos. */
function vsNightSection(plan) {
  if (!plan.games.some((g) => g.source === "veritas")) return "";
  return html`<section class="panel vs-night"><h2 class="sec-head" style="margin-top:0">What the night is about</h2>
    <p class="faint">Questions are generated from Veritas Logos. Pick the sources, add anything specific, and each game uses these at random unless it has its own.</p>
    ${!vsPossible() ? html`<p class="error">Veritas Logos sources need the app's server, so they aren't available in this preview.</p>` : ""}
    ${vsPicker(plan, "night")}</section>`;
}
/** A generating game's topics: the night's at random, or its own. */
function vsGameTopics(plan, g) {
  if (g.source !== "veritas") return "";
  const own = !!g.topics?.own;
  return html`<div class="vs-game"><div class="radios">
    <label><input type="radio" name="vs-mode-${g.id}" data-change="vs-mode" data-gid="${g.id}" value="night" ${attr(!own, "checked")}><span>Random from the night's topics</span></label>
    <label><input type="radio" name="vs-mode-${g.id}" data-change="vs-mode" data-gid="${g.id}" value="own" ${attr(own, "checked")}><span>Its own topics</span></label></div>
    ${own ? vsPicker(plan, g.id) : ""}</div>`;
}
function vsScope(plan, scope) {
  if (scope === "night") return (plan.about ||= { sources: [...VS_SOURCES.map(([k]) => k)], picks: [] });
  const g = plan.games.find((x) => x.id === scope); return g ? (g.topics ||= { own: true, sources: [], picks: [] }) : null;
}
function vsChanged(plan, scope) {
  // Prepared questions were generated from the old topics.
  const games = scope === "night" ? plan.games.filter((g) => g.source === "veritas" && !g.topics?.own) : plan.games.filter((g) => g.id === scope);
  let n = 0; for (const g of games) if (g.items?.length) { g.items = undefined; n++; }
  S.update("gameNights", plan.id, { about: plan.about, games: plan.games, updated: new Date().toISOString() });
  if (n) toast(`${plural(n, "game's questions", "games' questions")} cleared: prepare them again`);
  render();
}
Inputs["vs-all"] = (el) => { const p = gpPlan(), a = vsScope(p, el.dataset.scope); if (!a) return; a.sources = el.checked ? VS_SOURCES.map(([k]) => k) : []; vsChanged(p, el.dataset.scope); };
Inputs["vs-source"] = (el) => { const p = gpPlan(), a = vsScope(p, el.dataset.scope); if (!a) return; a.sources = el.checked ? [...new Set([...(a.sources || []), el.dataset.k])] : (a.sources || []).filter((k) => k !== el.dataset.k); vsChanged(p, el.dataset.scope); };
Inputs["vs-mode"] = (el) => {
  const p = gpPlan(), g = p?.games.find((x) => x.id === el.dataset.gid); if (!g) return;
  g.topics = el.value === "own" ? { own: true, sources: [...(p.about?.sources || [])], picks: [] } : null;
  vsChanged(p, g.id);
};
Actions["vs-find"] = (el) => { vsFind = { scope: el.dataset.scope, type: "people", q: "", results: [], busy: false }; render(); $(".vs-find input[type=search]")?.focus(); };
Actions["vs-find-close"] = () => { vsFind.scope = ""; render(); };
Inputs["vs-type"] = (el) => { vsFind.type = el.value; vsFind.results = []; vsFind.q = ""; render(); $(".vs-find input")?.focus(); };
let vsTimer = 0;
Inputs["vs-q"] = (el) => {
  vsFind.q = el.value; clearTimeout(vsTimer);
  vsTimer = setTimeout(async () => {
    const q = vsFind.q, type = vsFind.type; if (!q.trim()) { vsFind.results = []; render(); return; }
    vsFind.busy = true;
    try { const r = await vsCall({ action: "search", type, q }); if (vsFind.q === q) vsFind.results = r?.results || []; }
    catch (e) { toast(e.message); vsFind.results = []; }
    vsFind.busy = false; render();
    const box = $(".vs-find input[type=search]"); if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
  }, 250);
};
Actions["vs-pick"] = (el) => {
  const p = gpPlan(), a = vsScope(p, el.dataset.scope); if (!a) return;
  if (!(a.picks ||= []).some((x) => x.type === vsFind.type && x.id === el.dataset.id)) a.picks.push({ type: vsFind.type, id: el.dataset.id, name: el.dataset.name });
  vsChanged(p, el.dataset.scope);
};
Forms["vs-ref"] = (d, f) => {
  const ref = String(d.ref || "").trim();
  if (!parseRef(ref)) return formError(f, "Type a reference, like Acts 2:1-13.");
  const p = gpPlan(), a = vsScope(p, vsFind.scope); if (!a) return;
  (a.picks ||= []).push({ type: "scriptures", id: ref, name: ref });
  vsChanged(p, vsFind.scope);
};
Actions["vs-unpick"] = (el) => { const p = gpPlan(), a = vsScope(p, el.dataset.scope); if (!a) return; a.picks.splice(+el.dataset.i, 1); vsChanged(p, el.dataset.scope); };

// ----- Generating -----
const VS_SHAPES = {
  quiz: `{"q":"the question","right":"the right answer","wrong":["three","wrong but believable","answers"],"ref":"Book 1:2","source":"the card's title","level":"easy|medium|hard"}`,
  scramble: `{"word":"ONE word, a person or place, 3 to 12 letters","hint":"a short clue that doesn't contain the word","ref":"Book 1:2","source":"…","level":"…"}`,
  order: `{"title":"what the events are","events":[{"t":"first event","ref":"Book 1:2"},{"t":"second"},{"t":"third"},{"t":"last"}],"source":"…","level":"…"} (exactly four events, in the order they happened)`,
  who: `{"name":"the person","also":["other names they go by"],"clues":["five clues","hardest first","never saying the name","…","…"],"ref":"Book 1:2","source":"…","level":"…"}`,
  fake: `{"q":"a little-known fact with ____ where a 1 to 3 word answer goes","answer":"the real answer","ref":"Book 1:2","source":"…","level":"…"}`,
  board: `{"cat":"a short category name","clues":[five clues from easiest to hardest, each {"q":"…","right":"…","wrong":["…","…","…"],"ref":"…"}],"source":"…","level":"…"}`,
};
/** New questions for a game from Veritas Logos: [{ key, t, tag, from, ok:false }] plus the credits to show. */
async function vsGenerate(plan, g, count, avoid = []) {
  const level = gpLevel(plan, g), about = vsAbout(plan, g);
  if (!about.sources?.length && !about.picks?.length) throw new Error(`Pick what ${GAME_KINDS[g.kind].name} is about first.`);
  const mat = await vsCall({ action: "material", sources: about.sources, picks: about.picks, level, count: Math.min(30, Math.max(4, count * 2)) });
  const cards = mat?.cards || []; if (!cards.length) throw new Error("Veritas Logos had nothing to draw on for those topics.");
  const out = await AI.json(`${AI_RULES}

Write ${count} ${g.kind === "board" ? "categories" : "questions"} for a church game night: ${GAME_KINDS[g.kind].name}. ${GAME_KINDS[g.kind].blurb}
Level: ${GAME_LEVEL_NAMES[level]}, ${GAME_LEVEL_HELP[level].toLowerCase()}.${level === "kids" ? " Use short sentences and simple words." : ""}${level === "mixed" ? " Spread them from easy to hard, and say each one's level." : ""}
Use only facts the source cards below state, or that the Bible verses they cite say. Each one names the card it came from ("source") and a Bible reference. Don't repeat a question.${avoid.length ? ` Don't use these again: ${avoid.slice(0, 20).join("; ")}.` : ""}

Source cards from Veritas Logos:
${cards.map((c, i) => `[${i + 1}] ${VS_NAMES[c.type] || c.type}: ${c.title}. ${c.text}${c.refs?.length ? ` (${c.refs.join("; ")})` : ""}`).join("\n")}

Reply with {"items":[…]}, each item shaped like ${VS_SHAPES[g.kind]}.`);
  const tagOf = (x) => level === "mixed" ? ({ kids: "k", easy: "e", medium: "m", hard: "h" }[String(x?.level || "").toLowerCase()] || "m") : { kids: "k", easy: "e", medium: "m", hard: "h" }[level];
  const items = [];
  for (const x of (out?.items || []).slice(0, count)) {
    const back = gqBack(g.kind, x); if (typeof back === "string") continue;
    items.push({ key: `v${uid()}`, t: back[0], tag: tagOf(x), from: String(x.source || "").slice(0, 80), ok: false, flag: null });
  }
  if (level === "mixed") items.sort((a, b) => "kemh".indexOf(a.tag) - "kemh".indexOf(b.tag));
  plan.credits = [...new Set([...(plan.credits || []), ...(mat.credits || [])])];
  return items;
}
