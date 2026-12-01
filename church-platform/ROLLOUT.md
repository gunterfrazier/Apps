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
