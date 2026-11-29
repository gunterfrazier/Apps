// ---------- Canva: link the church's account, open graphics in Canva, bring finished designs back ----------
// A church links its Canva account once (someone who manages the church or its integrations). After that, anyone who
// makes graphics can:
//   Open in Canva: the graphic goes to Canva as a picture to keep designing on, sized the same. The design is
//     remembered, so the next time Edit in Canva opens the same one.
//   Bring back from Canva: the design comes back as the graphic's picture (layout "Just the picture"), ready for the
//     screens, the media library, sharing and printing. The Canva editor's Return button does this on its own.
//   Bring in a design: any design in the church's Canva account becomes a new graphic.
// The server side is supabase/functions/canva (tokens live encrypted in Vault; see SETUP.md, "Canva").

/** The server calls, in one place (the tests stand in for them with ?debug). */
const CanvaApi = {
  live: null,
  call: (op, body = {}) => Backend.call("canva", { op, churchId: S.state.current, ...body }),
  upload: (file, path) => Backend.upload(file, path),
};
const canvaLive = () => CanvaApi.live ?? (typeof Backend !== "undefined" && Backend.on && Backend.ready);
const canLinkCanva = () => S.can("manage.church") || S.can("manage.integrations");
const canvaOffline = () => toast("Canva links from your church's live app. Nothing connects in this preview.");

function canvaPanel() {
  const k = S.church().canva;
  if (!k && !canLinkCanva()) return "";
  return html`<section class="sec"><div class="panel canva-panel">
    <span class="canva-mark" aria-hidden="true">${icon("image")}</span>
    <div class="canva-text">${k
      ? html`<b>Canva is linked</b><span class="muted">Linked to ${k.name}. Open any graphic in Canva to keep designing, or bring in a design you made there.</span>`
      : html`<b>Design in Canva too</b><span class="muted">Link your church's Canva account to open these graphics in Canva and bring finished designs back for your screens, library and posts.</span>`}</div>
    <div class="btns">${k
      ? html`<button class="btn sm" data-act="canva-browse">${icon("download")}Bring in a design</button>${canLinkCanva() ? html`<button class="btn ghost sm" data-act="canva-unlink">Unlink</button>` : ""}`
      : html`<button class="btn sm" data-act="canva-link">${icon("link")}Link Canva</button>`}</div>
  </div></section>`;
}
/** In the graphic editor, beside Download and Share. */
function canvaButtons(g) {
  if (!S.church().canva) return "";
  return html`<button class="btn ghost" data-act="canva-open" title="Opens in Canva as a picture to keep designing on">${icon("edit")}${g.canva?.designId ? "Edit in Canva" : "Open in Canva"}</button>
    ${g.canva?.designId ? html`<button class="btn ghost" data-act="canva-pull">${icon("download")}Bring back from Canva</button>` : ""}`;
}

/* ----- Linking ----- */
Actions["canva-link"] = async (el) => {
  if (!canvaLive()) return canvaOffline();
  el.disabled = true;
  try { const { url } = await CanvaApi.call("start", { returnTo: `${location.origin}${location.pathname}#graphics` }); location.href = url; }
  catch (e) { toast(e.message || "Canva couldn't be linked"); el.disabled = false; }
};
Actions["canva-unlink"] = () => openSheet("Unlink Canva?", html`<p>Graphics you already brought in stay here, and designs stay in ${S.church().canva?.name || "the Canva account"}. To open graphics in Canva again, someone links it again.</p>
  <div class="btns"><button class="btn danger" data-act="canva-unlink-yes">Unlink Canva</button><button class="btn ghost" data-act="close-sheet">Keep it</button></div>`);
Actions["canva-unlink-yes"] = async (el) => {
  el.disabled = true;
  try {
    if (canvaLive()) await CanvaApi.call("unlink");
    delete S.church().canva; S.save(); closeSheet(true); render(); toast("Canva unlinked");
  } catch (e) { toast(e.message || "It wasn't unlinked"); el.disabled = false; }
};

/* ----- Open a graphic in Canva ----- */
Actions["canva-open"] = async (el) => {
  const g = gfxCurrent(); if (!g) return;
  if (!canvaLive()) return canvaOffline();
  // Opened now, while the click still counts, so the browser doesn't block it; it goes to Canva once the design is ready.
  const win = window.open("", "_blank");
  if (win) try { win.document.title = "Opening Canva"; win.document.body.innerHTML = '<p style="font:16px system-ui;margin:40px;color:#555">Opening your graphic in Canva…</p>'; } catch {}
  el.disabled = true; toast("Getting your graphic ready in Canva");
  try {
    const fm = GFX_FORMATS[g.format] || GFX_FORMATS.post;
    let imageUrl = "";
    if (!g.canva?.designId) {
      const blob = await gfxBlob(g, "image/png", { scale: Math.min(fm.scale || 1, 1) });
      imageUrl = await CanvaApi.upload(new File([blob], `${gfxName(g)}.png`, { type: "image/png" }), `canva/${g.id}-${Date.now()}.png`);
    }
    const r = await CanvaApi.call("open", { graphicId: g.id, designId: g.canva?.designId || "", imageUrl, width: fm.w, height: fm.h, title: g.title || g.headline || "Church graphic" });
    S.update("graphics", g.id, { canva: { ...(g.canva || {}), designId: r.designId, openedAt: new Date().toISOString() } });
    if (win && !win.closed) win.location.href = r.editUrl;
    else openSheet("Open in Canva", html`<p>Your graphic is ready in Canva.</p><a class="btn" href="${r.editUrl}" target="_blank" rel="noopener" data-act="close-sheet">${icon("expand")}Open in Canva</a>`);
    gfxRerender();
  } catch (e) { win?.close(); toast(e.message || "It didn't open in Canva"); }
  el.disabled = false;
};

/* ----- Bring a design back ----- */
/** Puts the design's picture on the graphic, keeping what it looked like before in case it's wanted back. */
async function canvaPullInto(g, designId) {
  const r = await CanvaApi.call("export", { designId });
  const before = g.layout === "picture" ? g.canva?.before : { layout: g.layout, photo: g.photo, dim: g.dim };
  S.update("graphics", g.id, { photo: r.url, layout: "picture", canva: { ...(g.canva || {}), designId, pulledAt: new Date().toISOString(), before } });
  return r;
}
Actions["canva-pull"] = async (el) => {
  const g = gfxCurrent(); if (!g?.canva?.designId) return;
  if (!canvaLive()) return canvaOffline();
  el.disabled = true; toast("Bringing your design back from Canva");
  try { await canvaPullInto(g, g.canva.designId); gfxRerender(); toast("Brought back from Canva. It's this graphic's picture now."); }
  catch (e) { toast(e.message || "It didn't come back from Canva"); }
  el.disabled = false;
};
/** The closest of the graphic sizes to a design's shape. */
function canvaFormat(w, h) {
  const want = (w || 1) / (h || 1);
  return Object.entries(GFX_FORMATS).sort(([, a], [, b]) => Math.abs(Math.log(a.w / a.h / want)) - Math.abs(Math.log(b.w / b.h / want)))[0][0];
}
/** A Canva design as a new graphic. */
async function canvaNewGraphic(designId, { title = "", width, height } = {}) {
  const r = await CanvaApi.call("export", { designId });
  const img = await gfxImage(r.url).catch(() => null);
  const g = S.add("graphics", { ...gfxBase(), by: S.me()?.id || "", title: title || r.title || "From Canva", format: canvaFormat(img?.width || width, img?.height || height),
    layout: "picture", photo: r.url, logo: false, footer: "", canva: { designId, pulledAt: new Date().toISOString() }, updatedAt: new Date().toISOString() });
  return g;
}

/* ----- Bring in any design from the church's Canva account ----- */
const canvaPick = { items: [], next: null, query: "" };
async function canvaList(more = false) {
  const body = $("#scrim .canva-pick-list"); if (!body) return;
  if (!more) { canvaPick.items = []; canvaPick.next = null; body.innerHTML = '<p class="muted">Looking in Canva…</p>'; }
  try {
    const r = await CanvaApi.call("designs", { query: canvaPick.query, continuation: more ? canvaPick.next : "" });
    canvaPick.items.push(...r.items); canvaPick.next = r.continuation;
  } catch (e) { body.innerHTML = ""; body.append(Object.assign(document.createElement("p"), { className: "muted", textContent: e.message || "Canva didn't answer" })); return; }
  body.innerHTML = flat(html`${canvaPick.items.length ? html`<div class="canva-grid">${canvaPick.items.map((d) => html`<button type="button" class="canva-design" data-act="canva-take" data-id="${d.id}">
      <span class="canva-thumb">${d.thumb ? html`<img src="${d.thumb}" alt="" loading="lazy">` : icon("image")}</span><b>${d.title}</b>
      <small class="faint">${d.pages > 1 ? `${d.pages} pages, brings in the first` : d.updated ? fmt(new Date(d.updated * 1000).toISOString(), { month: "short", day: "numeric", year: "numeric" }) : ""}</small></button>`)}</div>`
    : html`<p class="muted">${canvaPick.query ? "No designs match that." : "No designs in this Canva account yet."}</p>`}
    ${canvaPick.next ? html`<p style="text-align:center"><button type="button" class="btn ghost sm" data-act="canva-more">Show more</button></p>` : ""}`);
}
Actions["canva-browse"] = () => {
  if (!canvaLive()) return canvaOffline();
  canvaPick.query = "";
  openSheet("Bring in a design from Canva", html`<form class="canva-search" data-form="canva-search" role="search"><label class="field"><span class="sr">Search your Canva designs</span><input type="search" name="q" placeholder="Search your Canva designs" autocomplete="off"></label><button class="btn ghost sm">${icon("search")}Search</button></form>
    <div class="canva-pick-list"></div>`, { wide: true });
  canvaList();
};
Forms["canva-search"] = (data) => { canvaPick.query = data.q || ""; canvaList(); };
Actions["canva-more"] = (el) => { el.disabled = true; canvaList(true); };
Actions["canva-take"] = async (el) => {
  const d = canvaPick.items.find((x) => x.id === el.dataset.id); if (!d) return;
  $$("#scrim .canva-design").forEach((b) => { b.disabled = true; }); el.classList.add("busy"); toast(`Bringing in ${d.title}`);
  try { const g = await canvaNewGraphic(d.id, { title: d.title, width: d.width, height: d.height }); closeSheet(true); go(`graphic-${g.id}`); toast("Brought in from Canva"); }
  catch (e) { toast(e.message || "It didn't come in"); $$("#scrim .canva-design").forEach((b) => { b.disabled = false; }); el.classList.remove("busy"); }
};

/* ----- Coming back: after linking, and from the Canva editor's Return button ----- */
{
  const list = Screens.graphics;
  Screens.graphics = (tab = "") => {
    const note = { "canva-linked": "Canva is linked. Open a graphic in Canva, or bring in a design.", "canva-cancelled": "Canva wasn't linked.", "canva-expired": "That took too long. Link Canva again." }[tab];
    if (note) { setTimeout(() => { toast(note); history.replaceState(null, "", "#graphics"); }, 0); return list(""); }
    return list(tab);
  };
}
/** #canvaback-<graphic>-<design>: the Return button in Canva. Brings the design back onto its graphic (or a new one). */
Screens.canvaback = (tail = "") => {
  const i = tail.indexOf("-"), gid = decodeURIComponent(i < 0 ? tail : tail.slice(0, i)), design = decodeURIComponent(i < 0 ? "" : tail.slice(i + 1));
  const g = S.get("graphics", gid);
  if (!design || !canGfx()) return { redirect: g ? `graphic-${g.id}` : "graphics" };
  setTimeout(async () => {
    toast("Bringing your design back from Canva");
    try {
      if (g) { await canvaPullInto(S.get("graphics", g.id), design); if (location.hash === `#graphic-${g.id}`) render(); toast("Brought back from Canva"); }
      else { const n = await canvaNewGraphic(design); go(`graphic-${n.id}`); toast("Brought in from Canva"); }
    } catch (e) { toast(e.message || "It didn't come back from Canva"); }
  }, 0);
  return { redirect: g ? `graphic-${g.id}` : "graphics" };
};
