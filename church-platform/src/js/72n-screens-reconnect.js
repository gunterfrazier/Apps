// ---------- Screens that come back on the right slide ----------
// A stage, lobby or audience screen that drops off mid-service (Wi-Fi blip, reload, a TV waking from sleep) should be
// back on what the booth is showing within a few seconds, with nobody touching it.
//  - The booth numbers every change (presBroadcast in 51-present.js), and repeats where it is every 4 seconds while
//    presenting (a beat), over the network only. Anyone who already has that state drops the beat before it reaches a
//    screen (Backend.firstTime), so nothing redraws; a screen that missed the change, because it reconnected or
//    reloaded, takes it and catches up.
//  - A screen only takes a change newer than what it's showing, so a message that arrives late never pulls it back.
//  - A screen remembers the last thing it showed (for this browser tab, up to 3 hours), so after a reload it shows that
//    straight away instead of the logo, then corrects itself on the next beat.
//  - While it hears nothing from a booth that was presenting, the screen keeps the last slide. Only the stage display
//    shows a small amber dot then, so the band knows; audience screens show nothing.
//  - The screen wall marks a booth it hasn't heard from in 15 seconds (72k-screen-wall.js).

const PRES_BEAT_MS = 4000, FOLLOW_STALE_MS = 15e3, FOLLOW_KEEP_KEY = "ofc-follow-last", FOLLOW_KEEP_MS = 3 * 3600e3;

/** Whether a message from the booth is newer than what this screen shows. A beat with the same number only says the
 *  booth is still there. Messages without a number (an older booth) are always taken. */
function followFresh(m) {
  const cur = follow.msg;
  if (!cur || !m.seq || !cur.seq || m.key !== cur.key) return true;
  if (m.seq < cur.seq) return false;
  if (m.seq === cur.seq) return false;
  return true;
}
function followKeep() {
  try { if (follow.msg && !follow.msg.ended) sessionStorage.setItem(FOLLOW_KEEP_KEY, JSON.stringify({ m: follow.msg, at: Date.now() })); else sessionStorage.removeItem(FOLLOW_KEEP_KEY); } catch { /* storage off */ }
  followStaleCheck();
}
function followRestore() {
  if (follow.msg) return;
  try {
    const kept = JSON.parse(sessionStorage.getItem(FOLLOW_KEEP_KEY) || "null");
    if (kept?.m && Date.now() - kept.at < FOLLOW_KEEP_MS && kept.m.church === S.state.current && followMatch(kept.m) && routeData(kept.m.key)) { follow.msg = kept.m; follow.at = kept.at; }
  } catch { /* storage off */ }
}
/** The stage display's amber dot: a booth was presenting and has gone quiet. */
function followStaleCheck() {
  const m = follow.msg, heard = m && Math.max(follow.at, Backend.lastLive?.[m.room || m.key] || 0);
  const stale = !!(m && !m.ended && m.seq && Date.now() - heard > FOLLOW_STALE_MS);
  document.body.classList.toggle("follow-stale", stale && /-follow$/.test(location.hash));
}
setInterval(followStaleCheck, 3000);

// The booth's beat, while it's presenting.
setInterval(() => {
  if (!pres.key || !location.hash.startsWith("#present-") || !Backend.on) return;
  try { presBroadcast(true); } catch (e) { console.warn("beat", e); }
}, PRES_BEAT_MS);
