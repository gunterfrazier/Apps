// ---------- Game night: planning a night ahead ----------
// A saved plan (a gameNights record) lists the night's games in the order they'll be played: any game, as many times
// as you like, each with its rounds, difficulty and where its questions come from. On the night, "Open the room"
// runs the plan. Only people who can host see plans (upgrade-34.sql).

const gpAll = () => (S.state.gameNights || []).filter((n) => n.churchId === S.state.current).sort((a, b) => String(a.date || "9999").localeCompare(String(b.date || "9999")) || String(b.at).localeCompare(String(a.at)));
const gpLevel = (plan, g) => g.level || plan.level || "mixed";

/** About how long one game takes, in seconds: answering time (most finish early), the answer, and its intro. */
function gpSeconds(g, level) {
  const t = LEVEL_TIME[level] || 1, k = GAME_KINDS[g.kind];
  if (g.kind === "board") return 30 + g.rounds * 5 * (8 + (15 + 10) * t * 0.6 + 15) + 120 * t;
  const answer = k.secs * t * 0.7 + (g.kind === "fake" ? k.vote * t * 0.7 : 0);
  return 30 + g.rounds * (answer + 15) + 30;
}
const gpMinutes = (s) => Math.max(1, Math.round(s / 60));
/** The night's schedule: each game's start (from the plan's start time, if it has one) and length. */
function gpSchedule(plan) {
  let at = plan.time ? (+plan.time.slice(0, 2)) * 60 + (+plan.time.slice(3, 5)) : null, total = 0;
  const rows = plan.games.map((g) => {
    const mins = gpMinutes(gpSeconds(g, gpLevel(plan, g))), start = at;
    if (at !== null) at += mins; total += mins;
    return { g, mins, start };
  });
  return { rows, total, end: at };
}
const gpClock = (m) => m === null || m === undefined ? "" : new Date(2000, 0, 1, Math.floor(m / 60) % 24, m % 60).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const gpSources = () => [["both", "Built-in and yours"], ["builtin", "Built-in"], ["veritas", "Generate new from Veritas Logos"], ...(gqAll().length ? [["ours", "Only yours"], ...gqSets().map((s) => [`set:${s}`, `Only the set "${s}"`])] : [])];

// ----- The plan list, on the Game night screen -----
function gpListSection() {
  const plans = gpAll();
  return html`<section class="sec"><h2 class="sec-head">Planned game nights</h2>
    ${plans.length ? html`<div class="rows">${plans.map((p) => { const sch = gpSchedule(p); return html`<div class="row"><a class="body" href="#gameplan-${p.id}" style="color:inherit;text-decoration:none">
        <span class="t">${p.title}</span><span class="s">${[p.date ? gpDay(p.date) : "", plural(p.games.length, "game"), `about ${sch.total} min`, GAME_LEVEL_NAMES[p.level || "mixed"]].filter(Boolean).join(" · ")}</span></a>
        <button class="btn sm" data-act="gp-open" data-id="${p.id}" ${attr(!p.games.length, "disabled")}>${icon("play")}Open the room</button></div>`; })}</div>` : html`<p class="faint">Plan a night ahead: pick the games, their order and difficulty, and open the room from the plan on the night.</p>`}
    <button class="btn ghost" data-act="gp-new" style="margin-top:10px">${icon("plus")}Plan a game night</button></section>`;
}
const gpDay = (ymd) => { const d = new Date(`${ymd}T12:00:00`); return isNaN(d) ? ymd : d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }); };

Actions["gp-new"] = () => {
  if (!S.can("host.games")) return;
  const p = S.add("gameNights", { title: `${S.church().name} game night`, date: "", time: "", level: "mixed", teams: 0,
    games: [{ id: uid(), kind: "quiz", rounds: 5, level: "", source: "both" }], by: S.me().id, at: new Date().toISOString() });
  go(`gameplan-${p.id}`);
};
Actions["gp-open"] = async (el) => {
  const p = S.get("gameNights", el.dataset.id); if (!p?.games.length) return;
  const ungenerated = p.games.filter((g) => g.source === "veritas" && !g.items?.length);
  if (ungenerated.length) { toast(`Prepare the questions for ${listJoin([...new Set(ungenerated.map((g) => GAME_KINDS[g.kind].name))])} first: they're generated from Veritas Logos`); return; }
  const waiting = p.games.filter((g) => !gpReady(g));
  if (waiting.length) { toast(`Approve every prepared question first: ${listJoin([...new Set(waiting.map((g) => GAME_KINDS[g.kind].name))])}`); return; }
  const err = await ghStart(p.title || "Game night", p.games.map((g) => ({ kind: g.kind, rounds: g.rounds, level: gpLevel(p, g), source: g.source || "both", items: g.items?.length ? g.items : undefined })), +p.teams || 0, p.credits || []);
  if (err) toast(err);
};

// ----- The planner -----
Screens.gameplan = (tail) => {
  if (!S.on("games")) return { redirect: "home" };
  if (!S.can("host.games")) return { redirect: "games" };
  const p = S.get("gameNights", tail); if (!p || p.churchId !== S.state.current) return { redirect: "games" };
  const sch = gpSchedule(p), sources = gpSources(), kinds = Object.entries(GAME_KINDS);
  const sel = (field, value, options, label, gid = "") => html`<label class="field gp-sel"><span>${label}</span><select data-change="gp-set" data-field="${field}" ${attr(gid, `data-gid="${gid}"`)}>
    ${options.map(([v, l]) => html`<option value="${v}" ${attr(String(value) === String(v), "selected")}>${l}</option>`)}</select></label>`;
  return {
    title: p.title || "Game night", back: "games", tab: "games", wide: true,
    body: html`<div class="gp"><p class="guide-bar">${guideLink("games", "How planning works")}</p>
      <section class="panel gp-details">
        <label class="field"><span>Name</span><input type="text" value="${p.title}" maxlength="80" data-change="gp-set" data-field="title"></label>
        <label class="field"><span>Date</span><input type="date" value="${p.date || ""}" data-change="gp-set" data-field="date"></label>
        <label class="field"><span>Starts at</span><input type="time" value="${p.time || ""}" data-change="gp-set" data-field="time"></label>
        ${sel("level", p.level || "mixed", Object.entries(GAME_LEVEL_NAMES), "Difficulty for the night")}
        ${sel("teams", p.teams || 0, [[0, "Everyone for themselves"], [2, "2 teams"], [3, "3 teams"], [4, "4 teams"]], "Teams")}
        <p class="faint gp-levelhelp">${GAME_LEVEL_HELP[p.level || "mixed"]}. Each game can have its own.</p>
      </section>
      ${vsNightSection(p)}
      <section class="sec"><h2 class="sec-head">Games, in the order you'll play them</h2>
        ${p.games.length ? html`<ol class="gp-games">${sch.rows.map(({ g, mins, start }, i) => html`<li class="gp-game panel">
          <div class="gp-head"><span class="gp-num">${i + 1}</span><span class="gp-name"><b>${GAME_KINDS[g.kind].name}</b><small class="faint">${start !== null ? `${gpClock(start)} · ` : ""}about ${mins} min</small></span>
            <span class="gp-move"><button class="icon-btn" data-act="gp-move" data-gid="${g.id}" data-dir="-1" aria-label="Move ${GAME_KINDS[g.kind].name} earlier" ${attr(!i, "disabled")}>${icon("up")}</button>
            <button class="icon-btn" data-act="gp-move" data-gid="${g.id}" data-dir="1" aria-label="Move ${GAME_KINDS[g.kind].name} later" ${attr(i === p.games.length - 1, "disabled")}>${icon("down")}</button>
            <button class="icon-btn" data-act="gp-remove" data-gid="${g.id}" aria-label="Remove ${GAME_KINDS[g.kind].name}">${icon("x")}</button></span></div>
          <div class="gp-opts">
            ${sel("rounds", g.rounds, (g.kind === "board" ? [3, 4, 5] : [3, 5, 8, 10]).map((n) => [n, `${n} ${g.kind === "board" ? "categories" : "rounds"}`]), g.kind === "board" ? "Board" : "Rounds", g.id)}
            ${sel("level", g.level || "", [["", `Night's level (${GAME_LEVEL_NAMES[p.level || "mixed"]})`], ...Object.entries(GAME_LEVEL_NAMES)], "Difficulty", g.id)}
            ${sel("source", g.source || "both", sources, "Questions", g.id)}
          </div>${vsGameTopics(p, g)}${gpReviewSection(p, g)}</li>`)}</ol>` : html`<div class="empty panel"><p>No games yet. Add one below.</p></div>`}
        <div class="gp-add"><span class="faint">Add a game:</span>${kinds.map(([k, x]) => html`<button class="btn ghost sm" data-act="gp-add" data-kind="${k}">${icon("plus")}${x.name}</button>`)}</div>
      </section>
      <section class="panel gp-sum">
        <p><b>About ${sch.total} minutes</b>${p.time ? html`, ${gpClock(sch.rows[0]?.start ?? null)} to ${gpClock(sch.end)}` : ""}. ${plural(p.games.length, "game")}.</p>
        ${p.games.some((g) => !g.items?.length) ? html`<p class="faint">Prepare the questions to review, approve and print them. Games you don't prepare pick questions at random on the night.</p>` : ""}
        <div class="btns"><button class="btn" data-act="gp-open" data-id="${p.id}" ${attr(!p.games.length, "disabled")}>${icon("play")}Open the room</button>
          ${p.games.some((g) => !g.items?.length) ? html`<button class="btn ghost" data-act="gp-prepare-all">${icon("check")}Prepare all the questions</button>` : ""}
          <button class="btn ghost" data-act="gp-print" data-id="${p.id}" ${attr(!p.games.length, "disabled")}>${icon("print")}Print the outline</button>
          <button class="btn ghost" data-act="gp-delete" data-id="${p.id}">${icon("trash")}Delete this plan</button></div>
      </section></div>`,
  };
};
const gpPlan = () => S.get("gameNights", splitRoute().tail);
Inputs["gp-set"] = (el) => {
  const p = gpPlan(); if (!p) return;
  const field = el.dataset.field, num = field === "rounds" || field === "teams", v = num ? +el.value : String(el.value).slice(0, 80);
  if (field === "level" && !el.dataset.gid && !GAME_LEVEL_NAMES[v]) return;
  // Prepared questions were picked for the old rounds, level or source: they're picked again when asked.
  let cleared = 0;
  const clear = (g) => { if (g.items?.length) { g.items = undefined; cleared++; } };
  if (el.dataset.gid) { const g = p.games.find((x) => x.id === el.dataset.gid); if (!g) return; g[field] = v; if (["rounds", "level", "source"].includes(field)) clear(g);
    // The first game to generate from Veritas Logos starts the night's topics at every source.
    if (field === "source" && v === "veritas" && !p.about) p.about = { sources: VS_SOURCES.map(([k]) => k), picks: [] }; }
  else { p[field] = field === "title" ? v.trim() || "Game night" : v; if (field === "level") p.games.filter((g) => !g.level).forEach(clear); }
  if (cleared) toast(`${plural(cleared, "game's questions", "games' questions")} cleared: prepare them again`);
  S.update("gameNights", p.id, { games: p.games, about: p.about, [field]: p[field], updated: new Date().toISOString() });
  render();
};
Actions["gp-add"] = (el) => {
  const p = gpPlan(); if (!p || !GAME_KINDS[el.dataset.kind]) return;
  S.update("gameNights", p.id, { games: [...p.games, { id: uid(), kind: el.dataset.kind, rounds: el.dataset.kind === "board" ? 5 : 5, level: "", source: "both" }] });
  render(); toast(`${GAME_KINDS[el.dataset.kind].name} added`);
};
Actions["gp-move"] = (el) => {
  const p = gpPlan(); if (!p) return;
  const i = p.games.findIndex((g) => g.id === el.dataset.gid), j = i + +el.dataset.dir;
  if (i < 0 || j < 0 || j >= p.games.length) return;
  const games = [...p.games]; [games[i], games[j]] = [games[j], games[i]];
  S.update("gameNights", p.id, { games }); render();
  $(`[data-act="gp-move"][data-gid="${el.dataset.gid}"][data-dir="${el.dataset.dir}"]:not([disabled])`)?.focus();
};
Actions["gp-remove"] = (el) => {
  const p = gpPlan(); if (!p) return;
  const gone = p.games.find((g) => g.id === el.dataset.gid);
  S.update("gameNights", p.id, { games: p.games.filter((g) => g.id !== el.dataset.gid) }); render();
  if (gone) toast(`${GAME_KINDS[gone.kind].name} removed`);
};
Actions["gp-delete"] = (el) => {
  const p = S.get("gameNights", el.dataset.id); if (!p) return;
  S.remove("gameNights", p.id); toast("Plan deleted"); go("games");
};
