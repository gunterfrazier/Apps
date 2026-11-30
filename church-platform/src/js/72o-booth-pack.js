// ---------- The Sunday Pack on the booth computer ----------
// When the internet goes down on a Sunday, the booth runs the service from this week's Sunday Pack (78b-local-vault.js):
//  - Whenever the booth or the presenter opens online on a computer that has the church's backup key (Admin, Backups),
//    it keeps a fresh pack in this browser's storage, encrypted, replacing the last one (at most every 12 hours). It
//    also asks the service worker to save the pictures and videos this week's slides use.
//  - Offline, with a plan missing or not, the offline bar and the booth offer "Run from this week's Sunday Pack". The
//    pack's service plans, songs, lessons and sermons are added to the app (never over anything newer already here),
//    marked as coming from the pack. They are read-only copies: they're never sent back to the server, and the
//    server's own copies replace them once the app loads again online.
//  - An expired pack (seven days after it was made) won't load. Running from one adds a line to the activity log, which
//    syncs when the internet is back.
// The pack's families and pickup lists stay in the pack for kids check-in through the local hub (Phase B4).

const PACK_REFRESH_MS = 12 * 3600e3, PACK_KINDS = ["services", "songs", "docs"];
const packKey = (cid = S.state.current) => `pack:${cid}`;
const boothPack = { head: null, loaded: false, busy: false };

/** Opens an encrypted file with the key kept on this computer (no recovery key typed on a Sunday morning). */
async function openVaultHere(text, k) {
  const file = JSON.parse(text), { iv, ct, ...meta } = file;
  if (file.format !== VAULT_FORMAT || (file.keyId && file.keyId !== k.id)) throw new Error("This computer's key doesn't open that pack.");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: new TextEncoder().encode(JSON.stringify(meta)) }, k.key, unb64(ct));
  return { meta, data: JSON.parse(new TextDecoder().decode(plain)) };
}
/** The pictures and videos the week's slides use, read from the slides as they'd be drawn. */
function packMediaUrls(services) {
  const urls = new Set();
  services.forEach((p) => {
    const data = slidesFor("service", p.id);
    (data?.slides || []).forEach((s) => {
      const out = flat(slideHtml(s));
      for (const m of out.matchAll(/(?:src="|url\(&quot;|url\(")([^"&)]+)/g)) if (!/^(data|blob):/.test(m[1])) urls.add(new URL(m[1].replace(/&amp;/g, "&"), location.href).href);
    });
  });
  return [...urls];
}
function packCacheMedia(services) {
  const urls = packMediaUrls(services);
  if (!urls.length || !navigator.serviceWorker?.controller) return;
  navigator.serviceWorker.controller.postMessage({ type: "ofc-cache", urls }, [new MessageChannel().port2]);
}

/** Keeps a fresh pack on this computer, when it can. */
async function boothPackRefresh(force = false) {
  const c = S.church();
  if (boothPack.busy || !c?.vault?.keyId || !S.isMember() || !S.can("present") || Offline.now() || !vaultSupported()) return;
  boothPack.busy = true;
  try {
    const k = await vaultKeyHere(); if (!k || k.id !== c.vault.keyId) return;
    const kept = await vaultGet(packKey()).catch(() => null);
    if (!force && kept && Date.now() - new Date(kept.head.made).getTime() < PACK_REFRESH_MS) { boothPack.head = kept.head; return; }
    const [head, text] = await vaultMake("sunday-pack");
    await vaultPut(packKey(), { head, text });
    boothPack.head = head;
    packCacheMedia(upcomingPlans().filter((p) => p.date <= isoDay(new Date(Date.now() + 7 * DAY))));
  } catch (e) { console.warn("Sunday Pack", e); } finally { boothPack.busy = false; }
}
// Only on the booth's own screens, and it redraws only when a pack's label first becomes known there.
addEventListener("hashchange", () => {
  if (!/^#(present-service|booth)/.test(location.hash) || !S.church()?.vault?.keyId) return;
  const had = !!boothPack.head;
  boothPackRefresh().then(() => { if (!had && boothPack.head && /^#(present-service|booth)/.test(location.hash)) render(); }).catch(() => {});
});

/** Adds the pack's plans, songs, lessons and sermons to the app, without replacing anything already here. */
async function boothPackRun() {
  try {
    const kept = await vaultGet(packKey()), k = await vaultKeyHere();
    if (!kept || !k) { toast("There's no Sunday Pack on this computer. One is kept when the booth opens online after backups are set up."); return; }
    if (new Date(kept.head.expires) < new Date()) { toast(`This computer's Sunday Pack expired on ${fmtShort(new Date(kept.head.expires))}.`); return; }
    const { meta, data } = await openVaultHere(kept.text, k);
    let added = 0;
    PACK_KINDS.forEach((kind) => {
      const list = (S.state[kind] ||= []);
      (data[kind] || []).forEach((r) => { if (!list.some((x) => x.id === r.id)) { list.push({ ...r, _fromPack: true }); added++; } });
    });
    Object.assign(boothPack, { head: meta, loaded: true });
    S.save();
    logActivity(`Ran this week's service from the Sunday Pack made ${fmtShort(new Date(meta.made))}`, "sensitive-kids");
    toast(added ? `Running from the Sunday Pack: ${plural(added, "plan, song or lesson", "plans, songs and lessons")} added.` : "Running from the Sunday Pack. Everything in it was already here.");
    render();
  } catch (e) { toast(e.message || "The Sunday Pack couldn't be opened on this computer."); }
}
Actions["booth-pack-run"] = () => boothPackRun();

/** The offer, for the offline bar, the booth's page and the booth's status bar. */
function boothPackOffer() {
  if (!boothPack.head || !S.isMember() || !S.can("present")) return "";
  if (boothPack.loaded) return html`<span class="pack-note">Running from the Sunday Pack made ${fmtShort(new Date(boothPack.head.made))}</span>`;
  if (!Offline.now()) return "";
  return html`<button type="button" class="btn sm" data-act="booth-pack-run">Run from this week's Sunday Pack</button>`;
}
// Read the pack's label (not its contents) at start, so the offer can show offline.
setTimeout(() => { if (vaultSupported() && S.church()?.vault?.keyId && S.can("present")) vaultGet(packKey()).then((kept) => { if (kept && !boothPack.head) { boothPack.head = kept.head; if (Offline.now()) render(); } }).catch(() => {}); }, 1500);
{
  const bar = offlineBar;
  offlineBar = () => { const b = bar(), offer = boothPackOffer(); return b && offer ? raw(String(b).replace(/<\/div>\s*$/, `${flat(offer)}</div>`)) : b; };
  const booth = Screens.booth;
  Screens.booth = () => { const v = booth(); const offer = boothPackOffer(); if (offer && v.page) v.page = raw(String(v.page).replace(`<main class="booth-main">`, `<main class="booth-main"><div class="panel pack-offer">${Offline.now() ? "<p><b>The internet is down.</b> This computer has this week's Sunday Pack.</p>" : ""}${flat(offer)}</div>`)); return v; };
  const status = boothStatus;
  boothStatus = (tail) => { const s = String(status(tail)), offer = boothPackOffer(); return offer ? raw(s.replace(`<span class="bd-st bd-clock">`, `${flat(offer)}<span class="bd-st bd-clock">`)) : raw(s); };
}
