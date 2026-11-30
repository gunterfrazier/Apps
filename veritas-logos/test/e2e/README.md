# Redesign journeys in a real browser

The release-gate journeys from the redesign build plan, for what the unit tests can't reach: the reading position kept
through the study panel, previews and Back; additions to guides; Search, Parallel, Word Study and My Library; Compare
passages to a guide and its export. Each opens the built app in Chrome, walks the journey, prints what it saw and stops
with an error if a step fails or the page throws.

```sh
npm run build
cd dist && python3 -m http.server 8080 &          # any static server
pip install playwright                              # once
CHROME=/path/to/chrome python3 test/e2e/p0_related_to_guide.py http://localhost:8080/app/ ./shot 390
python3 test/e2e/p0_guide_destinations.py http://localhost:8080/app/ 390   # new, existing, repeat, failed save + retry, reload
python3 test/e2e/p0_related_to_guide.py http://localhost:8080/app/ ./shot 1440
python3 test/e2e/p0_guide_destinations.py http://localhost:8080/app/ 390   # new, existing, repeat, failed save + retry, reload
python3 test/e2e/p1_search_parallel_words_library.py http://localhost:8080/app/ 390
python3 test/e2e/p2_compare_to_guide.py http://localhost:8080/app/ 360
python3 test/e2e/p4_tools_dock_deep_dive.py http://localhost:8080/app/ 390 [shots-dir]   # Tools tab, search dock, tool box, Deep dive
```

Leave `CHROME` unset to use Playwright's own Chromium (`playwright install chromium`). Widths under 1,100 px take
the phone layout; 1,100 and up the desktop one.
