// ---------- Working through an internet outage ----------
// The app keeps everything on the device it's running on and sends only what changed (70-backend.js), so a lost
// connection doesn't stop check-in, pickup, the presenter or a lesson: they keep working from what's saved here, and
// the changes wait. This file makes that visible and safe:
//  - A bar says the device is offline, that changes are saved here and will sync, and what has to wait.
//  - Sending stops while offline instead of failing (so nobody is told their role didn't allow a change), and starts
//    again by itself when the connection comes back.
//  - Things that only work online (giving, email, texts, push notifications) say so instead of erroring.
//  - When the device reconnects and loads the latest from the server, changes made here while offline are kept by
//    these rules (offlineChoice), one record at a time:
//      * a record only this device changed: this device's version is kept and sent.
//      * a record nobody changed here: the server's version.
//      * a record changed in both places: the server's version, except for what happens on a Sunday morning in the
//        building (check-ins and pickups, who was here, attendance), where this device saw it happen and wins.
//      * a record deleted on the server that was changed here: it stays deleted, except for those Sunday kinds.

/** Sunday-morning records where the device that was in the room wins a conflict. */
const LOCAL_WINS = new Set(["checkins", "presence", "attendance", "serving", "eventCheckins"]);
/** Which version of one record to keep after reconnecting. Inputs are the JSON of each version, or null/undefined.
 *  base: as last synced from this device; local: as it is here now; server: as it is on the server now. */
function offlineChoice(kind, local, server, base) {
  if (local === base) return "server";                     // not changed here
  if (server == null && base == null) return "local";       // made here, never synced
  if (server === base) return "local";                      // changed here only
  return LOCAL_WINS.has(kind) ? "local" : "server";         // changed in both places, or deleted on the server
}

const Offline = {
  on: false,
  since: 0,
  /** Marks the device offline or back online. Coming back sends what waited, then loads the latest. */
  set(on) {
    if (on === this.on) return;
    this.on = on; this.since = on ? Date.now() : 0;
    document.body.classList.toggle("is-offline", on);
    if (!on && typeof Backend !== "undefined" && Backend.ready) {
      Backend.flush().then(() => Backend.pull?.()).then(() => { render(); toast("Back online. Changes made here are synced."); }).catch(() => {});
    }
    try { render(); } catch { /* not started yet */ }
  },
  /** True while this device can't reach the server. */
  now() { return this.on || (typeof navigator !== "undefined" && navigator.onLine === false); },
};
addEventListener("offline", () => Offline.set(true));
addEventListener("online", () => Offline.set(false));
// While offline, try again every 30 seconds: "online" doesn't fire when the Wi-Fi stays up but the internet is down.
setInterval(() => { if (Offline.on && navigator.onLine !== false && typeof Backend !== "undefined" && Backend.ready) Backend.flush().catch(() => {}); }, 30e3);
/** An error from a request that never reached the server, rather than one the server turned down. */
const isNetworkError = (e) => !!e && /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet|err_network/i.test(String(e.message || e));

/** What can't happen until the device is back online: [key, words]. */
const ONLINE_ONLY = { give: "Giving", email: "Email", text: "Texts", push: "Notifications" };
/** Stops something that needs the internet, with a note instead of an error. Returns true if it stopped it. */
function needsOnline(what) {
  if (!(typeof Backend !== "undefined" && Backend.on) || !Offline.now()) return false;
  toast(`${ONLINE_ONLY[what] || "That"} needs the internet. Try again once you're back online; everything else keeps working.`);
  return true;
}

/** The bar shown while offline. */
function offlineBar() {
  if (!(typeof Backend !== "undefined" && Backend.on) || !Offline.now() || (typeof thisDevice === "function" && thisDevice() && /kiosk|display|stage|signage/.test(location.hash))) return "";
  return html`<div class="offline-bar" role="status">${icon("info")}<span><b>You're offline.</b> Check-in, pickup, presenting and lessons keep working, and changes are saved on this device until the internet is back. Giving, email, texts and notifications wait until then.</span></div>`;
}

// Things that only work online stop with a note.
{
  const guardForm = (name, what) => { const f = Forms[name]; if (f) Forms[name] = (...a) => (needsOnline(what) ? undefined : f(...a)); };
  queueMicrotask(() => {
    [["give", "give"], ["give-confirm", "give"], ["pk-give", "give"], ["email-send", "email"], ["text-send", "text"], ["push-targeted-send", "push"]].forEach(([n, w]) => guardForm(n, w));
  });
}
