# Fuel Log nightly improvement loop

Started 2026-12-15 at the user's request. Runs every night at 12:47 AM Central (scheduled task firing into the coordinator session).

## Each night (coordinator)
1. Read this file, the rubric (docs/review-rubric.md) and CLAUDE.md.
2. Run the roadmap below: one builder chat at a time (create_session on porkupine0/fuel-log, branch claude/serene-galileo-ki1frm as source_revision and outcome_branch, the model and effort the advisor chose). Chats that only produce data/audits may run in parallel. Each builder prompt is standalone and ends with: "send_message to @parent with a short report once pushed." Set a long send_later fallback; don't poll.
3. After the last builder: pull, run `node tests/smoke.js`, check 390 px yourself.
4. Independent review: a fresh chat (Opus, high effort, every night the same) given only the rubric and the repo, not this roadmap, docs/nightly/ or builder reports. It changes no app code and sends its report to @parent.
5. Deploy rule (the user chose automatic): if all tests pass and the review finds no new serious bug, fast-forward main and gh-pages to the branch. Otherwise don't deploy; the roadmap fixes it first.
6. Append the score line below, ask the advisor for the next night's roadmap (tasks, model, effort, order) and write it under "Roadmap".
7. Stop rule: overall ≥ 9.1 with no category below 8.0 and no open serious bug → delete the scheduled task and tell the user. No night cap (user's choice).
8. Leave the user a short morning summary.

## Score log
(one line per night, from the reviewer's SCORES line; full reviews in docs/nightly/)

2026-12-15 baseline overall=6.6 accuracy=6 bugs=5 data=6 usability=7 ui=8 a11y=6 offline=8 privacy=8 claude=8 perf=9 tests=4 code=7 | serious=3 major=5 minor=9 | real-Claude accuracy not tested (no key)

## Roadmap for the next night
(set by the advisor after the baseline review)

## History
