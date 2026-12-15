# Night 5 independent review (2026-12-15, reviewed at 89312cd)

SCORES date=2026-12-15 overall=8.4 accuracy=9 bugs=8 data=7 usability=8 ui=9 a11y=9 offline=9 privacy=9 claude=9 perf=9 tests=8 code=8
SERIOUS: 1  MAJOR: 3  MINOR: 6

Coordinator check: overall recomputed from the rubric weights = 8.42 → 8.4. Serious #1 was NEW tonight (night-5 builder 3 lowered the restore caps to 10,000 kcal / mult 10; live main had 50,000 / 100, so a 12-serving label and a 12,160-kcal Supper Board meal survived there). Coordinator fixed it in d3add76 (caps 150,000 kcal / 50,000 g / mult 1,000, just above any app path; README; round-trip test in tests/hardening.js fails on the old code) → deploy allowed.

Tests: 23 files, 1,366 ok, all pass. Real Claude (~$0.11): banana 0%; Premier 11 oz 0%; 1 cup 2% milk 1.6%; Coke 12 oz 0% (34 mg caffeine, 45 mg Na); canvas label every number exact, caffeine_source none, nothing marked estimated; Chipotle bowl 880 vs 880 published (P 53 vs 54); Fix it kept the label item identical and added a 450-cal cookie. Mean kcal error 0.2%. ~1.0–1.5¢ per description, ~1.4¢ per label. Perf with a year: cold load 128 ms, render 3 ms, Stats 10–12 ms.

## Findings
1. SERIOUS data: restore rewrote legitimate entries (normItem caps mult 10 and kcal 10,000; saveLabel allows >10 servings, Supper Board up to 20 × 5,000 kcal). Repro: label "Cookies" 70 × 12 → mult 10 after restore; Supper Board 12,160 kcal → 10,000. FIXED by coordinator (d3add76).
2. MAJOR bugs/accuracy: typed numbers have no sanity limit: Add food (addManual) and item editor (saveEdit/numBad) accept Calories "10000000"; Today shows 10,004,083, Stats axis 20,000,000. Fix: confirm on second tap above a plausible per-item limit (> 5,000 cal, > 500 g), reject above the restore caps.
3. MAJOR data/bugs: restore keeps entries whose id is an object or boolean (restoreText only stringifies numbers): they show and count but can't be opened/edited/deleted, and re-restoring adds another copy. Fix: any id that isn't a non-empty string or finite number → hash path; same in repairDays.
4. MAJOR usability/accuracy: a hand-typed drink can't be alcohol ("This is a drink" always dtype 'other': counts 90% to water, no standard drinks). Fix: Alcohol checkbox with % ABV (std = ml × ABV × 0.789 / 14) or a drink-type select.
5. minor accuracy: Sports drink carbs 34 vs Gatorade 20 oz label 36 g (sugar 34); Thomas' English muffin 150 cal — check current label (reviewer believes ~120–140).
6. minor data: restore caps one-tap meals at 60 and drops the rest silently; say "n one-tap meals not added (limit 60)".
7. minor bugs: editor time box isn't clamped to now on Today (saveEdit) while photoTime is; a typo puts an entry in the future and skews caffeine logic.
8. minor usability: 00:00–4:00 Describe/Add food/photo default to "Yesterday · Dinner at 6:30 PM"; an offline 00:05 oatmeal went to yesterday 18:30. Consider Yesterday · Snack at 11:59 PM, or require one tap.
9. minor UI: One tap row scrolls sideways with 7 standard foods; at 320 px "Double Isop…" is cut with no hint more exist. Add a fade/edge hint or wrap.
10. minor docs: CLAUDE.md says ~3,900 lines (now ~4,360); README "after a week" backup reminder means 7 more logged days since the last backup (backupDue).

Checked good: amounts and water units, caffeine cutoff toast, Supper Board math and edge cases, midnight rollover, offline queue, restore of junk/old formats, perf, layout at 390/320/200%, focus trap, dark mode, contrast, CSP present, escaping, key not in backups, Firebase loads only after sign-in, SW network-first, New version bar, retry/backoff.
Not verified: iOS standalone on a real device; Firestore rules (in meal-planner).
Top 5: (1) restore caps vs app paths (#1, fixed); (2) plausibility confirm for typed calories/grams (#2); (3) normalise non-string ids on restore and load (#3); (4) alcohol/ABV for typed drinks (#4); (5) tests for these plus "typed huge number" and "odd id restored twice".

Night-5 bug hunt's unfixed items: helper can suggest < 800 cal which Save then refuses (floor helper at 800 or warn < 1,200); label sheet lacks late-night Today/Yesterday chips; "1 L" in the oz setting shows as "34 oz"; "33 cl" not understood (refused, no wrong number).
