# The Our Faithful dove and Navy & Wheat

The platform's mark is a single filled dove in flight, traced from the approved brand artwork (November 30, 2026): one silhouette for the primary and reversed logos, the app icon and the favicon. Our Faithful's own pages and icons use Navy & Wheat; each church keeps its own name, logo and color inside the member app.

## Files

| File | What it is |
| --- | --- |
| `dove-mark.svg` | The dove alone, navy, for light pages |
| `dove-mark-reversed.svg` | The dove alone, cream, for dark pages |
| `dove-mark-one-color.svg` | The dove in `currentColor`, for one-color print, stamps and embroidery |
| `dove-logo-light.svg` | Primary lockup: navy dove, a wheat rule and "Our Faithful Church" |
| `dove-logo-reversed.svg` | Reversed lockup: cream dove and text, warm wheat rule, for midnight backgrounds |
| `dove-icon.svg` | The install icon: a cream dove on navy, full bleed (the phone rounds the corners) |
| `dove-icon-maskable.svg` | The same, smaller, inside the round safe zone for Android's masks |
| `dove-favicon.svg` | The favicon: the same dove, navy, warm wheat in dark browser tabs |

`node tools/dove-icons.mjs` makes everything in `public/icons/` from these: `favicon.svg`, `favicon-16.png`, `favicon-32.png`, `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `badge-96.png` (a white dove for notifications) and `logo.svg`. The lockups name their font (Montserrat Bold, as in the brand artwork); outline the text before sending them to a printer.

## Colors

| Role | Light | Dark | Sepia (Wheat Parchment) |
| --- | --- | --- | --- |
| Page | #F5F7FB | #101B2D | #F1E5CE |
| Card | #FFFFFF | #1B2A42 | #FAF1DF |
| Primary text | #17233A | #F3EEE4 | #202A3C |
| Secondary text | #49566B | #B8C5D6 | #594A36 |
| Action fill | #203556 | #E0BE82 | #203556 |
| Action text | #FFFFFF | #101B2D | #FAF1DF |
| Decorative accent (wheat) | #C7A56B | #E0BE82 | #93703C |

Wheat is for decoration only: rules, markers and the current tab's underline. Light wheat on cloud white is 2.17:1, so it never carries text. Contrast: white on navy 12.32:1, midnight on warm wheat 9.75:1, Sepia text on its page 11.6:1, cream on navy 11.0:1, and the Sepia wheat 3.64:1 on its page and 4.05:1 on cards.

In the app these are the tokens in `src/design.css`. A church that keeps the default color gets `data-accent="platform"`: navy buttons in Light and Sepia, warm wheat with midnight text in Dark and Sanctuary. Sermon art, event headers and the player keep navy behind white text (`--art`). A church with its own color keeps it everywhere.

Inter is the face for every control in the app; Bricolage Grotesque is kept for the website's headlines.
