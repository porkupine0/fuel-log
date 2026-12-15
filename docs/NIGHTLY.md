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
Night 3 (2026-12-16 12:47 AM Central, or earlier if the user asks). Findings refer to docs/nightly/review-2026-12-15-night2.md. One chat at a time, in order; after each, rerun its checks and the full suite yourself before the next.

Every builder prompt includes: git pull first; read the listed findings and reproduce each before fixing; find code by function name (line numbers shift); new regression tests in your own tests/ file (or extend the named one); run the full suite (CLAUDE.md command, long timeout), all must pass; keep lines ≤ 200 characters; don't edit docs/NIGHTLY.md or docs/nightly/; never push main or gh-pages; branch claude/serene-galileo-ki1frm (source_revision and outcome_branch); if a push is rejected, pull (merge), rerun, push; when done, push and send_message a short report to @parent.

| # | Chat | Model, effort | Findings | Coordinator checks after |
|---|---|---|---|---|
| 1 | Restore and injection hardening | Opus, high | Audit every ${…} in HTML templates, attribute positions first (class, data-*, style, href): anything not a number, formatted output, whitelisted enum, or esc()'d gets escaped or whitelisted. #2 validate saved meals (string id/title; items normalised like entry items) and foods (object, string name, numeric NUTR) on restore AND on load (self-repair), sumItems tolerates non-arrays, never drop a valid saved meal. #4 restore dedups ids across all days. #12 clamp NUTR, ml, std to ≥ 0 and a sane max. Keep unknown fields (defence = escaping at render, not deleting data). Extend tests/xss.js: inject into every string field of entry, item, saved meal and food, then open every view and sheet. | saved:[{id:'x1',title:'Bad',items:5}] → Today and Settings work after reload; moved entry + re-restore → exactly 1 copy; restored kcal -500 doesn't make totals negative. |
| 2 | Retries and updates | Sonnet, high | #6 network error while navigator.onLine is true also schedules backoff; #14 a busy error in readNow waits qDelay before the queue retries; #15 sw.js page() falls back to the cached copy on non-OK responses, bump cache to v4; "New version: tap to reload" bar for long-open Home Screen apps (never auto-reload; never while a sheet is open or an edit is in progress). | route.abort('internetdisconnected') → read retries on its own; one 529 → ≤ 2 calls in the first 30 s. |
| 3 | Targets, Supper Board queue, wording | Sonnet, high | #5 with Workout day on, the helper's activity choices mean activity outside planned workouts (one explaining line); saved targets change only when the user taps to use the new numbers. #3 banner "Not now" hides the banner for the session and keeps pasted meals. #17 one "Get set up" card on first run. #13 only "N% of" counts as partial ("2% milk" doesn't). #8 accept "1 / 2". #16 one cost line everywhere: about 2–3¢ a photo, about 1¢ a description. Include-my-key checkbox warns the key goes on the clipboard. | Helper numbers for one test profile with Workout day on vs off; #3 reproduction passes. |
| 4 | UI polish | Sonnet, medium | #7 "PROTEIN" doesn't split at 320 px; #9 no repeated volume in item lines; #10 round chart gridline values; #11 at 200% text stack Time/Day and keep the toast clear of the sheet title. | zoom.js and a11y.js pass; screenshots at 320 px and 200% text. |

Then the reviewer (docs/review-prompt.md).

Deferred (with reason): CSP and self-hosting Firebase: wait until the user has tried the inbox on their phone. Unmarking a Supper Board id when its entry is deleted: changes the handoff contract in both repos; only if the user asks. Shared origin: every app on porkupine0.github.io (Supper Board keeps a key in localStorage there too) can read Fuel Log's stored key; the structural fix is a separate domain, the user's decision; raise it when the score nears 9.

## History

- Night 1 (2026-12-15): 5 builders (typed amounts; saved numbers and rounding; dates and data safety; accessibility; tests, sodium, docs). Review 7.2 (from 6.6), accuracy 9 with real Claude (~1.2% mean kcal error on well-known foods; photo accuracy unmeasured). Deployed: both serious findings were pre-existing on live. Carryovers into night 2: "I ate half" caption gap, Isopure sodium, rem fonts, baseline #17; baseline #15 (self-hosting) partly — fonts in night 2, Firebase deferred.
- Night 2 (2026-12-15, run early at the user's request): 5 builders (startup and settings safety; restore/paste/water/first run; zoom and text size; small fixes incl. bundled fonts and sodium; long lines). Review 7.7. The reviewer found a pre-existing stored XSS via restored backups (confidence class); the coordinator fixed it (84f0d8c, tests/xss.js) before deploying. Deployed.
