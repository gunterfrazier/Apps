// ---------- The builders' Study pane: Veritas Logos, inside the app ----------
// The Veritas tab shows the people and places the passage names, and searches people, places, topics, church history
// and Bible stories. Each opens as a card with its references: Insert adds a passage as a Scripture block, and the card
// itself can go in as a private note or as text on screen. The data comes from the veritas server function
// (supabase/functions/veritas), which reads what veritaslogos.com publishes. The "Veritas site" tab still shows the
// whole Veritas Logos app beside the writing (49b-builder-desk.js).

const VT_TYPES = [["people", "People"], ["places", "Places"], ["topics", "Topics"], ["history", "Church history"], ["stories", "Bible stories"]];
const vtn = { passages: new Map(), cards: new Map(), type: "people", q: "", results: [], busy: false, open: null, credits: new Set() };
const vtnKey = (type, id) => `${type}:${id}`;

/** Loads what a passage names, once, then redraws the pane. */
function vtnPassage(ref) {
  if (vtn.passages.has(ref)) return vtn.passages.get(ref);
  vtn.passages.set(ref, { loading: true });
  vsCall({ action: "passage", ref }).then((r) => { vtn.passages.set(ref, { people: r?.people || [], places: r?.places || [] }); })
    .catch((e) => { vtn.passages.set(ref, { error: e.message || "Veritas Logos couldn't be reached." }); })
    .finally(() => { if ($(".study[data-tab=veritas]")) render(); });
  return vtn.passages.get(ref);
}
const vtnChip = (type, x) => html`<button type="button" class="vtn-chip ${vtn.open?.type === type && vtn.open?.id === x.id ? "on" : ""}" data-act="vtn-open" data-type="${type}" data-id="${x.id}" title="${x.note || ""}">${x.name}</button>`;

function vtnPanel(ref) {
  if (!vsPossible()) return html`<p class="faint">Veritas Logos' people, places and topics come through the app's server, so they aren't available in this preview. The Veritas site tab works anywhere.</p>`;
  if (vtn.open) return vtnCard();
  const p = vtnPassage(ref);
  return html`<div class="vtn">
    <h3 class="vtn-h">In ${ref}</h3>
    ${p.loading ? html`<p class="faint">Looking in Veritas Logos…</p>` : p.error ? html`<p class="error">${p.error}</p>`
      : !p.people.length && !p.places.length ? html`<p class="faint">No people or places named here.</p>`
      : html`${p.people.length ? html`<p class="vtn-sub">People</p><div class="vtn-chips">${p.people.map((x) => vtnChip("people", x))}</div>` : ""}
        ${p.places.length ? html`<p class="vtn-sub">Places</p><div class="vtn-chips">${p.places.map((x) => vtnChip("places", x))}</div>` : ""}`}
    <h3 class="vtn-h">Look something up</h3>
    <div class="vtn-find"><select data-change="vtn-type" aria-label="What to look up">${VT_TYPES.map(([k, l]) => html`<option value="${k}" ${attr(vtn.type === k, "selected")}>${l}</option>`)}</select>
      <input type="search" data-input="vtn-q" value="${vtn.q}" placeholder="${vtn.type === "topics" ? "Like: forgiveness" : vtn.type === "history" ? "Like: Nicaea" : "Search"}" aria-label="Search ${VT_TYPES.find(([k]) => k === vtn.type)[1]}" autocomplete="off"></div>
    ${vtn.busy ? html`<p class="faint">Searching…</p>` : vtn.results.length ? html`<div class="vtn-results">${vtn.results.map((x) => html`<button type="button" class="vs-result" data-act="vtn-open" data-type="${vtn.type}" data-id="${x.id}"><b>${x.name}</b> <small class="faint">${x.note || ""}</small></button>`)}</div>`
      : vtn.q.trim() ? html`<p class="faint">Nothing found.</p>` : ""}
  </div>`;
}
function vtnCard() {
  const { type, id } = vtn.open, got = vtn.cards.get(vtnKey(type, id));
  const back = html`<button type="button" class="btn ghost sm" data-act="vtn-back">${icon("back")}Back</button>`;
  if (!got || got.loading) return html`<div class="vtn">${back}<p class="faint">Opening…</p></div>`;
  if (got.error || !got.card) return html`<div class="vtn">${back}<p class="error">${got.error || "That couldn't be found."}</p></div>`;
  const c = got.card;
  return html`<article class="vtn vtn-card">${back}
    <h3>${c.title}</h3><p class="vtn-text">${c.text}</p>
    ${c.refs?.length ? html`<p class="vtn-sub">Passages</p><div class="vtn-refs">${c.refs.filter((r) => parseRef(r)).map((r) => html`<span class="vtn-ref"><a href="#bible-${refSlug(parseRef(r))}">${r}</a>
      <button type="button" class="btn ghost sm" data-act="desk-insert" data-ref="${r}" aria-label="Insert ${r}">${icon("plus")}Insert</button></span>`)}</div>` : ""}
    <div class="btns"><button type="button" class="btn sm" data-act="vtn-add" data-as="note">${icon("lock")}Add as a private note</button>
      <button type="button" class="btn ghost sm" data-act="vtn-add" data-as="text">${icon("note")}Add as text on screen</button>
      <a class="btn ghost sm" href="${Veritas.home()}" target="_blank" rel="noopener">${icon("book")}Veritas Logos</a></div>
    ${got.credits?.length ? html`<p class="faint vtn-credit">From Veritas Logos. ${got.credits.join(". ")}.</p>` : ""}
  </article>`;
}

Actions["vtn-open"] = (el) => {
  const type = el.dataset.type, id = el.dataset.id, key = vtnKey(type, id);
  vtn.open = { type, id };
  if (!vtn.cards.has(key)) {
    vtn.cards.set(key, { loading: true });
    vsCall({ action: "card", type, id }).then((r) => vtn.cards.set(key, { card: r?.card, credits: r?.credits || [] }))
      .catch((e) => vtn.cards.set(key, { error: e.message })).finally(() => { if ($(".study[data-tab=veritas]")) render(); });
  }
  render();
};
Actions["vtn-back"] = () => { vtn.open = null; render(); };
Inputs["vtn-type"] = (el) => { vtn.type = el.value; vtn.results = []; vtn.q = ""; render(); $(".vtn-find input")?.focus(); };
let vtnTimer = 0;
Inputs["vtn-q"] = (el) => {
  vtn.q = el.value; clearTimeout(vtnTimer);
  vtnTimer = setTimeout(async () => {
    const q = vtn.q, type = vtn.type;
    if (!q.trim()) { vtn.results = []; render(); return; }
    vtn.busy = true;
    try { const r = await vsCall({ action: "search", type, q }); if (vtn.q === q) vtn.results = r?.results || []; } catch (e) { toast(e.message); vtn.results = []; }
    vtn.busy = false; render();
    const box = $(".vtn-find input"); if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
  }, 250);
};
/** Puts the open card in the document: a private note, or text on screen. Below the selected block, like Insert. */
Actions["vtn-add"] = (el) => {
  const d = S.get("docs", desk.doc), got = vtn.open && vtn.cards.get(vtnKey(vtn.open.type, vtn.open.id)); if (!d || !got?.card || !canEditDoc(d)) return;
  const c = got.card, credit = got.credits?.length ? ` (Veritas Logos. ${got.credits.join(". ")}.)` : " (Veritas Logos)";
  const s = d.blocks.findIndex((b) => b.id === desk.id), at = desk.draft ? desk.at : s < 0 ? d.blocks.length : s + 1;
  const b = el.dataset.as === "text" ? { id: uid(), type: "text", show: true, title: c.title, text: c.text, notes: `Source: Veritas Logos${credit}` }
    : { id: uid(), type: "note", show: false, text: `${c.title}: ${c.text}${credit}`, notes: "" };
  d.blocks.splice(at, 0, b);
  if (desk.draft) desk.at = at + 1; else desk.id = b.id;
  touch(d); render(); toast(`Added ${c.title} as ${el.dataset.as === "text" ? "text" : "a private note"}`);
};
