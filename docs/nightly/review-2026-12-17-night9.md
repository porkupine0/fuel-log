# Review 2026-12-17 night 9 (independent reviewer, Opus high, commit c669c3c)

SCORES date=2026-12-17 overall=8.5 accuracy=9 bugs=8 data=8 usability=8 ui=9 a11y=9 offline=8 privacy=9 claude=9 perf=9 tests=9 code=8
SERIOUS: 1  MAJOR: 1  MINOR: 6. Coordinator recomputed the overall from the rubric weights: 8.51.
The serious finding was already on live main. The coordinator fixed it before deploy (ab9cf04, tests/kindless-items.js; 5 checks fail on the old code).

Suite: 41 files, 2,266 checks, all pass (207 s). After the coordinator fix: 42 files, all pass. No page or console errors in any flow.

## Real Claude accuracy (key worked; 9 calls, about $0.15, about 1.4¢ a read, 2.5–6.6 s each; every read on Opus)
- Banana 105/1.3/27/0.4 (0%). Premier Protein 160/30/5/3 (0% kcal). 1 cup cooked white rice 205 (0%). 12 oz Coke 140, 39 g carbs, 34 mg (0%).
- 2 large hard-boiled eggs 155 / 12.6 P (0%). Half a large Domino's hand tossed pepperoni 1,220 vs about 1,200 (+1.7%).
- Chipotle chicken burrito 1,085 (calculator 1,085, 0%).
- Rendered granola label and cold-brew label (150 mg caffeine): every field exact; the cold brew read as kind drink, 240 ml, dtype coffee.
- Mean calorie error about 0.2% (night 8, with typed descriptions on Haiku: 4%).
- Built-in drinks, the std-drink formula (16 oz 7% IPA → 1.87) and the Supper Board sample (608 × 1.5 = 912) are all correct.

## Findings
1. SERIOUS data/bugs: items with no `kind` count as drinks. typeOf treated any kind other than 'food', missing included, as a drink. Restore a
   lunch {type:'meal', items:[{name:'Pasta', kcal:440,...}]} with no kind, open it, Save without a change → stored as type drink, meal
   undefined, moved from LUNCH to DRINKS, still so after reload. The edit sheet hid the meal chips. The same cause reached normSaved (a
   one-tap meal became a drink), the Recent/coach adds and others. Only data from older or hand-made backups has kind-less items.
   Fixed by the coordinator (ab9cf04): a missing kind counts as food.
2. MAJOR data/accuracy: restore caps limit each number and the multiplier separately, not what an item logs. A corrupt item
   {kcal:1e12, mult:1e9} restores as 150,000 × 1,000 = 150,000,000 cal; History shows "AVG 75,000,250 CAL". normItem also runs on load
   (repairDays). README's "a corrupt file can't fill a day with billions" is false. Fix: after clamping, if eff(it)[k] > NUM_MAX[k], lower
   mult (or the number) so the logged amount is at most the cap. No screen can save more (the editor refuses 1,000 × 220 cal), so nothing
   the app saves changes. Add to restore-props.
3. MINOR bugs/usability: water typed in Add food ("Water", drink ticked, 1.5 L) is stored as kind drink, dtype water. Fuel Facts says
   "0 oz water + 51 oz from other drinks", "Drinks 2", "5 entries logged plus water". Total ml is right. Fix: log it as water (as the
   Water buttons do), or count dtype water as plain water.
4. MINOR accuracy: after the alcohol-calorie warning ("No calories typed, but the alcohol alone is about 183 cal"), the second tap of Add
   logs a 0-cal IPA marked EXACT (addManual exact: !sb && !use). Recent chip "IPA 0". Fix: exact=false / est when a typedChecks warning
   was overridden.
5. MINOR usability: snapping a photo with no API key: the photo sheet doesn't say it can't be read until a key is added (only the toast
   after Add does). The offline case has a hint line; add the same for !S.apiKey.
6. MINOR a11y: axe-core 4.10.2: aria-allowed-role (role="button" on <label for=…>: #snap, #snapLabel, #libBtn, #restoreBtn, #dk-snap,
   #co-snap) and heading-order (first h3 on Today has no h2). Everything else clean, all controls ≥ 44 px, no sideways scroll at 200%/320.
   Fix: real <button>s that call input.click(); a visually hidden h2 for Today's sections.
7. MINOR usability: "1/2" in the Calories box is taken as 0.5 cal with no question. Ask, as for an oz amount under 2.
8. MINOR code/docs: README is 268 lines and reads like a changelog and spec. Move edge-case rules to docs/behavior.md; keep README to what
   the app does, setup, cost and privacy. index.html is 5,233 lines with many dense one-line functions.

Verified working: first run; units (1,5 g; 16 oz; 1.5 L); macro and alcohol checks; caffeine cutoff; midnight rollover; 00:02 water →
yesterday with Today/Undo; Supper Board at 00:05 and duplicates; edit/undo/delete across reload; garbage, old, newer-version and XSS
restores; restoring twice; offline snap → queue; 529 → "Try now" → read; two tabs. 2 years (5,840 entries): restore 170 ms, Today 13 ms,
Stats 94 ms, History 54 ms, search 191 ms, reload 174 ms. Not verified: iOS standalone, Dynamic Type on a real iPhone, real Firestore.

Reviewer's top 5: #1 (done); #2 with the README sentence; #3 and #4; a shorter README; a11y/usability polish (#5–#7).

## Before the review (chat 5, rehearsal, c669c3c)
Found and fixed: a second failed save within 10 s said "Added" with no warning (now an unsaved banner, Try again, beforeunload);
IndexedDB open that never answers now times out at 10 s; a repeat sheet failure on a focused field is now spoken; edits after a time-zone
change or on a fall-back night keep the entry's day and time; Supper Board pastes starting with a BOM/NBSP; a CSS-only "still opening?"
note after 12 s; flag pairs not split without Intl.Segmenter. Private score 8.6.
