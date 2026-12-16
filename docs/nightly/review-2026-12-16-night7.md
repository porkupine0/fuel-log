# Review 2026-12-16 night 7 (independent reviewer, Opus high, commit 6c7ad0b)

SCORES date=2026-12-16 overall=8.6 accuracy=9 bugs=8 data=9 usability=9 ui=9 a11y=8 offline=8 privacy=9 claude=8 perf=9 tests=9 code=8
SERIOUS: 0  MAJOR: 2  MINOR: 7. Coordinator recomputed the overall from the rubric weights: 8.62.

Suite: 31 files, 1,492 checks, all pass (about 2½ minutes now, 3 files at a time).

## Real Claude accuracy (key worked, about $0.30)
- 1 medium banana: 105 cal, 0% error. Premier Protein shake 11 oz: 160 cal, 0%. 1 cup cooked white rice: 205, 0%.
- 12 oz Coca-Cola: 140 cal, 34 mg caffeine, 0%. 2 large eggs scrambled in 1 tsp butter: 175 vs 177, 1%.
- Chipotle chicken bowl: 680 / 51 / 73 / 20.5, matches published numbers exactly.
- Rendered 2% ultra-filtered milk label: every value exact, nothing marked estimated.
- Mean calorie error 0.2%.
- Coordinator's own drink-label read (cola label with no fat/fiber/protein lines): all 0, no "estimated", exact (about 1¢).

## Findings
1. MAJOR bugs/accuracy: the editor size multiplier skips the item limits. One tap cottage cheese (220 cal), Other 1000, Save
   → 220,000 cal with no prompt. saveEdit checks overLimit on per-1× numbers, not eff(it); a mult-only change doesn't set
   `edited`, so the warn step never fires. A "15" typed for "1.5" logs 15× silently.
   Coordinator check: the Other box stops at 1000 (= the restore cap) and such an entry round-trips through normItem unchanged,
   so not the night-5 class; not serious. New tonight (the Other box is night 7 chat 3's).
2. MAJOR a11y: sheet errors aren't announced. renderSheet swaps innerHTML; only 3 of 15 `.err` have role=alert
   (e.g. "Give it a name.", alcohol and macro checks, water amount errors, servings errors).
3. MINOR accuracy: a "Use N cal" estimate for a typed drink is badged EXACT (addManual sets exact: !sb).
4. MINOR correctness: between 0 and 4 AM only the sheets offer Yesterday; one-tap drinks, water and One tap/Recent meals land on
   the new day, and a 12:01 AM coffee flags the new day "caffeine after cutoff".
5. MINOR offline: navigator.storage.persist() is asked once ever and never checked again.
6. MINOR usability: in a multi-meal Supper Board paste, a v≠1 payload is dropped with no meal name.
7. MINOR ui: Fuel Facts rounds grams to whole numbers while rows and the sheet show one decimal.
8. MINOR ui/a11y: at 200% text the SVG icons on the add buttons stay 1× size.
9. MINOR code/docs: CLAUDE.md line count stale (4,892 lines); restore's "N entries couldn't be read" also counts whole malformed days.

Other: every read uses Opus with max_tokens 16000; a cheaper model or effort 'low' for text-only reads is worth a measured A/B.

## Checked and solid
Malformed and hostile backups, delete/undo, edit/undo, "1 1/2", offline queue, 401/529 handling, midnight rollover,
late-night sheet defaults, 730 days × 8 entries performance (reload 270 ms), tap targets, labels, contrast, 320 px/200% text,
dark mode, SW network-first, CSP, key not in backups by default.

## Before the review (chat 5, rehearsal)
Found and fixed a serious bug new tonight: a copy that hadn't re-read the log could drop another copy's waiting photo or
description (stuck "pending", photo lost). Fixed in 6c7ad0b with tests/night7.js (6 checks fail on the old code).
