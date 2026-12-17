# Review 2026-12-17 night 8 (independent reviewer, Opus high, commit 47a9cd9)

SCORES date=2026-12-17 overall=8.6 accuracy=9 bugs=8 data=9 usability=8 ui=9 a11y=9 offline=8 privacy=8 claude=9 perf=9 tests=9 code=8
SERIOUS: 1  MAJOR: 0  MINOR: 8. The serious finding was already on live main (night 7 too). The coordinator fixed it before deploy (cea7379), then finished the fix (0a346b5).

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
   - Second part (0a346b5, after the advisor checked): the first fix still turned vowel signs into spaces (दाल = दिल) and folded й to и.
     Marks now fold only on Latin letters. A name with no letter or digit has no key. Old keys (exactly the a–z-only form of the name)
     move to the new key instead of being copied, so Settings lists each food once and Forget sticks.
2. MINOR usability/Claude cost: `COST = 'about 2–3¢ a photo, about 1¢ a description'` (index.html:631, on the "Get set up" card and in
   Settings). Descriptions now cost about 0.02–0.06¢, so "1¢" is 20–50× too high. README's Cost paragraph calls Haiku "not measured".
   Fix: "about 2–3¢ a photo, about 1¢ a label, well under 1¢ a description", plus the measured numbers in README.
3. MINOR usability: errText 'refused' (~index.html:1530) says "Try a different photo, or describe it." even inside the Describe sheet.
   Reproduced with refusals mocked: Haiku, then Opus, then this text. Fix: a context argument, e.g. for text "Try wording it differently,
   or enter the numbers yourself."
4. MINOR accuracy/stats: targetsFor (~1356) reads only current S.settings. Changing targets rewrites history: Stats "days within 10% of
   target" and "days you hit protein", and the CSV "Calorie target" column for every past day. Fix: a dated target history
   (effective-from date), using the targets in force on each day. At minimum label the CSV column "Current calorie target".
5. MINOR privacy: script-src includes 'unsafe-inline' (index.html:5), so esc() is the only defence. One inline script, so a 'sha256-…'
   source can replace it. Add a check in tests/csp.js that recomputes the hash, so a stale hash fails the suite, not the live app.
6. MINOR usability: CSV exports (csvEntries/csvDays, ~3709–3737) have no UTF-8 BOM. Excel shows "Member’s Mark", "½", "café" garbled.
   Fix: start the text with '\uFEFF'.
7. MINOR data: pasting {"kind":"fuel-log-backup","version":99,"days":[]} says "Nothing new to add…". An older cached copy restoring a
   newer backup would quietly drop fields it doesn't know. Fix: for version > 1 say "This backup is from a newer Fuel Log — reload to
   update first," then continue or stop.
8. MINOR usability: water Other "-3" says `Couldn't read "-3" as a number. Try 12 or 1/2.` "0" gets "Enter an amount above 0"; send
   negatives there too.
9. (Reviewer's "Other") night shift: the 0–4 AM rules and the `getHours() >= 4` exclusion in the late-caffeine flag (~1337) assume a
   night bedtime. With bedtime 08:00, 3 AM coffee never flags and every 0–4 AM log defaults to yesterday. Tie the window to bedtime.
   Also: search runs over every entry per keystroke with no debounce (about 200 ms at 400 days); iOS Larger Text still unconfirmed.

Verified working (reviewer spot checks): 390/320 px at 200% text, light and dark, no overflow; every control ≥ 44 px; contrast scan clean;
typed amounts (1/2k, 1 1/2, ½, 0,5, 2 cups, ½ gallon, 500 g, 6 L, abc, 0); Supper Board paste incl. escaped bad names; malformed and
hostile restores (`__proto__`, 1e12 capped, restore twice adds nothing); undo on edit/move/delete/¾; photo 4000×3000 → 1568×1176 51 KB;
401/529/offline messages; 400 days: restore 0.5 s, reload 0.14 s, search 196 ms; ESLint clean.

Reviewer's top 5: norm() fix (done); dated targets; CSP hash; cost line and context-fit error wording; CSV BOM and newer-backup warning.

## Chat 5 (rehearsal) leftovers
- noteText can cut at "Approx." too early. Require end > NOTE_MAX/2.
- The live region and field focus may both read on VoiceOver.
- "Copy to today" is a misleading label between 0 and 4 AM.
- coachResult still has inline px styles.
