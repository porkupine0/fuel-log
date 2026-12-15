# Baseline review 2026-12-15 (reviewer session_01PZsg8poMbdTb3EoDyEKhup, Opus high, code at 6cdd546)

SCORES date=2026-12-15 overall=6.6 accuracy=6 bugs=5 data=6 usability=7 ui=8 a11y=6 offline=8 privacy=8 claude=8 perf=9 tests=4 code=7
SERIOUS: 3  MAJOR: 5  MINOR: 9
Real-Claude accuracy NOT tested (no key in the environment; 401). smoke.js all pass.

1. SERIOUS bugs/accuracy: num() (index.html:349) strips non-digits, so typed "1/2" → 12. Reproduced in label servings (saveLabel :2404, 2,760 cal), Supper Board servings (sbReadServings/sbItem, 7,296 cal, "12 of 4 servings"), manual Calories, water Other. Fix: one parseAmount() accepting "1/2", "1 1/2", "½", "1,5"; invalid → 0 + error; use everywhere user text is read.
2. SERIOUS accuracy: applyMine (:657) replaces Claude's numbers with saved "your numbers" for any same-name item, ignoring portion ("2 bananas" → 105 cal, "1 medium"). Also hits "I ate half" captions, fixMeal, Coach. foodHints already tells Claude to scale. Fix: drop the overwrite, or only when norm(portion) matches, or scale by quantity ratio; never overwrite scaled numbers.
3. SERIOUS data: clearing Day in the entry editor (iOS date picker Clear) → saveEdit (:1488) stores entry under day "" with t=NaN; History "Invalid Date"; restore regex skips it so moving phones loses it. Fix: keep original date if R.date isn't YYYY-MM-DD (saveEdit and photoTime); guard NaN times.
4. MAJOR bugs/data: day doesn't roll over at midnight while open (S.date moves only on visibilitychange :2560); quick adds after midnight land on yesterday. Fix: check on each tap/render or every minute.
5. MAJOR accuracy: Supper Board protein add-on adds protein but no calories (sbItem :1929). Fix: +4 kcal/g add-on protein, label "about".
6. MAJOR data/bugs: restore (:1790) doesn't normalise entries: meal "brunch" counts in totals but appears in no group (can't open/delete); missing t → Invalid Date. Fix: coerce meal to MEALS keys (else snack), type to meal/drink/water, finite t (else noon), numeric item fields, skip non-object items. Real old backups restore fine.
7. MAJOR a11y: targets < 44 px (tabs 34, day arrows 40, water 40/38, "Use a photo…"/"Paste from Supper Board" 28, switches 30, oz/ml & goal segments 32, editor portion chips ~30, Target helper summary 22, include-key checkbox 20); all fonts px so iOS Larger Text has no effect; tabs role=tab without tabpanel/arrow keys; focus escapes aria-modal sheet. Fix: min-height 44px; rem fonts + `font: -apple-system-body` on html; inert background while a sheet is open.
8. MAJOR tests: smoke.js covers only Supper Board + a backup. Untested: totals/mult math, water from drinks, caffeine cutoff, standard drinks, built-in numbers, photo/label/describe + offline queue, edit/delete/undo, plain & malformed restores, stats, midnight. Fix: page.evaluate unit suite for math + flow suite with Claude mocked.
9. MINOR accuracy: caffeine 0:00–3:59 never flagged after cutoff (afterCutoff :497 requires hours >= 4).
10. MINOR accuracy: cleanItem (:652) rounds label grams per serving before multiplying (1.5 g → 2 g; 4×0.5 g → 4 g) and kcal to nearest 5 for label reads. Keep 1 decimal / exact; round for display.
11. MINOR accuracy: standard foods lack sodium for cottage cheese (~800 mg/cup) and Isopure. Other built-ins within ~10%.
12. MINOR data: failSave (:442) toasts once per session only (S.storeOK never resets). Toast each failure, rate-limited.
13. MINOR data: queued unread photos aren't in backups/"Copy for Home Screen" and nothing warns.
14. MINOR ui: Undo toast covers the sheet's bottom buttons (editor Delete at 390 px).
15. MINOR privacy: Firebase modules from gstatic without integrity, same origin as the API key; Google Fonts on cold loads. Self-host or note in README.
16. MINOR claude/docs: "2 to 4 cents" per photo is low; estimate 3–7¢ with Opus 5.5 at medium; or measure from response.usage. Request settings otherwise sound.
17. MINOR code: 25 lines over 400 chars in index.html.

Worked well: esc() consistent (XSS attempt blocked), backups exclude key/sign-in, restore merges, Undo on delete, offline photo queue survives, 3,650 entries load ~280 ms, tabs render < 65 ms, no console errors.

Top 5: parseAmount everywhere (#1); stop applyMine overwrite (#2); date/time guards + restore normalisation (#3, #6); midnight rollover + add-on calories (#4, #5); test suite + 44 px targets + rem/Dynamic Type (#8, #7).
