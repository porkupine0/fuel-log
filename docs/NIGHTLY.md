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
2026-12-15 night4 (run at the user's 12:05 PM reminder) overall=8.5 accuracy=9 bugs=8 data=9 usability=8 ui=9 a11y=8 offline=8 privacy=8 claude=9 perf=9 tests=9 code=8 | serious=0 major=2 minor=9 | deployed

## Roadmap for the next night
Night 5 (2026-12-16 12:47 AM Central). Findings #N refer to docs/nightly/review-2026-12-15-night4.md; A–E are the night-4 bug hunt's unfixed items listed at the end of that file. One chat at a time, in order; after each, rerun its checks and the full suite yourself before the next. Stop-rule math: raising every category now at 8 to 9 only reaches 9.0, so nothing may stay at 8 (privacy included) and accuracy or data must go above 9.

Every builder prompt includes: git pull first; read the listed findings and reproduce each before fixing (a new test must fail on the old code); find code by function name (line numbers shift); new regression tests in your own tests/ file (or extend the named one); run the full suite (CLAUDE.md command, long timeout), all must pass; keep lines ≤ 200 characters; no process comments in code; don't edit docs/NIGHTLY.md or docs/nightly/; never push main or gh-pages; branch claude/serene-galileo-ki1frm (source_revision and outcome_branch); if a push is rejected, pull (merge), rerun, push; when done, push and send_message a short report to @parent.

Coordinator rule: when a builder's report names a trade-off or something cut off/left out, resolve it (fix, or add it to the next chat) before the reviewer runs. (Night 4's toast clamp was flagged by builder 3 and shipped anyway; it became MAJOR #2.)

| # | Chat | Model, effort | Findings | Coordinator checks after |
|---|---|---|---|---|
| 1 | Claude never changes what wasn't asked | Opus, high | #1, #8. Audit every place a Claude reply replaces stored items (fixMeal, describe/redo, label reads, queue results). Send every ITEM field; items the reply didn't change stay identical (deep-equal) and keep exact per item; labels: 0 caffeine unless printed or a known caffeinated product, and estimated fields marked. | Mocked "Fix it" adding a cookie leaves every other item deep-equal (incl. a custom 300 mg cold brew). |
| 2 | Day, time and meal agree everywhere | Opus, high | A (00:00–4:00: Today/Yesterday chips in photo, describe and manual sheets), B (meal chip moves Time for new earlier-day entries, the phMeal rule), C (one-tap, Recent, "Add it again" on an earlier day use that meal's usual time and the viewed day), #6 (waiting pasted Supper Board meals persist in kv; dropped on add/discard), #7 (Workout card off for NEW installs only; never flip an existing user's saved setting). | Clock at 00:35 offers Yesterday; a pasted meal survives a reload; existing settings keep train.on. |
| 3 | Messages, restore edges, cleanup | Sonnet, high | #2: remove the 2-line clamp; the toast grows (max-height + scroll as cap), holds on focus/hover, lasts longer for long text; test EVERY toast( string at 320 px/100% and 390 px/200%: fully visible, clear of the sheet title and ✕. #3 (string ids on restore and on load), #4 (caps ~10,000 kcal / 1,000 g, README matches), #5 (question unit-less < ~2 oz; gal/qt/pt), #10 (dead code), #11 (protein from goal weight or capped at ~2.2 g/kg of a BMI-25 reference), D (item editor: make "for 1×" unmistakable or let typed numbers mean the chosen size), E (portion text mentions the protein add-on). | Latte caffeine-cutoff toast fully readable at 320 px; a restored numeric-id entry opens and deletes. |
| 4 | Content-Security-Policy (one commit) | Opus, high | #9. Derive every host from the code (Anthropic, Firebase, gstatic, fonts are self-hosted); keep connect-src, img-src (blob: data:), frame-src, form-action, base-uri tight; script-src as narrow as the inline code allows. Show any securitypolicyviolation in the app (toast) and make the test hooks fail on one. Exercise Firebase sign-in/inbox flows against fbmock. | Full suite with zero violations, including the Firebase flows. Tell the user to recheck inbox sign-in on the phone. |
| 5 | Bug hunt (standing last chat every night) | Opus, high | Same prompt as night 4: real-life days first, then "plausible input → wrong number, no warning" and "action → data gone, no Undo". Fix small ones with tests/hunt.js; report the rest. | Full suite; spot-check two of its findings. |

Then the reviewer (docs/review-prompt.md).

Deferred (with reason): self-hosting Firebase: wait until the user has tried the inbox on their phone. Unmarking a Supper Board id when its entry is deleted: changes the handoff contract in both repos; only if the user asks. Shared origin: every app on porkupine0.github.io (Supper Board keeps a key in localStorage there too) can read Fuel Log's stored key; the structural fix is a separate domain, the user's decision (raised with the user 2026-12-15).

## History

- Night 1 (2026-12-15): 5 builders (typed amounts; saved numbers and rounding; dates and data safety; accessibility; tests, sodium, docs). Review 7.2 (from 6.6), accuracy 9 with real Claude (~1.2% mean kcal error on well-known foods; photo accuracy unmeasured). Deployed: both serious findings were pre-existing on live. Carryovers into night 2: "I ate half" caption gap, Isopure sodium, rem fonts, baseline #17; baseline #15 (self-hosting) partly — fonts in night 2, Firebase deferred.
- Night 2 (2026-12-15, run early at the user's request): 5 builders (startup and settings safety; restore/paste/water/first run; zoom and text size; small fixes incl. bundled fonts and sodium; long lines). Review 7.7. The reviewer found a pre-existing stored XSS via restored backups (confidence class); the coordinator fixed it (84f0d8c, tests/xss.js) before deploying. Deployed.
- Night 3 (2026-12-15, run early at the user's request): 4 builders (restore and injection hardening; retries and New version bar; targets/workout double count, Supper Board queue, wording; UI polish). Review 8.1. Serious #1 (water "Other" ignores typed units) pre-existing on main. Deployed (004b27c). Coordinator checked: the helper's outside-workout factors key off the Workout-day setting (settings.train.on), not today's checkbox.
- Night 4 (2026-12-15, at the user's 12:05 PM reminder): 4 builders (units and amounts; nothing removed before its replacement is saved; polish plus the user's iPhone reports: Today chip for Supper Board plan days, "½ serving (recipe makes 8)" wording, date/time inputs fit; bug hunt from real-life scenarios). Review 8.5, no serious bug. Deployed.
