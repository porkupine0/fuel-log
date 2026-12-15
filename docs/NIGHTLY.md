# Fuel Log nightly improvement loop

Started 2026-12-15 at the user's request. Runs every night at 12:47 AM Central (scheduled task firing into the coordinator session).

## Each night (coordinator)
1. Read this file, the rubric (docs/review-rubric.md) and CLAUDE.md.
2. Run the roadmap below (each entry names its findings, model, effort and checks): one builder chat at a time (create_session on porkupine0/fuel-log, branch claude/serene-galileo-ki1frm as source_revision and outcome_branch, the model and effort the advisor chose). Chats that only produce data/audits may run in parallel. Each builder prompt is standalone and ends with: "send_message to @parent with a short report once pushed." Set a long send_later fallback; don't poll.
3. After the last builder: pull, run `node tests/smoke.js`, check 390 px yourself.
4. Independent review: a fresh chat on porkupine0/fuel-log at the branch (Opus, high effort), prompt = docs/review-prompt.md verbatim. It changes no app code and sends its report to @parent. Save the full report as docs/nightly/review-YYYY-MM-DD.md.
5. Deploy rule (the user chose automatic): if all tests pass and the review finds no *new* serious bug, fast-forward main and gh-pages to the branch. A new serious bug = a serious finding not in the previous review's serious list (a regression). Serious bugs already listed last time are already live, so a partial fix still deploys. Otherwise don't deploy; the roadmap fixes it first.
6. Append the score line below, ask the advisor for the next night's roadmap (tasks, model, effort, order) and write it under "Roadmap".
7. Stop rule: overall ≥ 9.1 with no category below 8.0 and no open serious bug → delete the scheduled task and tell the user. No night cap (user's choice).
8. Leave the user a short morning summary.

## Score log
(one line per night, from the reviewer's SCORES line; full reviews in docs/nightly/)

2026-12-15 baseline overall=6.6 accuracy=6 bugs=5 data=6 usability=7 ui=8 a11y=6 offline=8 privacy=8 claude=8 perf=9 tests=4 code=7 | serious=3 major=5 minor=9 | real-Claude accuracy not tested (no key)
2026-12-15 night1 overall=7.2 accuracy=9 bugs=6 data=5 usability=8 ui=8 a11y=5 offline=8 privacy=8 claude=8 perf=9 tests=7 code=7 | serious=2 major=3 minor=8 | deployed (both serious pre-existing on live) | real-Claude mean kcal error ~1.2%

## Roadmap for the next night
Night 1 (2026-12-15 12:47 AM Central). Findings refer to docs/nightly/review-2026-12-15-baseline.md. One chat at a time, in order; after each, rerun its checks and the full test suite yourself before starting the next.

Every builder prompt includes: read the listed findings in the review file and reproduce each bug before fixing it; find code by function name (line numbers shift between chats); put new regression tests in your own tests/ file and run the full suite (all must pass); keep new lines under ~200 characters; don't edit docs/NIGHTLY.md or docs/nightly/; never push main or gh-pages; work on branch claude/serene-galileo-ki1frm (source_revision and outcome_branch); when done, push and send_message a short report to @parent.

| # | Chat | Model, effort | Findings | Coordinator checks after |
|---|---|---|---|---|
| 1 | Typed amounts | Sonnet, high | #1 one parseAmount() ("1/2", "1 1/2", "½", "1,5"; invalid → error) everywhere user text is read; #5 add-on calories (+4 kcal per g add-on protein, labelled "about"). Also add tests/run-all.js running every tests/*.js and change CLAUDE.md's test command to it. | "1/2" in label servings, Supper Board servings, manual Calories and water Other gives 0.5 or an error, never 12; run-all passes. |
| 2 | Saved numbers and rounding | Sonnet, high | #2 applyMine uses saved numbers only when the portion matches and never overwrites Claude-scaled numbers; #10 cleanItem keeps 1 decimal grams and exact kcal, rounds only for display. | "2 bananas" after correcting one banana ≈ 210 cal; 4 servings × 0.5 g fat = 2 g. |
| 3 | Dates and data safety | Opus, high | #3 date guard in saveEdit and photoTime; #6 normalise restored entries; #4 roll over at midnight only if the user was viewing today; #9 bedtime–4 AM caffeine counts as late; #12 save failures toast every time (rate-limited); #13 backup/copy toasts warn when photos are still waiting; plus a repair on load that moves entries with an invalid day key or missing time to a valid date, never dropping them. | Each reviewer reproduction now passes; a malformed backup restores openable, deletable entries; existing entries unchanged. |
| 4 | Accessibility | Sonnet, medium | #7 44 px targets, inert background + focus trapped in open sheets, tabs either correct ARIA tabs or plain buttons with aria-current; #14 toast doesn't cover sheet buttons. Not the rem/Dynamic Type change (night 2). | Screenshots at 390 and 320 px, no overflow. |
| 5 | Tests, sodium, docs | Sonnet, medium | #8 tests for what tonight didn't touch (totals/servings math, water from drinks, standard drinks, built-in numbers, stats, edit/delete/undo, photo/label/describe with Claude mocked); #11 sodium for cottage cheese and Isopure in STD_FOODS and, on load, only for saved one-tap items with those std ids that lack sodium (never overwrite a user value); #16 cost wording; #15 README note on gstatic/Google Fonts. | run-all passes. |

Then the reviewer (docs/review-prompt.md).

Queued for night 2: rem fonts + iOS Dynamic Type (#7), self-host fonts and Firebase or pin with integrity (#15), long lines (#17), plus the night-1 review's findings.

## History
