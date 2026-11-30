// ---------- Encrypted copies kept in the building: backups and the Sunday Pack ----------
// Admin, Backups (#admin-backups). Everything here is encrypted with AES-256-GCM in the browser before it's written,
// with a key only the church holds:
//  - Setting up makes a recovery key (52 letters and digits, printed once). Lose it and nobody, including us, can open
//    the backups. This computer also remembers the key (as a key the browser won't hand out) so it can write backups
//    on a schedule without asking.
//  - Backups: the church's records as this person can see them, written to a folder the church picks (a USB drive, a
//    network drive) on a schedule while the app is open on that computer, keeping the newest few, or downloaded now.
//  - The Sunday Pack: only what a service needs if the internet goes down (this week's service plans, songs, lessons
//    and sermons, and the families and pickup lists for kids check-in), never giving records, prayer requests, notes
//    or the directory's contact details. It expires a week after it's made, and opening one is noted in the activity
//    log (when online), so a lost laptop holds as little as possible for as short a time as possible.
//  - Open a backup or a pack: with the recovery key, see what's inside and download its people as a CSV file.

const VAULT_DB = "ofc-vault", VAULT_FORMAT = "ofc-vault";
const vaultSupported = () => !!(window.crypto?.subtle && window.indexedDB);
const folderSupported = () => typeof window.showDirectoryPicker === "function";

// ----- Small helpers: base64, base32 recovery keys, IndexedDB -----
const b64 = (bytes) => { let s = ""; const u = new Uint8Array(bytes); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";   // Crockford: no I, L, O or U to misread
function keyToWords(bytes) {
  let bits = "", out = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return out.match(/.{1,4}/g).join("-");
}
function wordsToKey(words) {
  const s = String(words || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  let bits = "";
  for (const ch of s) { const v = B32.indexOf(ch); if (v < 0) return null; bits += v.toString(2).padStart(5, "0"); }
  const bytes = []; for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return bytes.length >= 32 ? new Uint8Array(bytes.slice(0, 32)) : null;
}
function vaultDb() {
  return new Promise((ok, no) => { const r = indexedDB.open(VAULT_DB, 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
}
// Each read or write opens the store and closes it again, so open tabs don't each hold a connection.
async function vaultGet(k) { const db = await vaultDb(); return new Promise((ok, no) => { const r = db.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => { ok(r.result); db.close(); }; r.onerror = () => { no(r.error); db.close(); }; }); }
async function vaultPut(k, v) { const db = await vaultDb(); return new Promise((ok, no) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = () => { ok(); db.close(); }; t.onerror = () => { no(t.error); db.close(); }; }); }

// ----- Encrypting and opening -----
const importKey = (raw, extractable = false) => crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, extractable, ["encrypt", "decrypt"]);
async function keyId(raw) { const h = new Uint8Array(await crypto.subtle.digest("SHA-256", raw)); return b64(h.slice(0, 6)); }
/** Encrypts a value into the file's text. head is kept readable (what it is, which church, when it expires). */
async function sealVault(key, id, head, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), meta = { format: VAULT_FORMAT, v: 1, keyId: id, ...head };
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(JSON.stringify(meta)) }, key, new TextEncoder().encode(JSON.stringify(value)));
  return JSON.stringify({ ...meta, iv: b64(iv), ct: b64(ct) });
}
/** Opens a file's text with a recovery key. Throws a message people can act on. */
async function openVault(text, words) {
  let file; try { file = JSON.parse(text); } catch { throw new Error("That isn't a backup or Sunday Pack file."); }
  if (file.format !== VAULT_FORMAT) throw new Error("That isn't a backup or Sunday Pack file.");
  const raw = wordsToKey(words); if (!raw) throw new Error("That recovery key is too short. It has 52 letters and digits.");
  if (file.keyId && file.keyId !== await keyId(raw)) throw new Error("That recovery key is for a different set of backups.");
  const { iv, ct, ...meta } = file;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: new TextEncoder().encode(JSON.stringify(meta)) }, await importKey(raw), unb64(ct));
    return { meta, data: JSON.parse(new TextDecoder().decode(plain)) };
  } catch { throw new Error("The file couldn't be opened with that key. It may have been changed or damaged."); }
}

// ----- What goes in -----
const vaultKinds = () => (typeof RECORD_KINDS !== "undefined" ? RECORD_KINDS : []);
/** A backup: everything of this church this person can see here. */
function backupData() {
  const st = S.state, cid = st.current, c = S.church();
  const records = Object.fromEntries(vaultKinds().map((k) => [k, (st[k] || []).filter((r) => r.churchId === cid)]).filter(([, v]) => v.length));
  const people = [...S.members().map((m) => S.user(m.userId)), ...Object.values(st.users).filter((u) => u.guestOf?.includes(cid))].filter(Boolean);
  return { church: c, memberships: st.memberships.filter((m) => m.churchId === cid), people, records };
}
/** The Sunday Pack: what a service and kids check-in need this week, and nothing else. */
function sundayPackData() {
  const st = S.state, cid = st.current, c = S.church(), from = today(), to = isoDay(new Date(Date.now() + 7 * DAY));
  const services = (st.services || []).filter((p) => p.churchId === cid && p.date >= from && p.date <= to);
  const songIds = new Set(services.flatMap((p) => (p.segments || []).map((s) => s.songId).filter(Boolean)));
  const docs = (st.docs || []).filter((d) => d.churchId === cid && d.date && d.date >= from && d.date <= to);
  const families = [...S.members().map((m) => S.user(m.userId)), ...Object.values(st.users).filter((u) => u.guestOf?.includes(cid))]
    .filter((u) => (familyOf(u.id) || []).some((p) => p.kind === "child"))
    .map((u) => ({ id: u.id, name: u.name, phoneLast4: digits(u.phone || "").slice(-4), kids: familyOf(u.id).filter((p) => p.kind === "child").map(({ id, name, birth, allergies }) => ({ id, name, birth, allergies })),
      pickups: pickupsOf(u.id).map(({ name, relation, phone }) => ({ name, relation, phone })) }));
  const { roles, integrations, giving, texting, qzCert, ...church } = c;
  return { church: { id: c.id, name: church.name, timeZone: church.timeZone, kidsRooms: church.kidsRooms, locations: church.locations, color: church.color, logo: church.logo },
    services, songs: (st.songs || []).filter((s) => s.churchId === cid && songIds.has(s.id)), docs, families };
}
const PACK_DAYS = 7;

// ----- The key on this computer -----
const vaultKeyName = (cid = S.state.current) => `key:${cid}`;
async function vaultKeyHere() { try { return await vaultGet(vaultKeyName()); } catch { return null; } }
let vaultNewWords = "";
Actions["vault-setup"] = async () => {
  if (!vaultSupported()) { toast("This browser can't make encrypted backups. Use Chrome, Edge, Safari or Firefox."); return; }
  const raw = crypto.getRandomValues(new Uint8Array(32)), id = await keyId(raw);
  vaultNewWords = keyToWords(raw);
  await vaultPut(vaultKeyName(), { key: await importKey(raw), id, at: new Date().toISOString() });
  S.updateChurch({ vault: { ...(S.church().vault || {}), keyId: id, by: S.me().id, at: new Date().toISOString() } });
  AdminScreens.backups.here = true;
  logActivity("Set up encrypted backups and made a recovery key", "sensitive-finance");
  render();
  openSheet("Your recovery key", html`<p style="margin-top:0">Print this or write it down, and keep it somewhere safe away from this computer, like the church safe. <b>Without it, nobody can open your backups, including us.</b> It won't be shown again.</p>
    <p class="vault-words" id="vault-words">${vaultNewWords}</p>
    <div class="btns"><button class="btn" data-act="vault-words-print">${icon("print")}Print it</button><button class="btn ghost" data-act="vault-words-copy">${icon("copy")}Copy</button></div>
    <label class="check"><input type="checkbox" id="vault-kept"><span>I've kept the recovery key somewhere safe</span></label>
    <div class="btns"><button class="btn block" data-act="vault-words-done">Done</button></div>`);
};
Actions["vault-words-print"] = () => printJob("report", `<div class="pj-report"><h1>${esc(S.church().name)}: backup recovery key</h1><p style="font:700 20pt monospace;letter-spacing:.06em">${esc(vaultNewWords)}</p><p>Made ${esc(fmtShort(new Date()))}. Needed to open the church's encrypted backups and Sunday Packs. Keep it safe and private.</p></div>`, { title: "Recovery key" });
Actions["vault-words-copy"] = () => copyText(vaultNewWords, "Recovery key copied");
Actions["vault-words-done"] = () => { if (!$("#vault-kept")?.checked) { toast("Tick the box once the key is kept somewhere safe."); return; } vaultNewWords = ""; closeSheet(true); };

// ----- Writing a file: downloaded, or into the church's backup folder -----
const vaultFileName = (kind) => `${slugify(S.church().name)}-${kind}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.ofcvault`;
function downloadText(name, text) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "application/json" })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
async function vaultMake(kind) {
  const k = await vaultKeyHere(); if (!k) throw new Error("Set up encrypted backups on this computer first.");
  const c = S.church(), made = new Date().toISOString();
  const head = { kind, church: c.id, churchName: c.name, made, by: S.me().name, ...(kind === "sunday-pack" ? { id: uid(), expires: new Date(Date.now() + PACK_DAYS * DAY).toISOString() } : {}) };
  return [head, await sealVault(k.key, k.id, head, kind === "sunday-pack" ? sundayPackData() : backupData())];
}
Actions["vault-download"] = async (el) => {
  try {
    const kind = el.dataset.kind, [head, text] = await vaultMake(kind);
    downloadText(vaultFileName(kind), text);
    logActivity(kind === "sunday-pack" ? `Downloaded a Sunday Pack (expires ${fmtShort(new Date(head.expires))})` : "Downloaded an encrypted backup", "sensitive-kids");
    toast(kind === "sunday-pack" ? "Sunday Pack downloaded" : "Backup downloaded");
  } catch (e) { toast(e.message); }
};
Actions["vault-folder"] = async () => {
  if (!folderSupported()) { toast("Choosing a folder works in Chrome and Edge on a computer. Download backups instead."); return; }
  try {
    const dir = await window.showDirectoryPicker({ id: "ofc-backups", mode: "readwrite" });
    await vaultPut(`folder:${S.state.current}`, dir);
    S.updateChurch({ vault: { ...(S.church().vault || {}), folderSet: new Date().toISOString(), every: S.church().vault?.every || "day", keep: S.church().vault?.keep || 14 } });
    render(); vaultTick(true);
  } catch (e) { if (e?.name !== "AbortError") toast("That folder can't be used. Choose another."); }
};
Forms["vault-schedule"] = (d) => { S.updateChurch({ vault: { ...(S.church().vault || {}), every: d.every, keep: +d.keep || 14 } }); toast("Saved"); render(); };
/** Writes a backup into the chosen folder when one is due, then keeps only the newest few. */
async function vaultTick(now = false) {
  const c = S.church(), v = c?.vault;
  if (!v?.folderSet || !S.can("manage.church") || SANDBOX) return;
  const last = localStorage.getItem(`ofc-vault-last-${c.id}`) || "";
  const due = now || !last || Date.now() - new Date(last).getTime() >= (v.every === "week" ? 7 : 1) * DAY - 3600e3;
  if (!due) return;
  try {
    const dir = await vaultGet(`folder:${c.id}`); if (!dir) return;
    if ((await dir.queryPermission?.({ mode: "readwrite" })) !== "granted" && (await dir.requestPermission?.({ mode: "readwrite" })) !== "granted") return;
    const name = vaultFileName("backup"), [, text] = await vaultMake("backup");
    const fh = await dir.getFileHandle(name, { create: true }), w = await fh.createWritable(); await w.write(text); await w.close();
    localStorage.setItem(`ofc-vault-last-${c.id}`, new Date().toISOString());
    const prefix = `${slugify(c.name)}-backup-`, old = [];
    for await (const [n] of dir.entries()) if (n.startsWith(prefix) && n.endsWith(".ofcvault")) old.push(n);
    old.sort().reverse().slice(v.keep || 14).forEach((n) => dir.removeEntry(n).catch(() => {}));
    if (now) toast(`Backup saved to ${dir.name}`);
  } catch (e) { console.warn("backup to folder", e); if (now) toast(e.message || "The backup couldn't be written to that folder."); }
}
setInterval(() => vaultTick().catch(() => {}), 30 * 60e3);
setTimeout(() => vaultTick().catch(() => {}), 20e3);

// ----- Opening a file -----
let vaultOpened = null;
Forms["vault-open"] = async (d, f) => {
  const file = $("input[name=file]", f)?.files?.[0];
  if (!file) return formError(f, "Choose a backup or Sunday Pack file.");
  try {
    const { meta, data } = await openVault(await file.text(), d.words);
    if (meta.kind === "sunday-pack" && meta.expires && new Date(meta.expires) < new Date()) return formError(f, `This Sunday Pack expired on ${fmtShort(new Date(meta.expires))}. Make a new one.`);
    vaultOpened = { meta, data };
    if (meta.kind === "sunday-pack") logActivity(`Opened a Sunday Pack made ${fmtShort(new Date(meta.made))}`, "sensitive-kids");
    render();
  } catch (e) { formError(f, e.message); }
};
Actions["vault-close"] = () => { vaultOpened = null; render(); };
Actions["vault-people-csv"] = () => {
  if (!vaultOpened) return;
  const d = vaultOpened.data, rows = [["Household", "Name", "Kind", "Birthday", "Allergies", "Email", "Phone"]];
  (d.people || []).forEach((u) => { rows.push([u.household || u.name, u.name, "adult", "", "", u.email || "", u.phone || ""]); (u.family || u.household_people || []).forEach((p) => rows.push([u.household || u.name, p.name, p.kind, p.birth || "", p.allergies || "", "", ""])); });
  (d.families || []).forEach((u) => { rows.push([u.name, u.name, "adult", "", "", "", ""]); u.kids.forEach((k) => rows.push([u.name, k.name, "child", k.birth || "", k.allergies || "", "", ""])); });
  downloadText(`${slugify(vaultOpened.meta.churchName)}-people.csv`, rows.map((r) => r.map((x) => /[",\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : x).join(",")).join("\n"));
};

AdminScreens.backups = () => {
  if (!S.isMember() || !S.can("manage.church")) return guard("manage.church");
  const c = S.church(), v = c.vault || {};
  if (AdminScreens.backups.cid !== c.id) { AdminScreens.backups.cid = c.id; AdminScreens.backups.here = undefined; vaultKeyHere().then((k) => { AdminScreens.backups.here = !!k && k.id === v.keyId; render(); }).catch(() => {}); }
  const here = AdminScreens.backups.here;
  const counts = vaultOpened && (vaultOpened.meta.kind === "sunday-pack"
    ? [["Service plans", vaultOpened.data.services.length], ["Songs", vaultOpened.data.songs.length], ["Lessons and sermons", vaultOpened.data.docs.length], ["Families with kids", vaultOpened.data.families.length]]
    : [["People", vaultOpened.data.people.length], ...Object.entries(vaultOpened.data.records).map(([k, list]) => [k, list.length])]);
  return {
    title: "Backups", back: "admin",
    body: html`<p class="muted" style="margin-top:14px">Encrypted copies of ${c.name}'s records, kept in the building: on a drive you choose, and a Sunday Pack for when the internet goes down. They're locked with a recovery key only your church holds.</p>
      ${!vaultSupported() ? html`<div class="panel"><p style="margin:0">This browser can't make encrypted files. Use Chrome, Edge, Safari or Firefox.</p></div>`
        : !v.keyId ? html`<div class="panel"><p style="margin-top:0"><b>Set up encrypted backups</b></p><p>Makes a recovery key to print and keep safe. You'll need it to open any backup or Sunday Pack.</p><button class="btn" data-act="vault-setup">${icon("lock")}Set up</button></div>`
        : html`<div class="panel"><p style="margin-top:0"><b>Encrypted backups are set up</b>, by ${S.userName(v.by)} on ${fmtShort(new Date(v.at))}.</p>
            ${here === false ? html`<p class="warn-text">This computer doesn't have the key, so it can't make backups. Set up again here to make a new key; files made with the old key still open with the old recovery key.</p><button class="btn ghost sm" data-act="vault-setup">Set up on this computer</button>` : ""}
            ${here ? html`<div class="btns"><button class="btn sm" data-act="vault-download" data-kind="backup">${icon("download")}Download a backup now</button><button class="btn ghost sm" data-act="vault-download" data-kind="sunday-pack">${icon("download")}Download this week's Sunday Pack</button></div>
              <p class="faint">A Sunday Pack holds this week's service plans, songs, lessons and sermons, and the families and pickup lists for kids check-in. No giving, prayer requests, notes or contact details. It expires after ${PACK_DAYS} days.</p>` : ""}</div>
          ${here ? html`<section class="sec"><h2 class="sec-head">Backups on a drive</h2><div class="panel">
            ${folderSupported() ? html`<p style="margin-top:0">${v.folderSet ? `Saving to the folder chosen on ${fmtShort(new Date(v.folderSet))}, while the app is open on this computer.` : "Choose a folder on a USB drive or a network drive. The app writes a backup there on a schedule while it's open on this computer."}</p>
              <button class="btn ghost sm" data-act="vault-folder">${icon("download")}${v.folderSet ? "Choose another folder" : "Choose a folder"}</button>
              ${v.folderSet ? html`<form data-form="vault-schedule" novalidate style="margin-top:10px"><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
                <label class="field"><span>How often</span><select name="every">${[["day", "Every day"], ["week", "Every week"]].map(([k, l]) => html`<option value="${k}" ${attr(v.every === k, "selected")}>${l}</option>`)}</select></label>
                <label class="field"><span>Keep the newest</span><select name="keep">${[7, 14, 30, 60].map((n) => html`<option value="${n}" ${attr(+v.keep === n, "selected")}>${n}</option>`)}</select></label></div><button class="btn ghost sm">Save</button></form>` : ""}`
              : html`<p style="margin:0">Saving to a folder works in Chrome and Edge on a computer. Here, download backups and copy them to a drive.</p>`}</div></section>` : ""}`}
      <section class="sec"><h2 class="sec-head">Open a backup or Sunday Pack</h2>
        ${vaultOpened ? html`<div class="panel"><p style="margin-top:0"><b>${vaultOpened.meta.kind === "sunday-pack" ? "Sunday Pack" : "Backup"}</b> of ${vaultOpened.meta.churchName}, made ${fmtWhen(vaultOpened.meta.made)} by ${vaultOpened.meta.by}${vaultOpened.meta.expires ? `, expires ${fmtShort(new Date(vaultOpened.meta.expires))}` : ""}.</p>
            <div class="table-wrap"><table class="mini-table"><tbody>${counts.map(([k, n]) => html`<tr><td>${k}</td><td>${n}</td></tr>`)}</tbody></table></div>
            <div class="btns"><button class="btn ghost sm" data-act="vault-people-csv">${icon("download")}People (CSV)</button><button class="btn ghost sm" data-act="vault-close">Close</button></div></div>`
          : html`<form class="panel" data-form="vault-open" novalidate><label class="field" style="margin-top:0"><span>File</span><input type="file" name="file" accept=".ofcvault,application/json"></label>
            <label class="field"><span>Recovery key</span><input type="text" name="words" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-..."></label><button class="btn ghost sm">Open</button></form>`}</section>`,
  };
};
