# Fuel Log
Phone-first food log PWA. One file, index.html (~4,900 lines, none over 200 characters). Never read it whole: grep -n the function, then read ~40 lines (cut -c1-300 for long lines).
README.md says what the app does. docs/NIGHTLY.md is the improvement loop's roadmap and score log. docs/review-rubric.md is the fixed scoring rubric. docs/fuel-log-handoff.md is the contract with the Supper Board meal planner (porkupine0/meal-planner).

## Commands
- Tests: python3 -m http.server is started by the test itself; run `NODE_PATH=$(npm root -g) node tests/run-all.js`. All checks must pass. Chromium + Playwright are preinstalled; don't install Playwright.
- UI checks: Playwright at 390 px wide, serviceWorkers: 'block', against a local http.server. porkupine0.github.io is blocked from the cloud container, so never test the live site.
- Claude calls: tests mock api.anthropic.com. Real calls only for the reviewer's accuracy check, using the key in env var FUELLOG_CLAUDE_KEY if set (never print, log or commit it). Keep real calls under $1 a night.

## Branch, deploy
- Work on claude/serene-galileo-ki1frm. Never rewrite history.
- Only the coordinator session deploys: it fast-forwards main and gh-pages to the branch (`git push origin HEAD:main HEAD:gh-pages`) after all tests pass and the night's independent review finds no new serious bug. Builder and reviewer chats never push main or gh-pages.

## Rules that must hold
- The log lives only on the phone (IndexedDB). Never lose or rewrite a user's entries. New saved fields are optional and old data/backups must still load; restore merges, never replaces.
- Backups never include Firebase sign-in; the API key only when the user chooses.
- Bump the cache name in sw.js (fuellog-shell-vN) when sw.js or its cached file list changes. The page itself is network-first.
- The CSP allows the inline script by sha256 hash, not 'unsafe-inline'. After any edit to the script run `node tools/csp-hash.js` before committing;
  a stale hash blanks the live app. tests/csp.js (`--check`) is the guard. Tests that hook the script use tests/_hook.js, which re-hashes the copy.
- Restore and load never change a value the app's own screens can save (caps sit above every path).
- Never remove an entry, queued photo or waiting Supper Board meal until its replacement is saved.
- Escape all user and Claude text with esc() before putting it in HTML.
- Events: data-act buttons handled in the one delegated click switch.
- Supper Board payloads follow docs/fuel-log-handoff.md exactly.
- Update README.md for user-visible changes, honestly.
