# Night 6 independent review (2026-12-16, reviewed at 3f8e7ed)

SCORES date=2026-12-16 overall=8.0 accuracy=9 bugs=8 data=6 usability=8 ui=8 a11y=9 offline=7 privacy=8 claude=9 perf=9 tests=8 code=7
SERIOUS: 1  MAJOR: 2  MINOR: 12

Coordinator check: overall recomputed from the rubric weights = 7.98 → 8.0. Serious #1 (two open copies overwrite each other) is pre-existing on live main (saveDay has always written the whole in-memory day; no BroadcastChannel) → deploy allowed.

Tests: 1,529 ok, all pass. Real Claude (10 reads, ~$0.14): banana 0%; Premier 11 oz kcal/protein 0%; 1 cup rice within 1%; 1 tbsp PB within 1–6%; 16 oz 7% IPA std 1.9, 260 cal; Chipotle burrito 975 = Chipotle calculator; "I ate half" 490 (0.5%); Starbucks grande 2% latte exact; rendered cereal label exact; rendered energy-drink label exact. Mean kcal error < 1%. ~1.0–1.7¢ per description, ~1.3¢ per small label. Built-in drinks and standard foods match cited sources. Perf with 2,928 entries: History 116 ms, Stats 106 ms, search ~30 ms, reload < 100 ms.

## Findings
1. SERIOUS data: two open copies (tabs, iPad + phone browser, desktop) silently overwrite each other's entries. saveDay writes the whole in-memory day; nothing re-reads days on focus/visibilitychange; no BroadcastChannel or navigator.locks. Repro: tab A adds Eggs, tab B adds Toast → store holds only Toast; reloading A, Eggs is gone. Fix: read-merge-write in one readwrite transaction (merge by entry id, short tombstone list for deletes), plus BroadcastChannel('fuel-log') {date} → other tabs re-read that day, and re-read all days on visibilitychange. Two-page test.
2. MAJOR usability: entry editor offers only ¼ ⅓ ½ 1× 1½ 2× (MULTS); no ¾, 3 slices, 2.5 servings. Fix: "Other" chip with a box taking amountIn fractions, capped by LIMITS.mult.
3. MAJOR offline/PWA: the New version bar only reacts to SW events; sw.js is bumped only when its file list changes, so an index.html-only deploy never shows it and a resumed Home Screen app runs old code. Fix: a BUILD constant in index.html that a test requires to equal one in sw.js (so every deploy bumps the SW), or on visibilitychange fetch ./index.html no-store and compare a build marker.
4. minor: Supper Board servingsEaten 20 (12,160 cal) logs on the first tap; every other path asks over 5,000 cal. Fix: overLimit() in sbAdd.
5. minor: perServing.kcal over the cap (5001) is treated as missing ("didn't send numbers"); say the numbers looked wrong.
6. minor accuracy: typed calories aren't checked against macros (kcal "1/2" with P 17.5, C 6 logs 0.5 cal). Ask once when kcal and 4P+4C+9F differ by > 35% and > 50 cal.
7. minor accuracy: typed alcoholic drink with no calories logs 0 on the second tap; offer "Use 183 cal" (alcohol + typical carbs) instead.
8. minor data/docs: restore drops an entry with neither id nor time even when its day is valid; README says "no time" is tidied. Fix: stableId from date + index + title + items hash, at noonOf(date).
9. minor data: restore toasts "Restored N" before IndexedDB writes commit (366 saveDay transactions); reload ~100 ms later kept ~17 days. Fix: await all saves (or one transaction), show "Restoring…", then the result.
10. minor UI: Stats calorie chart y-axis "3,000" clipped ~3 px at 390 px (chartSvg). Wider gutter or overflow:visible.
11. minor UI: Today row rounds grams ("F 8") while the sheet shows "F 7.5"; use fmt1.
12. minor UI wording: editor sub-line "portion not given × ½"; Fuel Facts "Nothing logged yet"/"1 entry logged" ignores water entries.
13. minor privacy: CSP needs script-src 'unsafe-inline' (one inline script); XSS defence rests on esc() (well tested, no hole found). Fix: sha256 hash checked by a test, or move the script to app.js (bump SW).
14. minor accuracy: label read marks "estimated: fiber" on a drink label that omits fiber because it's 0; tell Claude omitted fiber/fat/protein on drink labels are 0, not estimated.
15. minor code/docs: README honest except #8 but very dense (bullets > 600 chars, test list a wall); split into short sub-bullets, move the test catalogue to tests/README.md.

Other: cost lever — label transcription might hold accuracy on Sonnet 5.5 or Haiku 5.5 (eval these 10 cases); keep Opus for photos/descriptions. Verified good: offline photo queue, midnight rollover, malformed/old restores, huge values clamped to 150,000, Supper Board edge cases, water "1/2" questioned, ABV bounds, caffeine cutoff toast, no overflow, 44 px targets at 320/390/200%, contrast light and dark.
Top 5: (1) multi-tab overwrite; (2) typed amount in the editor; (3) updates reach open Home Screen apps on every deploy; (4) await restore writes, keep id-less time-less entries; (5) Supper Board second tap, kcal vs macros, alcohol-calorie default.

Night-6 bug hunt's unfixed items: typed drinks always dtype 'other' (typed "Water, 1.5 L" counts 1,350 ml; cold brew 90%); water reminder "every N hours" quietly clamped to 1–6; caffeine daily limit 0 saved as 400.
