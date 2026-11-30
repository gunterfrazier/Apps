# Redesign validation and rollout (P3)

The redesign shipped to `main` in seven pull requests on November 30, 2026, each after typecheck, tests, the build and
the Cloudflare Pages preview check passed:

| PR | Phase | Merge commit |
|---|---|---|
| #196 | P0 Phase 0: baseline record, route tests | f9b0c55 |
| #197 | P0 Phase 1: tokens and the four-destination shell | beac499 |
| #198 | P0 Phase 2: the Reader as the default experience | 519260e |
| #199 | P0 Phase 3: Related passages and Add to guide | 3666200 |
| #200 | P1: Search, Parallel, Word Study, My Library | 4b0a911 |
| #201 | P2: Study hub, Compare passages, guide workflow | 1b56717 |
| this PR | P3: validation, load on demand, rollout | |

## Going back

The last version before the redesign is `main` at `6a176ec` (the merge of #195). To go back on the website,
roll the Cloudflare Pages project back to that commit's deployment (Deployments → the deployment for `6a176ec` →
Rollback), or revert the merge commits above in reverse order. No saved data changed shape: the redesign adds no
fields and migrates nothing, so readers' guides, notes, highlights and bookmarks open in either version.

## What was checked

Chrome 2026 on Linux, the built app served locally. Phone checks use Chrome's Android device emulation (Pixel 7) and
plain 360, 390 and 768 px windows; desktop checks 1,440 px.

| Check | Result |
|---|---|
| P0 gate: John 3:14–15 → Related (2 taps) → Numbers 21:9 preview → add to guide → close, place kept | Pass at 360, 390, 1,440 px |
| P1 gate: Acts 28:3–6 from Search, Parallel BSB/KJV on and off, ἔχιδνα and its occurrences, older guide and note | Pass at 390, 1,440 px |
| P2 gate: four passages compared, saved with connections and observations, edited, exported, reopened | Pass at 360, 1,440 px |
| Data saved by the pre-redesign app (bookmark, note, guide; shared link with translation) | Opens and exports (Markdown, Word) |
| Automated accessibility (axe-core, WCAG 2 A/AA), light and dark: Reader, Related sheet, Search, Study, Compare, My Library, New guide, Word Study | No violations after fixes in this PR |
| Text contrast 4.5:1 / control borders 3:1, light, dark, sepia | Pass (values in PR #197 and #201) |
| Reflow at 320 px, 14 screens | No sideways scrolling (Settings fixed in this PR; it scrolled 50 px before the redesign) |
| Large text: 28 px Scripture with YLT in Parallel, Esther 8:9 | No sideways scrolling |
| Keyboard only: verse → Enter → tabs by arrow keys → Esc returns focus to the verse; Ctrl K to a passage; visible focus ring on every stop | Pass (Esc focus fixed in this PR) |
| Reduced motion | The verse arrival animation is off |
| Offline: reload, read John 3 and Genesis 3, open the Family library (now loaded on demand) | Pass after the offline worker's first install |

## Load times (same setup as the baseline)

Chrome at 390 × 844, 150 ms latency, 1.6 Mbps, 4× CPU slowdown, uncompressed local server, median of 3.

| Measure | Before (6a176ec) | After |
|---|---|---|
| Initial load to John 3:16 on screen | 12.6 s | 9.6 s |
| Passage open, John 3 → Genesis 3:15 | 0.46 s | 0.41 s |

The gain comes from loading the Family library and the timelines when first opened (about 250 KB of the 1,170 KB
app script); the rest of the app loads as a few chunks that the page preloads together. Cloudflare compresses in
production, so real times are shorter than these.

## Not yet checked

- **iOS Safari and real Android phones.** No WebKit engine could be installed where this was tested, and Android was
  emulated. Check the gate journeys on an iPhone (Safari) and an Android phone before telling the review group.
- **A screen reader in use.** The accessibility tree passes axe, but nobody has listened to it: try VoiceOver on the
  Reader, the verse tray and the Related tab.
- **Webfonts.** The checks ran without Google Fonts (blocked where they ran), so Source Sans 3 and Source Serif 4 were
  local fallbacks. Look once with the real fonts, especially Hebrew and Greek with diacritics.
- **Signed-in sync** with a real account, and the Claude-hosted version (publish `dist-artifact/` with `dist/app/`,
  including the new `chunks/` folder).

## Review group

Ask a few readers to do these on their own phones, and note for each whether they finished, any tap that went
somewhere they didn't mean, and any time they lost their place in the Reader:

1. Open John 3, pick verses 14–15, find Numbers 21 in Related, and add it to a guide. Come back to John 3.
2. Search for Acts 28:3–6, read it next to the KJV, then turn the KJV off.
3. Look up the Greek word for "viper" and see every verse it's in.
4. Compare Genesis 3, Luke 10:19 and Revelation 20:10, write one observation, and save it all to a guide.
5. Open that guide from My Library and export it.

The app records none of this itself: it has no analytics, and its privacy page says so. Collect it by asking.

## Updated build-out plan, 30 November 2026

Navigation follows the decision made the same day: the phone bar is **Read · Tools · Library** (Search and Study merged
into Tools, with search inside the Reader), and the desktop sidebar has **Read, Search, Tools and My Library**.

| Plan item | Where it landed | Evidence |
|---|---|---|
| P0.1 Navigation | #214: four sidebar destinations, pinned tools, three recents; deep links light their destination; New guide in My Library | 13 deep links checked |
| P0.2 Phone Reader | #215: the study sheet's title is the reference, Expand beside Close, focus back to the verse, related Add to guide names its passage. Shift-click no longer selects text (#220) | 360, 390, 768, 1280 px, light and dark: no toolbar overflow, Related in 2 taps, scroll unchanged across the sheet |
| P0.3 Guide saving | #216: no duplicate additions, failure names the destination, Try again rewrites only | `test/e2e/p0_guide_destinations.py` |
| P1 Search | Exact-reference result and invalid-reference message were already there | p1 journey |
| P1 Parallel | #217: loading placeholders, failure with Try again; first translation stays readable | KJV refused, then slowed |
| P1 Compare | #217: Save all / Save selected to guide, "N of M selected"; order kept after reload | p2 journey asserts order |
| P1 My Library | #218: Study guides and Saved passages shortcuts, Saved passages wording, helpful empty states | phone sweep |
| P2 Common patterns | #219: one error message with Try again on 44 screens, retry when back online | creeds index refused, then retried |

Screens after the work are in `after-2026-11-30/`: Reader, Related, Search beside the Reader, Tools and My Library at
390 and 1280 px, light and dark.

Still to check by hand: the same list as above (iOS Safari, a screen reader in use, real webfonts with Hebrew and Greek,
signed-in sync).
