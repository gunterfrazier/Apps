// ---------- Game night: the printed outline ----------
// From a plan: an itinerary (each game's start time, level, rounds and length), how to play each game, and the
// prepared questions printed one of four ways: questions only, an answer key only, questions with their answers, or the
// questions and then the answers on their own pages. Answer letters match between the question sheet and the key.

const GAME_HOWTO = {
  quiz: { play: "A question and four answers appear on the screen. Tap the answer on your phone before time runs out. Right answers score 500 to 1,000 points: the faster, the more.", host: "The answer shows by itself once everyone has answered." },
  scramble: { play: "The letters of a Bible name or place are mixed up, with a clue. Type the name on your phone. You have three tries, and each miss is worth a little less. Halfway through, the first letter appears.", host: "Read the clue aloud for anyone who can't see the screen." },
  order: { play: "Four events appear, mixed up. Tap them on your phone from earliest to latest, then lock it in. Each one in the right place scores, with a bonus for getting all four quickly.", host: "After the answer, the screen shows the order with references: a good moment to read one aloud." },
  who: { play: "Clues about someone in the Bible appear one at a time, hardest first. Type who it is on your phone whenever you know. Guessing earlier scores more; you have three tries.", host: "Other names count too, like Simon for Peter or Saul for Paul." },
  fake: { play: "A little-known fact appears with a blank. Write a fake answer that sounds true. Then all the fakes and the real answer go up together: pick the one you think is true. You score 1,000 for finding the truth and 500 for every player your fake fools.", host: "Best with four or more players. Writing the real answer isn't allowed, so it stays a secret." },
  board: { play: "A board of categories, with clues worth 200 to 1,000. The last person to answer right picks the next clue. Buzz in on your phone: the fastest reaction answers. Right wins the clue's points and the next pick; wrong loses them and the others can buzz. At the end, everyone wagers on one final clue.", host: "You can also pick a clue by clicking it on the big screen. Scores can go below zero." },
};

/** The same mix every time for the same question, so the sheet's letters and the answer key agree. */
function gpMix(list, seed) {
  let h = 2166136261; for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rand = () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  const out = [...list]; for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out;
}
const L = "ABCD";

/** One prepared question for the sheet: { q: what players see, a: the answer }. */
function gpPrintItem(kind, it) {
  const o = gqObj(kind, it.t), ref = (r) => r ? ` (${r})` : "";
  if (kind === "quiz") {
    const opts = gpMix([o.right, ...o.wrong], it.key), at = opts.indexOf(o.right);
    return { q: html`${o.q}<ol class="abc">${opts.map((x) => html`<li>${x}</li>`)}</ol>`, a: html`${L[at]}. ${o.right}${ref(o.ref)}` };
  }
  if (kind === "scramble") {
    let letters = gpMix([...o.word], it.key).join(""); if (letters === o.word) letters = [...o.word].reverse().join("");
    return { q: html`<span class="mono">${letters}</span>. ${o.hint}`, a: html`${o.word}${ref(o.ref)}` };
  }
  if (kind === "order") {
    const shown = gpMix(o.events.map((e, n) => ({ ...e, n })), it.key);
    return { q: html`${o.title}: earliest first<ol class="abc">${shown.map((e) => html`<li>${e.t}</li>`)}</ol>`, a: html`${o.events.map((e) => L[shown.findIndex((x) => x.t === e.t)]).join(", ")}: ${o.events.map((e) => e.t).join(" → ")}` };
  }
  if (kind === "who") return { q: html`Who am I?<ol>${o.clues.map((c) => html`<li>${c}</li>`)}</ol>`, a: html`${o.name}${o.also.length ? ` (or ${o.also.join(", ")})` : ""}${ref(o.ref)}` };
  if (kind === "fake") return { q: html`${o.q}`, a: html`${o.answer}${ref(o.ref)}` };
  // Bible Board: a category's five clues.
  const clues = o.clues.map((c, n) => { const opts = gpMix([c.right, ...c.wrong], `${it.key}:${n}`); return { v: BOARD_VALUES[n], c, opts, at: opts.indexOf(c.right) }; });
  return { q: html`<b>${o.cat}</b><ol class="board">${clues.map(({ v, c, opts }) => html`<li><b>${v}</b> ${c.q}<ol class="abc">${opts.map((x) => html`<li>${x}</li>`)}</ol></li>`)}</ol>`,
    a: html`<b>${o.cat}</b>: ${clues.map(({ v, c, at }) => `${v}: ${L[at]}. ${c.right}${ref(c.ref)}`).join("; ")}` };
}
function gpPrintHtml(p, { itinerary = true, howto = true, questions = "both" } = {}) {
  const sch = gpSchedule(p), date = p.date ? gpDay(p.date) : "", when = p.time ? `${gpClock(sch.rows[0]?.start ?? null)} to ${gpClock(sch.end)}` : `about ${sch.total} minutes`;
  const kinds = [...new Set(p.games.map((g) => g.kind))];
  const head = html`<h1>${p.title}</h1><p class="muted">${[date, when, plural(p.games.length, "game"), p.teams ? `${p.teams} teams` : "", `${GAME_LEVEL_NAMES[p.level || "mixed"]} difficulty`].filter(Boolean).join(" · ")}</p>`;
  const itin = itinerary ? html`<h2>Itinerary</h2><table><thead><tr>${p.time ? html`<th>Time</th>` : ""}<th>#</th><th>Game</th><th>Level</th><th>Rounds</th><th>About</th></tr></thead>
    <tbody>${sch.rows.map(({ g, mins, start }, i) => html`<tr>${p.time ? html`<td>${gpClock(start)}</td>` : ""}<td>${i + 1}</td><td>${GAME_KINDS[g.kind].name}</td><td>${GAME_LEVEL_NAMES[gpLevel(p, g)]}</td>
      <td>${g.kind === "board" ? plural(g.rounds, "category", "categories") : g.rounds}</td><td>${mins} min</td></tr>`)}</tbody></table>
    <h3>Before you start</h3><ul><li>Put the Game night screen on the TV or projector, and check the sound and Wi-Fi.</li>
      <li>Players join on their phones: scan the QR code or open the app's address with #play and type the 4-letter code. No account needed.</li>
      ${p.teams ? html`<li>${p.teams} teams are split evenly when you start. Tap a name in the lobby to move someone.</li>` : ""}
      <li>Press Space (or Next) to move through the night. Each game starts with its own instructions on the screen.</li></ul>` : "";
  const how = howto ? html`<h2>How to play</h2>${kinds.map((k) => html`<h3>${GAME_KINDS[k].name}</h3><p>${GAME_HOWTO[k].play}</p><p class="muted">For the host: ${GAME_HOWTO[k].host}</p>`)}` : "";
  const games = p.games.map((g, i) => ({ g, i, items: (g.items || []).map((it) => gpPrintItem(g.kind, it)) }));
  const title = ({ g, i }) => `Game ${i + 1}: ${GAME_KINDS[g.kind].name} (${GAME_LEVEL_NAMES[gpLevel(p, g)]})`;
  const none = html`<p class="muted">Questions for this game are picked at random on the night.</p>`;
  const qList = (x, withA) => x.items.length ? html`<ol class="qs">${x.items.map((q) => html`<li>${q.q}${withA ? html`<p class="ans">Answer: ${q.a}</p>` : ""}</li>`)}</ol>` : none;
  const aList = (x) => x.items.length ? html`<ol class="qs">${x.items.map((q) => html`<li>${q.a}</li>`)}</ol>` : none;
  let qs = "";
  if (questions === "questions") qs = html`<h2 class="newpage">Questions</h2>${games.map((x) => html`<h3>${title(x)}</h3>${qList(x, false)}`)}`;
  if (questions === "key") qs = html`<h2 class="newpage">Answer key</h2>${games.map((x) => html`<h3>${title(x)}</h3>${aList(x)}`)}`;
  if (questions === "both") qs = html`<h2 class="newpage">Questions and answers</h2>${games.map((x) => html`<h3>${title(x)}</h3>${qList(x, true)}`)}`;
  if (questions === "separate") qs = html`<h2 class="newpage">Questions</h2>${games.map((x) => html`<h3>${title(x)}</h3>${qList(x, false)}`)}
    <h2 class="newpage">Answer key</h2>${games.map((x) => html`<h3>${title(x)}</h3>${aList(x)}`)}`;
  return flat(html`<style>
      table { border-collapse: collapse; width: 100%; margin: 6px 0 10px; } th, td { border-bottom: 1px solid #ccc; padding: 4px 6px; text-align: left; font-size: 11pt; }
      h3 { font-size: 12pt; margin: 12px 0 2px; } .newpage { break-before: page; } .qs > li { margin: 0 0 8px; break-inside: avoid; }
      ol.abc { list-style: upper-alpha; margin: 2px 0; } ol.board { list-style: none; padding: 0; } ol.board > li { margin: 4px 0; } .ans { margin: 2px 0 0; font-weight: 700; }
      .mono { font-family: ui-monospace, Menlo, monospace; letter-spacing: .2em; font-weight: 700; } .credit { margin-top: 18px; font-size: 9pt; color: #666; }
    </style>${head}${itin}${how}${qs}<p class="credit">Game night outline from Our Faithful Church App. Check the references in your own Bible.${p.credits?.length ? ` Questions drawn from Veritas Logos. ${p.credits.join(". ")}.` : ""}</p>`);
}

Actions["gp-print"] = (el) => {
  const p = S.get("gameNights", el.dataset.id); if (!p) return;
  const prepared = p.games.some((g) => g.items?.length), waiting = p.games.filter((g) => !gpReady(g)).length;
  openSheet("Print the outline", html`<form data-form="gp-print"><input type="hidden" name="id" value="${p.id}">
    <label class="check"><input type="checkbox" name="itinerary" checked><span>Itinerary: each game's time, level and length</span></label>
    <label class="check"><input type="checkbox" name="howto" checked><span>How to play each game</span></label>
    <fieldset class="field" style="border:0;padding:0"><legend>Questions</legend><div class="radios gp-printq">
      ${[["none", "Don't print questions"], ["questions", "Questions only"], ["key", "Answer key only"], ["both", "Questions with their answers"], ["separate", "Questions, then the answers on separate pages"]]
        .map(([v, l]) => html`<label><input type="radio" name="questions" value="${v}" ${attr(v === (prepared ? "separate" : "none"), "checked")} ${attr(v !== "none" && !prepared, "disabled")}><span>${l}</span></label>`)}</div>
      ${!prepared ? html`<small>Prepare the questions to print them.</small>` : waiting ? html`<small>${plural(waiting, "game")} still ${waiting === 1 ? "has" : "have"} questions to approve.</small>` : ""}</fieldset>
    <button class="btn">${icon("print")}Print</button></form>`);
};
Forms["gp-print"] = (d) => {
  const p = S.get("gameNights", d.id); if (!p) return;
  closeSheet(true);
  printDoc(p.title || "Game night", gpPrintHtml(p, { itinerary: !!d.itinerary, howto: !!d.howto, questions: d.questions || "none" }));
};
