# Fuel Log nightly improvement loop

Started 2026-12-15 at the user's request. Runs every night at 12:47 AM Central (scheduled task firing into the coordinator session).

## Each night (coordinator)
1. Read this file, the rubric (docs/review-rubric.md) and CLAUDE.md.
2. Run the roadmap below (each entry names its findings, model, effort and checks): one builder chat at a time (create_session on porkupine0/fuel-log, branch claude/serene-galileo-ki1frm as source_revision and outcome_branch, the model and effort the advisor chose). Chats that only produce data/audits may run in parallel. Each builder prompt is standalone and ends with: "send_message to @parent with a short report once pushed." Set a long send_later fallback; don't poll.
3. After the last builder: pull, run `node tests/smoke.js`, check 390 px yourself.
4. Independent review: a fresh chat on porkupine0/fuel-log at the branch (Opus, high effort), prompt = docs/review-prompt.md verbatim. It changes no app code and sends its report to @parent. Save the full report as docs/nightly/review-YYYY-MM-DD.md.
5. Deploy rule (the user chose automatic): if all tests pass and the review finds no *new* serious bug, fast-forward main and gh-pages to the branch. A new serious bug = one present in tonight's code but not on live main (check with `git show origin/main:index.html`). Serious bugs already live are not a reason to hold back fixes. Otherwise don't deploy; the roadmap fixes it first.
5b. Coordinator fixes: the coordinator may fix a serious finding itself only if the fix is small, has a test that fails before and passes after, and is noted in the score line. Builders do everything else.
6. Recompute overall yourself from the category scores and the rubric weights (don't trust the reviewer's arithmetic), append the score line below, ask the advisor for the next night's roadmap (tasks, model, effort, order) and write it under "Roadmap".
7. Stop rule: overall ≥ 9.1 with no category below 8.0 and no open serious bug → delete the scheduled task and tell the user. No night cap (user's choice).
8. Leave the user a short morning summary.

## Score log
(one line per night, from the reviewer's SCORES line; full reviews in docs/nightly/)

2026-12-15 baseline overall=6.6 accuracy=6 bugs=5 data=6 usability=7 ui=8 a11y=6 offline=8 privacy=8 claude=8 perf=9 tests=4 code=7 | serious=3 major=5 minor=9 | real-Claude accuracy not tested (no key)
2026-12-15 night1 overall=7.2 accuracy=9 bugs=6 data=5 usability=8 ui=8 a11y=5 offline=8 privacy=8 claude=8 perf=9 tests=7 code=7 | serious=2 major=3 minor=8 | deployed (both serious pre-existing on live) | real-Claude mean kcal error ~1.2%
2026-12-15 night2 (run early at the user's request) overall=7.7 accuracy=8.5 bugs=7 data=7 usability=8 ui=8 a11y=8.5 offline=8 privacy=5 claude=8.5 perf=9 tests=8 code=8 | serious=1 major=5 minor=12 | serious XSS pre-existing, fixed by coordinator (84f0d8c) before deploy | deployed
2026-12-15 night3 (run early at the user's request) overall=8.1 accuracy=8.5 bugs=7 data=8 usability=8 ui=8 a11y=8.5 offline=8.5 privacy=8.5 claude=9 perf=9 tests=8.5 code=8 | serious=1 major=2 minor=12 | serious #1 (water units) pre-existing on main | deployed

## Roadmap for the next night
Night 4 (2026-12-16 12:47 AM Central, or earlier if the user asks). Findings refer to docs/nightly/review-2026-12-15-night3.md. One chat at a time, in order; after each, rerun its checks and the full suite yourself before the next. Theme: each night the reviewer finds a new serious bug in a new area and bugs is the only category under 8, so fix classes of bug, not instances.

Every builder prompt includes: git pull first; read the listed findings and reproduce each before fixing (a new test must fail on the old code); find code by function name (line numbers shift); new regression tests in your own tests/ file (or extend the named one); run the full suite (CLAUDE.md command, long timeout), all must pass; keep lines ≤ 200 characters; no process comments ("night N review #x") in code; don't edit docs/NIGHTLY.md or docs/nightly/; never push main or gh-pages; branch claude/serene-galileo-ki1frm (source_revision and outcome_branch); if a push is rejected, pull (merge), rerun, push; when done, push and send_message a short report to @parent.

| # | Chat | Model, effort | Findings | Coordinator checks after |
|---|---|---|---|---|
| 1 | Units and amounts | Opus, high | #1, #4, Cola from #10. Audit every parseAmount caller for the unit it assumes; add a unit-aware wrapper (existing callers keep working). Water converts oz / fl oz / ml / L / cups to ml and rejects weights; servings fields reject units; label servings capped (~20) with a confirm; "k" only for calories. Test every field × every unit in tests/amounts.js. | The reviewer's six water inputs in both oz and ml settings log the right ml. |
| 2 | Nothing removed before its replacement is saved | Opus, high | #2, #3, #7, #8, #13, #9. Audit every removeEntry, queue shift/splice and delete call site. Tests make the second IndexedDB write fail and check the entry survives a reload. | #2 and #3 reproductions pass. |
| 3 | Polish and docs | Sonnet, high | USER REQUEST (2026-12-15, screenshot): the Supper Board review sheet sends a meal to its plan day (e.g. "This one goes on Sat, Dec 12" / "Add to Sat, Dec 12") with no way to log it today. When the payload's date isn't today, show day chips "Today" and the plan day (plan day selected, as the contract says); the Add button and note follow the choice; manual-numbers path too; test it. #5 (make tests/polish.js's toast check fail on current code first: it passed while the toast covered the title), #6, #10 "not sent" wording, #11, #12, #14, and a "taking longer than usual — it will keep trying in the background" message after ~30 s of a live read. | Screenshots at 320 px and 200% text. |
| 4 | Bug hunt before review | Opus, high | No list: hunt for "plausible input → wrong number logged, no warning" and "action → data gone, no Undo" across every input and flow. Fix small ones with tests; report the rest. | Full suite; spot-check two of its findings. |

Then the reviewer (docs/review-prompt.md).

Deferred (with reason): CSP and self-hosting Firebase: wait until the user has tried the inbox on their phone. Unmarking a Supper Board id when its entry is deleted: changes the handoff contract in both repos; only if the user asks. Shared origin: every app on porkupine0.github.io (Supper Board keeps a key in localStorage there too) can read Fuel Log's stored key; the structural fix is a separate domain, the user's decision; raise it when the score nears 9.

## History

- Night 1 (2026-12-15): 5 builders (typed amounts; saved numbers and rounding; dates and data safety; accessibility; tests, sodium, docs). Review 7.2 (from 6.6), accuracy 9 with real Claude (~1.2% mean kcal error on well-known foods; photo accuracy unmeasured). Deployed: both serious findings were pre-existing on live. Carryovers into night 2: "I ate half" caption gap, Isopure sodium, rem fonts, baseline #17; baseline #15 (self-hosting) partly — fonts in night 2, Firebase deferred.
- Night 2 (2026-12-15, run early at the user's request): 5 builders (startup and settings safety; restore/paste/water/first run; zoom and text size; small fixes incl. bundled fonts and sodium; long lines). Review 7.7. The reviewer found a pre-existing stored XSS via restored backups (confidence class); the coordinator fixed it (84f0d8c, tests/xss.js) before deploying. Deployed.
- Night 3 (2026-12-15, run early at the user's request): 4 builders (restore and injection hardening; retries and New version bar; targets/workout double count, Supper Board queue, wording; UI polish). Review 8.1. Serious #1 (water "Other" ignores typed units) pre-existing on main. Deployed (004b27c). Coordinator checked: the helper's outside-workout factors key off the Workout-day setting (settings.train.on), not today's checkbox.
