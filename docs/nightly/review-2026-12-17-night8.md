# Review 2026-12-17 night 8 (independent reviewer, Opus high, commit 47a9cd9)

SCORES date=2026-12-17 overall=8.6 accuracy=9 bugs=8 data=9 usability=8 ui=9 a11y=9 offline=8 privacy=8 claude=9 perf=9 tests=9 code=8
SERIOUS: 1  MAJOR: 0  MINOR: 8. The serious finding was already on live main (night 7 too). The coordinator fixed it before deploy (cea7379).

Suite: 36 files, 2,064 checks. Passed twice with the same result (~182 s). After the coordinator fix: 37 files, all pass.

## Real Claude accuracy (key worked, about $0.03)
Typed descriptions went to Haiku and labels to Opus, through the app's own flows with real requests.
- Banana 105 (0%). Premier Protein 160/30/4/3 (carbs -1 g). Starbucks grande latte 190/13/19/7, 150 mg (0%).
- Eggs in butter 180 vs 178 (1%). Coke + medium fries 460 (0–1%). 16 oz 7% IPA 1.9 std drinks (formula 1.87).
- Chipotle bowl 690 vs 675 (+2%; fat +22%). Half a 12" Domino's pepperoni 1050 vs about 840–1000 (+5 to +25%; the one weak case).
- Rendered bar label and energy-drink label: both read exactly, exact=true, caffeine 200 mg.
- Median calorie error 0%, mean absolute 4% (2% without the pizza).
- Cost per read: Haiku description ≈ $0.0002–0.0006. Opus label ≈ 1.2¢.
- Checked and correct: the 16 built-in drinks, the std-drink formula, Supper Board math, multi-item editor math, stats over 400 days,
  and Mifflin-St Jeor targets.

## Findings
1. SERIOUS bugs/accuracy: norm() dropped every character outside a–z and 0–9. Every Japanese or emoji name became the key "",
   so food remembered under one non-Latin name applied to another (おにぎり at 250 → 味噌汁 and 🍙 logged at 250).
   - Same cause: keepAsSaved and editSheet called any non-Latin entry "Saved for one tap"; searching "cafe" didn't find "Café".
   - Fixed by the coordinator (cea7379): norm keeps every letter and digit and folds only Latin accents. Japanese voicing marks are
     kept, so おにぎり ≠ おにきり. An empty key never learns, matches or counts as saved. normFoods adds a name key next to old keys
     and keeps the old ones. tests/names-unicode.js fails 8 checks on the old code.
2. MINOR usability: COST (index.html:631) still says "about 1¢ a description". README calls the Haiku cost unmeasured.
3. MINOR usability: the 'refused' error text talks about a photo even when the input was typed.
4. MINOR accuracy: past days are judged against today's targets. Needs a dated target history.
5. MINOR privacy: CSP still allows 'unsafe-inline' for scripts. Should be a sha256 hash, checked in tests/csp.js.
6. MINOR data: CSV exports have no UTF-8 BOM, so Excel garbles accented names.
7. MINOR data: a backup with version > 1 is accepted with no warning.
8. MINOR usability: water "-3" gets the wrong message.
9. MINOR usability: the 0–4 AM late window is fixed. It should follow the bedtime setting for night-shift users.

## Chat 5 (rehearsal) leftovers
- noteText can cut at "Approx." too early. Require end > NOTE_MAX/2.
- The live region and field focus may both read on VoiceOver.
- "Copy to today" is a misleading label between 0 and 4 AM.
- coachResult still has inline px styles.
