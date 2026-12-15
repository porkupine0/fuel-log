# Night 2 review 2026-12-15 (reviewer session_01PZsg8qGiNqYWcPkifM9f9G, Opus high, code at 46cba8f)

SCORES date=2026-12-15 overall=7.7 accuracy=8.5 bugs=7 data=7 usability=8 ui=8 a11y=8.5 offline=8 privacy=5 claude=8.5 perf=9 tests=8 code=8
SERIOUS: 1  MAJOR: 5  MINOR: 12
run-all: 10 files pass. Real Claude (FUELLOG_CLAUDE_KEY) ~$0.08: banana 0%, Premier 0%, 12 oz Coke 0%, 2 scrambled eggs + butter -1.1%, rendered label exact. Text read ≈1–1.5¢; photo est. 2–3¢.
Coordinator: overall recomputed from weights = 7.7. Serious #1 present on live main (pre-existing) → deploy allowed. #1 fixed by the coordinator before deploy (84f0d8c: confidence whitelisted in the entry sheet template and normEntry; tests/xss.js fails on old code, passes now).

1. SERIOUS privacy: stored XSS via restored backup: entry sheet put `confidence` into a class attribute unescaped; normEntry didn't check it. FIXED 84f0d8c. Remaining hardening: run every restored string field through strict normalising and add an injection test over all fields.
2. MAJOR bugs/data: malformed `saved` in a backup (items: 5) breaks Today and Settings permanently ("(items || []) is not iterable", sumItems in Settings), so it can't be removed in-app; `foods` accepted unchecked too. Fix: validate saved (string id/title, items array of objects normalised like entry items) and foods (object, string name, numeric NUTR); sumItems tolerates non-arrays.
3. MAJOR data/usability: Today banner's "Not now" (case 'sbClearQ': S.sbQ.length = 0) deletes pasted Supper Board meals, contrary to README. Fix: banner Not now hides the banner for the session (flag) or drops only inbox items. Test.
4. MAJOR data/accuracy: restore dedups ids per day only, so an entry moved to another day after the backup is duplicated on re-restore (double-counted). Fix: one global Set of all entry ids.
5. MAJOR accuracy: target helper's activity factor (default Moderate 3–5 workouts/week ×1.55) already includes workouts, and Workout day (on by default) adds +300 kcal/+60 g carbs again → ~900–1,500 kcal/week over for a cut. Fix: helper TDEE on non-exercise level (sedentary/light) when Workout day is on, or zero train.kcal; explain in the helper.
6. MAJOR bugs/offline: queued reads failing with a network error while navigator.onLine is true are never retried automatically (processQueue only sets a timer when kind !== 'offline'; SDK timeouts are classed offline). Fix: schedule backoff for 'offline' too when navigator.onLine !== false.
7. minor ui: 320 px Left today splits "PROTE/IN". hyphens:none / smaller letter-spacing / "Prot".
8. minor bugs: parseAmount("1 / 2") → NaN; allow spaces around the slash.
9. minor ui: item subline repeats the volume ("12 oz · … · 12 oz · 140 mg caffeine") in itemRow and refreshEdit.
10. minor ui: Stats chart gridline "1.3k" for 1,250; pick round steps or two significant digits.
11. minor ui/a11y: at 200% text the editor Time input clips ("01:59 F") and the top Undo toast covers the sheet title; stack Time/Day at large text.
12. minor data: restored items can carry negative/huge numbers (kcal -500 → Today -400); clamp NUTR, ml, std ≥ 0 and sane max in normEntry.
13. minor accuracy: PARTIAL_RE treats any "%" as partial, so "2% milk"/"0% greek yogurt" disable saved numbers; require "<n>% of".
14. minor claude: a 529 in readNow → 4 API calls within seconds (SDK retry + queue immediately twice); start the queue only after qDelay.
15. minor offline: sw.js page() returns a non-OK network response (Pages 404/5xx) instead of the cached copy; fall back to saved() when !res.ok.
16. minor code/docs: cost text disagrees (keyPanel "3 to 7 cents", README "2 to 4"); measured 1–1.5¢ text, ~2–3¢ photo. CLAUDE.md line count stale (fixed by coordinator).
17. minor usability: first run shows two pink banners (targets, API key) pushing Snap a meal to the bottom at 390×844; merge into one "Get set up" card.
18. minor tests: add tests for malformed saved/foods restore, injection through every restored field, banner Not now, re-restore of a moved entry, connection-error retry.

Good: Supper Board math matches contract; duplicates/v2/bad JSON handled; caffeine cutoff right; standard drinks and built-ins plausible; midnight rollover; year of data renders ≤ 19 ms; contrast AA light/dark; all controls ≥ 44 px; reduced motion; esc() elsewhere; read-only on failed startup; key excluded from backups by default.
Other: "Include my API key" in Copy for Home Screen puts the key on the clipboard in plain text (warn or clear); origin shared with other porkupine0.github.io apps (any XSS there reaches Fuel Log's key); a long-open Home Screen instance runs old JS until killed — add a "New version, tap to reload" prompt on SW controllerchange.
