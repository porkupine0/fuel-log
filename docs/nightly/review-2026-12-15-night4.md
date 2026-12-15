# Night 4 independent review (2026-12-15, reviewed at 5e1f9e3)

SCORES date=2026-12-15 overall=8.5 accuracy=9 bugs=8 data=9 usability=8 ui=9 a11y=8 offline=8 privacy=8 claude=9 perf=9 tests=9 code=8
SERIOUS: 0  MAJOR: 2  MINOR: 9

Coordinator check: overall recomputed from the rubric weights = 8.48 → 8.5. No serious bug → deploy.

Tests: 18 files, 1,140 checks, all pass. Real Claude (7 calls, ~$0.10–0.15): banana 0%; Premier 11 oz 0%; 2 hard-boiled eggs 0.6% kcal; Coke 12 oz 0%; red wine 5 oz 0% (1.0 std drink); rendered label (Harbor Trail bar) every printed value exact but invented 3 mg caffeine. Mean |kcal error| ~0.1%, macros 0%. Built-in drinks/standard foods match published values; Supper Board and water math right. Perf: restore 2,555 entries 266 ms, tab switch ~90 ms, reload 136 ms. Offline reload works (SW v4). Contrast passes; targets ≥ 44 px.

## Findings
1. MAJOR accuracy/bugs: "Fix it" (fixMeal) sends Claude only name/portion/amount/kind/kcal/P/C/F per item, then replaces every item (cleanItem exact=false, kcal rounded to 5). Unmentioned items get re-estimated: label bar sodium 172.5 → 150, coffee sodium 0 → 7; ml/caffeine/alcohol/std/drink_type/fiber/sugar/sodium can be re-guessed (a custom 300 mg cold brew would change). Fix: send every ITEM field; keep items matching an original (name+portion) unchanged unless Claude changed them on purpose (or an "unchanged" flag); keep exact per item.
2. MAJOR a11y/usability: toast clamped to 2 lines (.toast span -webkit-line-clamp:2) cuts warnings at 320 px/100% and 390 px/200% ("Added Latte. It's…" — caffeine cutoff warning lost); same for restore summaries, save failures, Claude errors. Contradicts README's 200%/320 px claim. Fix: no clamp (max-height + scroll), or move warnings into the page (caffeine row) and keep toasts short; hold on focus/hover; longer duration for long text.
3. minor data: restored entry with numeric id (id: 12345) can't be opened/edited/deleted (findEntry === vs string data-id). Fix: c.id = String(c.id) in restoreText and startup repair.
4. minor data/docs: NUM_MAX.kcal 50,000 per item; restored "1e9" → 50,000-cal entry ("48,500 over"), README says caps can't throw off totals. Fix: ~10,000 kcal / 1,000 g caps or reword README.
5. minor usability: water "Other" "1/2" in oz setting logs 0.5 oz silently (tinyMl only < 10 ml); "½ gallon" refused (no gal/qt/pt in UNIT_WORDS though the display regex knows them). Fix: question unit-less < ~2 oz; add gal 3785 ml, qt, pt.
6. minor usability/offline: pasted Supper Board meal kept with "Not now" lives only in memory; gone after reload (iOS reloads often). Fix: persist paste sbQ items in kv; drop on add/discard.
7. minor usability: defaults train {on:true, days:[]} show the Workout day card (+300 cal · +60 g carbs) to every new user. Fix: default off, or show after helper/Settings turns it on.
8. minor accuracy: readLabel "If something isn't printed, estimate it" invented 3 mg caffeine for a granola bar on an EXACT entry. Fix: labels use 0 caffeine unless printed/known caffeinated; mark estimated fields.
9. minor privacy: no Content-Security-Policy. Fix: meta CSP default-src 'self'; connect-src 'self' https://api.anthropic.com + Firebase/gstatic hosts; script-src 'self' 'unsafe-inline' https://www.gstatic.com; img-src 'self' blob: data:.
10. minor code: dead code — parseAmount never called; unused str helper in cleanItem.
11. minor accuracy: target helper protein uses total body weight (1 g/lb cut, 0.8 otherwise) → 250–300 g for heavier users. Fix: goal/lean weight or cap ~2.2 g/kg of a BMI-25 reference weight.

Not verifiable here: iOS Larger Text / Home Screen on a real iPhone; real Firebase rules.
Top 5: (1) Fix it sends all fields, keeps untouched items (#1); (2) toast never cuts warnings (#2); (3) string ids + tighter caps (#3, #4); (4) persist pasted waiting meals, question tiny oz, gal/qt/pt (#5, #6); (5) CSP, label caffeine, dead code (#8, #9, #10).

Builder 4's bug hunt also listed unfixed design items (from its report): A. 00:00–4:00 a late dinner logged on Today lands on the new day as a Snack (suggest Today/Yesterday chips in photo/describe/manual sheets after midnight); B. "Check it over" for a new earlier-day entry: changing the meal chip doesn't move the Time (apply the phMeal rule); C. One-tap, Recent and "Add it again" on an earlier day use the clock time and mealFor; D. item editor with ½ chosen: number boxes are "for 1×" so typing 450 logs 225 (labelled, minor); E. Supper Board portion text doesn't mention the protein add-on.
