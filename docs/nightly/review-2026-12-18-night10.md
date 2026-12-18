# Review 2026-12-18 night 10 (independent reviewer, Opus high, commit c9e2644)

SCORES date=2026-12-18 overall=8.2 accuracy=8 bugs=8 data=9 usability=8 ui=8 a11y=8 offline=8 privacy=9 claude=8 perf=9 tests=8 code=8
SERIOUS: 0  MAJOR: 1  MINOR: 6. Coordinator recomputed the overall from the rubric weights: 8.23. The reviewer stopped once on the
usage limit and finished after a nudge at the reset.

Suite: 50 files, 3,075 checks, all pass.

## Real Claude accuracy: NOT RUN
Every request with FUELLOG_CLAUDE_KEY (the app's own reads in the browser and a minimal request from Node) got HTTP 403
permission_error "Access restricted by network policy. Contact IT Administrator." (e.g. req_011Ci9ApNUkKntirSZVj4U5S). Same from the
coordinator and builder containers since 2026-12-18. $0 spent. The reviewer judged prompts and math only and capped accuracy at about 8 on
evidence. The app's own message for this case was right ("The network you're on blocks Claude").

## Findings
1. MAJOR accuracy/bugs: Stats and History averages count water-only days as 0-calorie days. dayTotals sets t.logged = n>0 || water>0;
   aggregate() averages kcal and protein over `basis` from `logged`; kcalOK's denominator is A.basis.length; History's month avgK counts
   every logged day. recapOf uses food days (d.n > 0), so the same screen shows two answers. Repro: 3 days of 2,200 cal / 150 g plus a day
   with only 500 ml water → Stats week "1,650 calories a day", "3 of 4 days within 10%", "112.5 g protein"; recap "2,200 … 3 of 3".
   Fix: calorie, macro and on-target averages and denominators over days with food; water stats over every logged day; History avgK the
   same. Test with a water-only day.
2. MINOR data: restore keeps junk and mismatched times. An old-format entry whose items isn't an array ({items:'x'}, no id/time) restores
   as an empty "Entry" and is counted as restored. An entry whose t falls on another date keeps that t on its listed day (Dec 10 2025 on
   2026-12-10). Fix: no readable items → unreadable (bad++); keyOf(t) !== date → move t to the listed date, keep the time of day.
3. MINOR usability: the Supper Board paste sheet always opens with "Fuel Log couldn't read your clipboard, or nothing from Supper Board was
   on it" before anything is pasted. Lead with "Paste the text from Supper Board here"; show the failure only after a paste fails.
4. MINOR ui/a11y: at 200% text the Today action row wraps so "Drink" sits alone on a half-width row. Use a 3→1 column grid at large text
   or let Drink span. Settings' console.anthropic.com link is 18 px tall (allowed inline; could be padded).
5. MINOR accuracy: Supper Board add-on counts 4 cal per g protein (sbItem): 14 g → "+56 cal"; add-ons are usually meat (~5 cal/g with its
   fat), so about 20% low. Consider ~5 cal/g or an addOnKcal field in the handoff contract.
6. MINOR offline: sw.js FILES doesn't precache icons/icon-512-v1.png and icons/icon-maskable-512-v1.png (in the manifest). Add them and
   bump to fuellog-shell-v6.
7. MINOR code/docs: CLAUDE.md says ~4,900 lines; index.html is 5,642. White Claw label is 2 g sugar, not 1.

Verified working: Supper Board math (608×1.5 = 912; add-on 996 / 78 g); typed amounts; caffeine cutoff; std drinks; water from drinks;
restore never replaces, twice adds nothing, newer-version prompt, caps at 150,000; backup has no key; Undo; offline description across
midnight read onto the right day; no console errors; no overflow at 320/390 px, 200%, dark; focus returns after Esc; reduced motion;
tap targets ≥ 44 px. Claude request shape current (fallback beta, effort, json_schema, 16000, 120 s, 1 retry, 1568 px). Prompts: amount
eaten, energy self-check, captions as data. 1 year of data: reload + render 127 ms, Stats month 66 ms, History 67 ms, search < 70 ms.

Other: accuracy can't go above about 8 on evidence until the key's network restriction is lifted. No test had a water-only day.

Reviewer's top 5: #1 with a water-only test; lift the key restriction; #2; #3 and #4; #6, #5 and the CLAUDE.md count.

## Before the review (chat 6, rehearsal, c9e2644)
Typed descriptions read while you wait when online (so the clarifying question shows); README and behavior.md made true (self-check,
15 s timeout, one banner, "Quick add" naming, tonight's features); the Not saved banner in a labelled region; no-op saves store nothing;
an untouched water box keeps the stored goal; fractions refused in target boxes. Private score 8.6.
