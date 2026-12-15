# Night 3 independent review (2026-12-15, reviewed at 8f385f6)

SCORES date=2026-12-15 overall=8.1 accuracy=8.5 bugs=7 data=8 usability=8 ui=8 a11y=8.5 offline=8.5 privacy=8.5 claude=9 perf=9 tests=8.5 code=8
SERIOUS: 1  MAJOR: 2  MINOR: 12

Coordinator check: overall recomputed from the rubric weights = 8.145 → 8.1. Finding #1 is pre-existing on live main (ce701a6: parseAmount drops units; addWaterOther treats the number as the setting's unit), so not new → deploy allowed.

Tests: all 15 files pass, 832 ok, 0 FAIL, 2m41s.
Real Claude (FUELLOG_CLAUDE_KEY worked; app's own readMeal/readLabel prompts, medium effort), kcal error: banana 105/105 0%; Premier 11 oz 160/160 0%; 1 cup cooked white rice 205/205 0%; 2 large eggs + 1 tsp butter 175 vs 177 −1.1%; rendered granola-bar label all exact; rendered cola label (140 kcal, 39 g sugar, 45 mg Na, 34 mg caffeine, 355 ml, drink) all exact. Mean |kcal error| 0.2%. ~1.2¢ per read; total ~7¢. No real food photo tested.

## Findings
1. SERIOUS (bugs/accuracy): water "Other" logs the wrong amount when a unit other than the setting is typed. parseAmount drops any known unit and keeps the number; addWaterOther treats it as the user's unit. oz setting: "1 L" → +30 ml; "2 cups" → +59 ml; "500 ml" → error "more than 5 liters". ml setting: "16 oz" → +16 ml; "1 L" → +1 ml; "2 cups" → +2 ml. No warning. Fix: parseAmount returns the unit it saw; water box converts oz/fl oz/ml/L/cups to ml and rejects weights; reuse for servings (#4); test.
2. MAJOR (data safety): "Describe it instead" on a waiting/failed photo calls removeEntry first: no confirm, no Undo; closing the sheet loses entry and queued photo. Replacement also loses day/time/meal (uses mealFor(new Date()) and S.date). Fix: keep the pending entry until the description is saved (or Undo restoring entry + queue item); pass date, t, meal through.
3. MAJOR (usability/bugs): Supper Board "Enter the numbers": (a) sbManual does S.sbQ.shift() before save, so closing the manual sheet drops the meal silently; (b) addManual never calls sbNext, so the next waiting meal isn't opened. Fix: shift only on save, treat close like "Not now", call sbNext() after sbSaved.
4. minor: servings boxes accept weights/volumes as counts: label "Or type servings" "30g" → 30 servings (5,700 cal), no upper bound; Supper Board servings "2 cups" → 2; manual nutrient "1.5k" fat → 1,500 g. Fix: reject g/oz/ml/cup in servings, cap label servings ~20 with confirm, "k" only for calories.
5. minor (UI/a11y): toast at 200% text (320 px) becomes a large clipped circle covering the sheet title and ✕ area; long title cut without ellipsis (.toast CSS). Fix: radius ~16px when multi-line, clamp 2 lines with ellipsis, max-width.
6. minor (UI): at 320 px Settings time fields (#c-bed, #rm-breakfast/lunch/dinner, #rw-from/to) are 80 px; Chromium shows "08:" with minutes clipped. Fix: min-width ~7.5rem or wrap the 3-up grid to 2 columns.
7. minor (data safety): moving an entry to another day in saveEdit writes the delete first, then the add; if the second IDB write fails the entry is lost after reload. Fix: save destination first.
8. minor (data safety): restoreText isn't blocked in read-only mode (file-change path bypasses the click guard); merges in memory and toasts "Restored N" while saves fail. Fix: return early with RO_MSG.
9. minor: an edit has no Undo (toast "Saved" only); delete has Undo.
10. minor: Supper Board perServing with null protein/carbs shows "P 0 · C 0" and logs 0; say "not sent" in the review sheet. Built-in "Cola" is 150 kcal; Coca-Cola label is 140 (Pepsi 150): use 140 or name it.
11. minor: manual "Add food" always logs kind 'food', ml 0; a hand-typed drink never counts toward water. Fix: "drink, __ oz" toggle.
12. minor (privacy): CSV export has no formula-injection guard (csvCell); prefix cells starting with = + - @ with '.
13. minor: readNow (quick snap off) non-retryable error (auth, badreq) discards the photo and chosen meal/time and lands in Describe; keep the photo for one "Try again".
14. minor (code/docs): README says cache fuellog-shell-v3, sw.js is v4; index.html has process comments ("night 2 review #2, #12").

Held up: first run/Get set up card, targets helper math (Mifflin-St Jeor, 4/4/9), drinks/water/hydration, alcohol std drinks, caffeine, cutoff past midnight, one-tap/standard foods, Supper Board paste math and edge cases, edit/delete/Undo, restore of 3,600 entries in 36 ms, a year of data fast, no console errors, no horizontal scroll at 390/320/200%, controls ≥ 44 px, labelled inputs, Esc closes sheets, reduced motion, contrast ~5.4:1, dark mode, SW network-first with fallback, New version bar, storage.persist().
Not tested: real iPhone (Larger Text, standalone, Safari time pickers), Firebase inbox against real Firestore, real food photos.
Other: a stuck live read can sit on "Reading…" up to ~4 min (120 s timeout × 2); after ~30 s offer "taking longer, will keep trying in the background" and move to the queue.

Top 5: (1) unit-aware parseAmount for water and servings (#1, #4); (2) non-destructive Describe-instead keeping day/time/meal (#2); (3) Supper Board manual path (#3); (4) large-text toast, 320 px time fields, Undo for edits (#5, #6, #9); (5) tests for #1–#3, #7–#8 and README cache-name fix.
