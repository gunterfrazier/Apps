# Navy & Wheat rollout: office pilot, devices and release checks

The working record for the Navy & Wheat build plan (November 2026). Phases P0 to P3 each shipped as their own pull request.

## Supported platforms

| Where | Status | Notes |
| --- | --- | --- |
| Any phone, tablet or computer | Supported | The browser at ourfaithfulchurch.com/app |
| iPhone and iPad | Supported | Safari, Share, Add to Home Screen; notifications once allowed |
| Android phones | Supported in Chrome | Install app from Chrome's menu; Google Play version coming |
| Church computers | Supported | Chrome or Edge on Windows, Mac or Chromebook; tested at 1280 and 1440 px wide, resized windows and a second screen |
| Google TV and Android TV | Our Faithful Screens (Google Play, coming) | Until then any TV browser or a small computer on the TV, paired with a code |

## Display profiles

Each paired screen does one job, full screen, with no staff controls on it:

| Profile | What it shows | Staff controls |
| --- | --- | --- |
| Lobby and hallway signs | A signage playlist on its schedule, landscape or portrait, with the clock | Screens and devices, Signage |
| Audience slides | What the booth presents at its location; the playlist or the church's logo in between | The booth (Preview and Program) |
| Stage display | The words now and next, the clock, time left, notes and messages from the booth | The booth |
| Room displays | A class or booking's presentation, then back to the room's playlist | The teacher's phone or laptop |
| Livestream overlay | Lyrics, Scripture and captions in a lower third, see-through | The booth |

Large type and wide margins come from the screens' own layout (sizes follow the screen, so 1080p and 4K look the same from the back of the room). Branded slides use navy with cream text and wheat accents for a church on the default color; a church with its own color uses it. A paired screen keeps its job through a restart, a power cut and lost storage, keeps playing its saved playlist without the internet, and shows a small offline badge, never staff information.

TV checks before rollout, on a representative physical TV or streaming device:

- [ ] An assigned screen at 1080p, and at 4K where the TV supports it
- [ ] The lobby loop runs its playlist; audience and stage targets follow the booth
- [ ] Restart the TV: it comes back to the same screen without a code
- [ ] Unplug the network: it keeps playing, shows the offline badge, doesn't switch targets, and shows no staff information
- [ ] If the TV shows setup menus, the remote's arrows move focus and Back works

## Office pilot (in a test church)

Run each walkthrough in a training church (Admin, Training church) or the demo, with test data only:

- [ ] Kids check-in at the kiosk, name tags, and check-out with the pickup code
- [ ] A service plan through the booth: Preview, then Program, rehearsed without sending content live
- [ ] Household import from a CSV, with the preview of problems and possible duplicates
- [ ] Duplicates: merge a record without an account into another
- [ ] Follow-up: hand off a new person, set a reminder, mark them reached
- [ ] Offering: count, second-person verify, deposit, then match the bank statement
- [ ] Exports: a report CSV, the accounting journal (CSV or IIF), and year-end giving statements
- [x] Access at direct URLs: a member who types `#admin`, `#treasurer`, `#offering`, `#reports`, `#dashboard`, `#security` or `#devices` sees "your role doesn't include this" or is sent home

## Finance steps that need another system

The app records, counts, matches and exports. These happen elsewhere:

| Step | Where it happens |
| --- | --- |
| Taking the payment and paying it out to the church's bank | The church's own Stripe, PayPal or Square account |
| Refund disputes and chargebacks | The payment processor's dashboard |
| Depositing cash and checks | The bank (the app prints the count and records the deposit) |
| The general ledger, budgets versus actuals in the books, and the year-end close | QuickBooks Online, QuickBooks Desktop or Xero, from the app's journal export |
| Payroll, staff tax forms and filings | The church's payroll provider or accountant |
| Bank statements | Downloaded from the bank as CSV for Bank and books matching; the file stays in the browser |

## Release checks (P3)

- [x] Before and after at 360, 390, 768 and 1440 px: Light, Dark and Sepia, larger text, keyboard focus, text and control contrast, status labels
- [x] Sepia on Home, Word and a lesson page; the choice persists after a reload
- [x] All three themes in the desktop app; display profiles on TV
- [x] Icons: favicon (16 and 32), Apple touch icon, 192 and 512, maskable in a circle, notification badge; the installed app's icon and launch route
- [x] The service worker cache version is bumped so installed apps pick up the new icons and styles
- [ ] Smoke-test the homepage, both demos, sign-in, a church's own address, and installing on iOS and Android
- [ ] The previous deployable version is kept: every phase is its own merge, so reverting that merge on GitHub (the Revert button on its pull request) redeploys the version before it

## Results (November 30, 2026, in Chrome with the demo church)

Checked by script before each merge; the physical-device items above stay open until someone runs them on real hardware.

- Contrast: an automated check (axe-core, color-contrast) of Home, Word, Events, Connect, Give and Me found no failures in Light, Dark or Sepia at 390 px. Text over photos was checked by eye.
- Layout: Home before and after at 360, 390, 768 and 1440 px in all three themes, and at 390 px with text at 125%. The next service, campus, Directions and Watch are on the first screen at every size.
- Member workflows: the latest message plays from Word; an event opened from a filtered list returns to that list with its filter and scroll position (and the filter survives a reload); an event opened from Home returns to Home; a test gift completes on Give and the thank-you screen returns to Give.
- Desktop: the sidebar, "Church view", a report CSV download, the check-in workspace and the booth demo at 1280 and 1440 px; keyboard focus is visible.
- TV: the lobby playlist full screen at 1920 x 1080 and at 4K (3840 x 2160), with no staff controls, and it keeps playing with the network off.
- Release: homepage, Member and Staff demos, Kids Ministry and Sunday Worship demos, sign-in, a church's own address (`/riverside-marietta`), the manifest's icons and the service worker version.

Still to do on real devices: install on an iPhone (Add to Home Screen) and an Android phone (Install app) and check the new icon and that it opens to Home; the TV checks above on a physical TV.

# Design review build plan (December 2026)

The record for the design review's four phases (website and Member Home; kids and worship pilots; desktop office and
reporting; real-device rollout). Each phase shipped as its own pull request, so reverting one on GitHub redeploys the
version before it: phase 1 is #233, phase 2 is #234, phase 3 is #235, and phase 4 is the pull request that adds this record.

## Release evidence

`node tools/release-evidence.mjs --label <name>` captures the same 22 cases from a build, each recorded in
`.shots/evidence/<name>/cases.json` with its role, route, viewport, theme and test data (the demo church and the
fictitious Bell household, in America/New_York). `--dist <folder>` captures an older build, and
`node tools/release-evidence.mjs --compare before after` writes a side-by-side page. The cases: Member Home at 360 and
390 px in Light, Dark and Wheat Parchment; Word, Events, Connect and Give at 390 px; the website at 390 and 1440 px; the
dashboard at 1280 and 1440 px; the People report; the booth live and in rehearsal; the screen wall; the kiosk before
and after check-in; Security Command normally and in a test drill.

`node test/install.mjs` checks what can be checked before a real install: the manifest (standalone, colors, a start_url
inside its scope, every icon at the size it says, a 512 maskable), the icons against the approved dove artwork in
`design/` (and the dove inside the maskable safe circle), the Apple touch icon and favicon links, that start_url opens
Home and the website sends an installed app to the app, the service worker (registers, controls the page, opens the
app offline), that each theme survives a reload and a new window, and that nothing asks for notification permission on
its own. The service worker cache is now `our-faithful-v45`, so installed apps pick up the new styles.

## Results (December 1, 2026, in Chrome with the demo church)

- Website: every demo chooser link (Member, Staff, Kids Ministry, Sunday Worship) opens its demo at 390 and 1440 px
  without asking the role question; no horizontal scroll from 320 to 1440 px.
- Member Home at 360 and 390 px in all three themes: one church mark, a compact routine notice, the next service with
  Directions and Watch on the first screen. Word, Events, Connect and Give return to Home. Time to a usable Directions
  button on first launch is unchanged (about 0.65 to 0.7 seconds, with and without reduced motion).
- Booth: in rehearsal, Take, Back and Black send no slide changes to a listening screen; heartbeats carry the live slide;
  ending the rehearsal returns the booth to what the screens show. Screen wall states: Online, Reconnecting, Offline
  since.
- Kiosk: a practice check-in, Need help?, the Labels step, the pickup handoff, and recovering from tags that didn't print
  by writing them by hand.
- Security Command: Normal, then a test drill with campus, DRILL, freshness, assigned tasks and acknowledgments by team
  or room (no names on the bar).
- Office: Needs attention with owner, state and action at 900, 1280 and 1440 px; the range carries from the dashboard
  into a report, its CSV (`people-all-campuses-last-8-weeks-…csv`) and back; a member is sent away from the dashboard
  and reports; a Media coordinator doesn't see giving or follow-up work.
- Contrast: axe-core color-contrast finds no problems on the website hero, Member Home, Security Command (all three
  themes and DRILL), the dashboard, the booth (live and rehearsal), the screen wall and the kiosk. Offline screens on
  the screen wall are now dimmed rather than faded, so their words stay readable.
- Tests: `test/install.mjs`, `test/demo.mjs`, `test/reconnect.mjs`, `test/offline.mjs` pass. `test/smoke.mjs` passes
  except "individual slide backgrounds and welcome logo", which fails the same way on `main` before this work. Two
  steps ("security desk and floating toolbar", "logos are saved as PNG") sometimes time out late in a full run on a
  busy machine and pass when run alone (`ONLY="security desk"`).

## Still to do on real hardware

These can't be proven in a browser. Run them with the test church, and record the device, role, route and theme with
each before and after capture.

- [ ] iPhone (Safari, Add to Home Screen): the dove icon on the home screen, it opens to Home, the chosen theme is kept
      after closing and reopening, and notifications arrive once turned on under Me, Settings
- [ ] Android phone (Chrome, Install app): the same, and the maskable dove isn't clipped by the launcher's shape
- [ ] Kiosk with a real Dymo or Brother printer: print name tags; switch the printer off and use Tags didn't print? to
      print again, then to another printer
- [ ] Booth on the church computer with a physical TV: rehearse a service and confirm the TV doesn't change; take a
      slide live; at 1080p and 4K where supported
- [ ] Restart the TV and unplug its network: it comes back to the same screen, shows Reconnecting then Online on the
      screen wall, and never shows staff or family information
- [ ] Security Command test drill with two phones in different roles: each sees its assigned tasks, and
      acknowledgments move from Pending to Acknowledged as people are marked safe
