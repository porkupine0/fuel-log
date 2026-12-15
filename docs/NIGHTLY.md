# Fuel Log nightly improvement loop

Started 2026-12-15 at the user's request. Runs every night at 12:47 AM Central (scheduled task firing into the coordinator session).

## Each night (coordinator)
1. Read this file, the rubric (docs/review-rubric.md) and CLAUDE.md.
2. Run the roadmap below (each entry names its findings, model, effort and checks): one builder chat at a time (create_session on porkupine0/fuel-log, branch claude/serene-galileo-ki1frm as source_revision and outcome_branch, the model and effort the advisor chose). Chats that only produce data/audits may run in parallel. Each builder prompt is standalone and ends with: "send_message to @parent with a short report once pushed." Set a long send_later fallback; don't poll.
3. After the last builder: pull, run `node tests/smoke.js`, check 390 px yourself.
4. Independent review: a fresh chat on porkupine0/fuel-log at the branch (Opus, high effort), prompt = docs/review-prompt.md verbatim. It changes no app code and sends its report to @parent. Save the full report as docs/nightly/review-YYYY-MM-DD.md.
5. Deploy rule (the user chose automatic): if all tests pass and the review finds no *new* serious bug, fast-forward main and gh-pages to the branch. A new serious bug = one present in tonight's code but not on live main (check with `git show origin/main:index.html`). Serious bugs already live are not a reason to hold back fixes. Otherwise don't deploy; the roadmap fixes it first.
6. Recompute overall yourself from the category scores and the rubric weights (don't trust the reviewer's arithmetic), append the score line below, ask the advisor for the next night's roadmap (tasks, model, effort, order) and write it under "Roadmap".
7. Stop rule: overall ≥ 9.1 with no category below 8.0 and no open serious bug → delete the scheduled task and tell the user. No night cap (user's choice).
8. Leave the user a short morning summary.

## Score log
(one line per night, from the reviewer's SCORES line; full reviews in docs/nightly/)

2026-12-15 baseline overall=6.6 accuracy=6 bugs=5 data=6 usability=7 ui=8 a11y=6 offline=8 privacy=8 claude=8 perf=9 tests=4 code=7 | serious=3 major=5 minor=9 | real-Claude accuracy not tested (no key)
2026-12-15 night1 overall=7.2 accuracy=9 bugs=6 data=5 usability=8 ui=8 a11y=5 offline=8 privacy=8 claude=8 perf=9 tests=7 code=7 | serious=2 major=3 minor=8 | deployed (both serious pre-existing on live) | real-Claude mean kcal error ~1.2%
2026-12-15 night2 (run early at the user's request) overall=7.7 accuracy=8.5 bugs=7 data=7 usability=8 ui=8 a11y=8.5 offline=8 privacy=5 claude=8.5 perf=9 tests=8 code=8 | serious=1 major=5 minor=12 | serious XSS pre-existing, fixed by coordinator (84f0d8c) before deploy | deployed

## Roadmap for the next night
Night 2 (2026-12-16 12:47 AM Central). Findings refer to docs/nightly/review-2026-12-15-night1.md unless marked "baseline" (docs/nightly/review-2026-12-15-baseline.md). One chat at a time, in order; after each, rerun its checks and the full suite yourself before the next.

Every builder prompt includes: git pull first; read the listed findings in the review file(s) and reproduce each bug before fixing it; find code by function name (line numbers shift); put new regression tests in your own tests/ file and run the full suite (CLAUDE.md command, long timeout), all must pass; keep new lines under ~200 characters; don't edit docs/NIGHTLY.md or docs/nightly/; never push main or gh-pages; branch claude/serene-galileo-ki1frm (source_revision and outcome_branch); if a push is rejected, pull (merge), rerun, push; when done, push and send_message a short report to @parent.

| # | Chat | Model, effort | Findings | Coordinator checks after |
|---|---|---|---|---|
| 1 | Startup and settings safety | Opus, high | #1 retry loadAll (reset the cached DB connection, reopen, up to 3 tries); if it still fails go read-only: block writes at idbPut/idbDel so no save path can bypass it, and show a "Couldn't open your log. Reload" banner; #13 fix the misleading private-browsing toast. #2 per-field validation in mergeSettings, used at load and restore, so bad stored settings repair themselves on next open; render try/catch with a fallback view that still reaches Settings → Backup. | Inject one read failure for days and one for kv, log something, reopen normally: every original entry and one-tap item is still there. Restore {"settings":{"bedtime":null}} → app works after reload. Hand-crafted bad stored settings open normally. |
| 2 | Restore, paste, water, first run | Sonnet, high | #5 id-less restored entries get a stable id from hash(date+t+title) so restoring twice doesn't duplicate; non-array items → []; toast says how many couldn't be read. #4 either keep pasted meals in the queue for the session or rename the button "Close" (README must match). #8 Undo for "Remove last" water. #7 one-time "Set your targets" banner only if settings were never saved. | Each reviewer reproduction passes. |
| 3 | Zoom and text size | Sonnet, high | #3 200% zoom (195 px) layout + baseline #7 rem fonts / iOS Dynamic Type. Verify, don't assume: on iOS `font: -apple-system-body` defaults to ~17 px while Chromium ignores it, so make the base size match in both so the app looks the same as today at default text size. | Screenshots at 390 px look the same before/after; new 195 px test: no sideways scroll, all 4 tabs visible; a11y.js passes. |
| 4 | Small fixes | Sonnet, medium | #6 unit whitelist (k → reject or ×1000) + editor shows an error, not silent 0; #9 plural on label sheet; #11 trim names/portions at a word boundary with "…"; #10 sodium for provolone and Isopure from a searched label source, filled only where the user's saved item (including parts inside multi-item meals) has none; reconcile built-in Protein shake vs Premier carbs; night-1 carryover: "I ate half" caption flow must not let saved full-portion numbers win; backoff for busy/rate retries; #12 README test list, deploy line, measured 2–4 ¢ cost; self-host Google Fonts, add to sw.js, bump cache to v3. | Full suite passes; fonts look unchanged at 390 px. |
| 5 | Long lines | Sonnet, medium | baseline #17: split lines over 200 characters, STD_FOODS one item per line. No behaviour or text change. Last, because it touches lines everyone edits. | Diff is restructuring only; full suite passes. |

Then the reviewer (docs/review-prompt.md).

Deferred (with reason): CSP and self-hosting Firebase: a wrong connect-src or vendored SDK could silently break inbox sign-in, which neither the cloud nor the reviewer can test, and the user hasn't tried the inbox on a phone yet; do it after they confirm the inbox works. Unmarking a Supper Board id when its entry is deleted: changes the handoff contract in both repos; only if the user asks.

## History

- Night 1 (2026-12-15): 5 builders (typed amounts; saved numbers and rounding; dates and data safety; accessibility; tests, sodium, docs). Review 7.2 (from 6.6), accuracy 9 with real Claude (~1.2% mean kcal error on well-known foods; photo accuracy unmeasured). Deployed: both serious findings were pre-existing on live. Carryovers into night 2: "I ate half" caption gap, Isopure sodium, rem fonts, baseline #17; baseline #15 (self-hosting) partly — fonts in night 2, Firebase deferred.
