// ---------- Verse pictures from Veritas Logos, added as slides ----------
// Veritas Logos' Picture page makes a picture of the verses someone picked and can send it here as a link:
// #versepic-<code>, which carries the words, the reference, the translation and the design (decodeVerseArt). This
// screen draws it with the same code Veritas Logos uses (verse-art.js, inlined by build.mjs), at full projector size,
// and adds it as a picture slide to a sermon, lesson or Bible study guide the person can edit here. Nobody else's
// documents are offered: canEditDoc decides, as it does in the builders.

const vpic = { code: "", size: "slide" };
const vpicDocs = () => S.list("docs").filter((d) => DOC_KINDS[d.kind] && canEditDoc(d))
  .sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.updated || "").localeCompare(a.updated || ""));

Screens.versepic = (code = "") => {
  const art = decodeVerseArt(code);
  if (!art) return { title: "Verse picture", back: "home", body: html`<div class="panel" style="margin-top:16px"><p style="margin:0">That link to a verse picture is incomplete. Make it again from Veritas Logos.</p></div>` };
  if (vpic.code !== code) Object.assign(vpic, { code, size: art.size === "four3" ? "four3" : "slide" });
  if (!S.isMember()) return { title: "Add a verse slide", back: "home", body: needMember("add slides to its sermons and lessons") };
  const docs = vpicDocs();
  const kinds = Object.keys(DOC_KINDS).filter((k) => docs.some((d) => d.kind === k));
  return {
    title: "Add a verse slide", back: "home",
    body: html`<p class="muted" style="margin-top:14px">${art.reference}${art.translation ? `, ${art.translation}` : ""}, from Veritas Logos. Choose where it goes; it's added as a picture slide at the end, and you can move it from there.</p>
      <div class="vpic-frame"><canvas id="vpic-canvas" role="img" aria-label="${art.reference} on a slide"></canvas></div>
      <div class="chips" role="group" aria-label="Slide shape" style="margin-top:10px">${[["slide", "16:9 screen"], ["four3", "4:3 screen"]].map(([k, l]) => html`<button class="chip" data-act="vpic-size" data-size="${k}" aria-pressed="${vpic.size === k}">${l}</button>`)}</div>
      ${docs.length ? kinds.map((k) => html`<section class="sec"><h2 class="sec-head">${DOC_KINDS[k].many}</h2><div class="rows">${docs.filter((d) => d.kind === k).slice(0, 12).map((d) => html`
          <div class="row"><span class="lead-ic">${icon(DOC_KINDS[k].icon)}</span><span class="body"><span class="t">${d.title || "Untitled"}</span><span class="s">${d.date ? fmtShort(fromIsoDay(d.date)) : "No date yet"}${d.passage ? `, ${d.passage}` : ""}</span></span>
            <button class="btn sm" data-act="vpic-add" data-id="${d.id}">Add</button></div>`)}</div></section>`)
      : html`<div class="panel" style="margin-top:16px"><p style="margin-top:0">There's no sermon, lesson or study guide at ${S.church().name} that you can add slides to.</p>
          <p class="faint" style="margin:0">Ask whoever plans them to give your role the builders, or start your own under Teaching.</p></div>`}`,
    after() { vpicDraw(art); },
  };
};
async function vpicDraw(art) {
  const c = $("#vpic-canvas"); if (!c) return;
  await verseArtFonts();
  drawVerseArt(c, { ...art, size: vpic.size, scale: 0.5 });
}
Actions["vpic-size"] = (el) => { vpic.size = el.dataset.size; render(); };
Actions["vpic-add"] = async (el) => {
  const art = decodeVerseArt(vpic.code), d = S.get("docs", el.dataset.id);
  if (!art || !d || !canEditDoc(d)) return;
  el.disabled = true; el.textContent = "Adding...";
  try {
    await verseArtFonts();
    const canvas = drawVerseArt(document.createElement("canvas"), { ...art, size: vpic.size });
    let image;
    if (Backend.on) {
      const blob = await new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("The picture couldn't be made."))), "image/png"));
      const name = `${art.reference.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "verse"}.png`;
      image = await Backend.upload(new File([blob], name, { type: "image/png" }), `sermons/${d.id}/${Date.now()}-${name}`);
    } else image = canvas.toDataURL("image/jpeg", 0.88);   // this browser only: a smaller picture to keep in storage
    d.blocks.push({ id: uid(), type: "media", show: true, notes: "", image, url: "", caption: `${art.reference}${art.translation ? ` (${art.translation})` : ""}`, ...(d.kind === "lesson" ? { home: false } : {}), from: "veritas" });
    touch(d); S.save();
    toast(`Added to ${d.title || "the document"}`);
    go(`build-${d.id}`);
  } catch (e) {
    console.error(e); el.disabled = false; el.textContent = "Add";
    toast(e.message || "The slide couldn't be added. Try again.");
  }
};

// ----- The demo church: the sample sermon already has one, so the slide shows what arrives -----
function vpicDemoSlide() {
  if (!(SANDBOX || IN_PREVIEW) || S.state.vpicDemo) return;
  const d = S.get("docs", "riverside-doc-vine"); if (!d?.blocks) return;
  S.state.vpicDemo = true;
  const art = { text: "I am the vine; you are the branches. The one who remains in Me, and I in him, will bear much fruit. For apart from Me you can do nothing.", reference: "John 15:5", translation: "BSB", design: "hills", size: "slide" };
  verseArtFonts().then(() => {
    const image = drawVerseArt(document.createElement("canvas"), { ...art, scale: 0.5 }).toDataURL("image/jpeg", 0.85);
    const at = d.blocks.findIndex((b) => b.type === "scripture");
    d.blocks.splice(at >= 0 ? at + 1 : d.blocks.length, 0, { id: uid(), type: "media", show: true, notes: "Made in Veritas Logos.", image, url: "", caption: "John 15:5 (BSB)", from: "veritas" });
    S.save();
  });
}
{
  const after = sandboxAfterRender;
  sandboxAfterRender = (head) => { after(head); try { if (S.church()) vpicDemoSlide(); } catch (e) { console.error(e); } };
}
