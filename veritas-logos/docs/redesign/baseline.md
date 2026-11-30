# Redesign baseline (Phase 0)

Recorded November 30, 2026 from `main` at `6a176ec`, before any redesign change. This is what the redesign checks
itself against: the routes and links that must keep working, the reader's controls, the saved data that must survive,
and the timings P3 compares with.

## Checks on this commit

`npm run typecheck`, `npm test` (109 tests, plus the 3 route tests added with this record) and `npm run build` pass.
Build: 783 files, app.js 1,139 KB, embed.js 221 KB.

## Route map

Every hash route the app answers, and the destination it belongs to after the redesign. Old links keep working: the
redesign changes which destination is shown as active, never what a link opens.

| Destination | Routes |
|---|---|
| Read | `#read`, `#read-<book>-<ch>[-<v>[-<end>]][-<translation>]`, `#picture-…`, empty hash |
| Search | `#explore`, `#search-<query>`, `#books`, `#book-<slug>`, `#topics`, `#topic-<slug>`, `#letters` |
| Study | `#study`, `#compare-…`, `#synopsis-<n>`, `#textual`, `#dc-…`, `#originals`, `#af-…`, `#josephus-…`, `#symbols-…`, `#places-…`, `#place-<id>`, `#lexicon`, `#word-<strongs>`, `#morph-…`, `#people[-data]`, `#person-<id>`, `#tree-<id>`, `#paths`, `#timeline-…`, `#dating`, `#history`, `#church`, `#event-<id>`, `#creeds`, `#creed-<id>`, `#writers[-q-…]`, `#writer-<id>`, `#excerpt-<locator>`, `#on-<passage>`, `#glossary`, `#term-<id>`, `#dictionary-<id>`, `#ask[-<passage>]`, `#ai`, `#family`, `#new[-<topic>]` |
| My Library | `#library[-notes\|-marks\|-settings\|-about]`, `#guides`, `#guide-<id>`, `#shared-<code>`, `#s-<code>`, `#notebook`, `#note-<id>`, `#sources`, `#memorize`, `#reading`, `#account` |
| Outside the shell | `#teach-…` (second screen), `#kids-…` (Family Library for children) |

Before the redesign: the phone bar was Read, Study, Search, Library; `#books`, `#topics`, `#topic-…` lit up Study; `#new`
lit up Library; Settings & downloads was a Library sidebar entry; the header button read "Go anywhere".

## Reader

- **Toolbar:** book and chapter picker (type a reference to jump), translation picker with search, Listen, **Aa**.
- **Aa (reading options):** compare translation, highlight differences, appearance (system, light, dark, sepia), text
  size 15–28 px (default 19), hide verse numbers, hide section headings, hide study prompt, tap words for the lexicon,
  listen.
- **Desktop bar (from 1,100 px):** second and third translation columns, Hebrew or Greek column, second screen, blank
  screen, keyboard shortcuts (J K, [ ], Enter, N, O, Esc, Ctrl K or /, ?), right-click verse menu.
- **Verse actions (phone tray):** Study verse or passage, Words, who and where, highlight (4 colors), Note, Share, Copy,
  Picture, Add to guide, Save, Memorize, Compare. Tap another verse to make a range, or choose where it ends.
- **Study panel:** docked and resizable on desktop, a sheet on phones; tabs Context (Tyndale notes, insights, quoted
  and referenced, confessions, writers, topics), Words (interlinear and list), Sources (history of interpretation).

## Saved data that must survive

Stored under `veritas.logos.v2` in browser storage, and in the account or Claude storage when connected: `prefs`,
`guides`, `highlights` (`book:chapter:verse` → color), `bookmarks` (`book:chapter:verse[-end]`), `notes`
(same keys), `figures`, `lastRead`, `activeGuideId`, `notebook`, `notebookCollections`, `sources`, `savedSearches`,
`recent`, `memory`, `chaptersRead`. The redesign adds no fields and migrates none.

## Timings (throttled mobile profile)

Chrome at 390 × 844, mobile and touch, 150 ms latency, 1.6 Mbps down, 4× CPU slowdown, served without compression from
a local static server. Median of 3 runs.

| Measure | Before |
|---|---|
| Initial load to John 3:16 on screen (`#read-john-3`) | 12.53 s |
| Passage open, John 3 → Genesis 3:15 on screen | 0.46 s |

The initial load is dominated by app.js (over 1 MB) over a slow link without compression. Cloudflare compresses in
production, so real numbers are lower; the comparison in P3 uses this same setup.

## Before screenshots

`before/` holds the Reader and the John 3:14 study panel at 360, 390, 768 and 1,440 px, light and dark
(`reader-<width>-<theme>.webp`, `study-<width>-<theme>.webp`). Fonts from Google Fonts were not reachable where these
were taken, so the type is the fallback serif and sans.

## Journeys to repeat after each phase

1. John 3:14–15 → Related → preview Numbers 21:8–9 → add to a guide → close the panel, verse and place kept.
2. Jump to Genesis 3 from the picker and from Search.
3. Reopen a guide saved before the redesign, and export it.
4. Signed out: appearance settings still reachable; signed in: account and sync unchanged.
