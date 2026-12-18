# Tests

Every test starts its own local web server and drives Chromium with Playwright; Claude (api.anthropic.com) is mocked. Needs Playwright with Chromium and python3.

Run them all from the repo root (fails if any file fails):

```
NODE_PATH=$(npm root -g) node tests/run-all.js
```

`run-all.js` runs every `tests/*.js` file, with `tests/_cspguard.js` loaded so a Content-Security-Policy violation on any page fails the file, and pins each browser's clock to local midday (set `FUELLOG_TEST_NOW=2026-12-16T00:35` to run at another moment). Files run three at a time, each with its own browser and port (`FUELLOG_TEST_PORT`), and each file's output prints in one piece when it ends; `FUELLOG_TEST_JOBS=1` runs them one after another. The last lines give the time each file took (about 2½ minutes in all three at a time).

Tests that need the app's own functions use `tests/_hook.js`: `hook('Object.assign(window, { S, render });\n')` returns a copy of `index.html` with that code at the end of the app script and the policy's sha256 recomputed for it (served with `ctx.route('**/index.html', …)`).

## What each file checks

- `tests/amounts.js` checks typed amounts (1/2, 1 1/2, ½, 1,5), the units every kind of box takes or refuses (water "Other" in both settings, servings, nutrients, Settings, the item editor) and the Supper Board add-on calories.
- `tests/a11y.js`: keyboard, focus and screen-reader checks (the photo and restore pickers are plain buttons that open the file chooser on tap, Enter and Space).
- `tests/axe.js`: axe-core on every tab and sheet at 390 px, light and dark, plus the Not saved banner, the backup reminder, the sheet for a
  read that failed and the Supper Board inbox sign-in with an error (fake Firebase); any violation fails. Uses the npm package axe-core (found next to Playwright, or installed once into the temp folder).
- `tests/zoom.js`: layout at 200% zoom and iOS Larger Text.
- `tests/announce.js`: every error in every sheet is in the sheet's live region, tied to its field (aria-describedby, aria-invalid) and focused on a failed action, said once per failure and not on a plain redraw; the add buttons' icons grow at 200% text.
- `tests/dates.js`: day boundaries, dates and times.
- `tests/numbers.js`: saved "your numbers" apply only to the same portion, and label amounts keep their decimals.
- `tests/fixes.js`: typed amounts with units and "k", editor number-field errors, "servings per container", long names cut at a word, standard-food sodium, "I ate half" with saved numbers, retry backoff, and the bundled fonts.
- `tests/core.js`: day totals and portion math, water from drinks, standard drinks, built-in numbers, Stats, edit/delete/Undo, the describe, photo and label flows and the offline queue (Claude mocked), and the standard-food sodium top-up.
- `tests/restore.js`: restoring entries without an id or with bad items (and the unreadable count), "Not now" on a pasted Supper Board meal, Undo on "Remove last" water, and the "Get set up" card.
- `tests/targets.js`: the target helper counts workouts once, saved targets change only on "Use these targets", the Supper Board banner's "Not now", "2% milk" vs "50% of the pizza", "1 / 2" amounts, one first-run card and one cost line.
- `tests/limits.js`: the limits table (restore caps and settings ranges come from it, the Supper Board maximum fits), 10,000,000 cal refused and 6,000 cal asked twice in Add food and the editor, label servings over 100 refused, the largest thing each screen logs surviving backup → restore and a reload deep-equal, no future time on Today from the editor, and no helper suggestion under 800 cal.
- `tests/logged-limits.js`: the limits on what an item logs (numbers × size): the editor's chips, Other box (⅛ to 1,000×) and Save, label servings,
  One tap, Recent, Repeat and Copy refuse over a max and ask once over a warn level (a "15" for "1.5" asks); entries over a limit restore and reload
  lowered to log the limit, then save unchanged; a seeded property run that everything the screens save stays under every max and round-trips through backup → restore
  deep-equal; and "Use N cal" for a typed drink marked estimated, not exact.
- `tests/restore-props.js`: seeded junk of every type in every field of a backup, mixed with entries made the way the app makes them: every restored entry opens, edits and deletes in the app, restoring twice adds nothing, valid entries come back exactly; odd ids already on the phone are repaired on open; the one-tap meal limit is reported.
- `tests/data-shapes.js`: every entry shape (meal, photo meal, drink, water, label, Supper Board, a quick add, an unread quick snap) and one-tap meal with
  each optional field in its `FIELDS` list left out, singly and in pairs, restored and stored: it loads with only missing fields filled in, and
  Save with no change, Copy to today, Add it again, Save as a one-tap meal and its tap, move to yesterday and Delete + Undo keep its fields and
  totals; restored and stored items log at most the caps (number × multiplier) while the most the screens can log is unchanged. A new optional
  field goes in `FIELDS`, with its default.
- `tests/hardening.js`: a malformed one-tap meal or remembered food (restored or already on the phone), re-restoring an entry that was moved to another day, and negative or huge restored numbers.
- `tests/xss.js`: a script payload in every text field of a restored entry, item, one-tap meal and remembered food (and in Claude's replies) never runs, in any view or sheet.
- `tests/night7.js`: the editor sub-line wording at every size ("½ of the item", "2 × the item", "1 cup × 2"), and with two copies open a read waiting in one copy's queue is never dropped by the other copy before that one has re-read the log.
- `tests/updates.js`: the "New version" bar for a deploy that changes only index.html (an unchanged page shows nothing, a changed one shows the bar, at most one look every 10 minutes, each look a HEAD request, nothing offline, no CSP violation) and `sw.js` sending that look to the network.
- `tests/retry.js`: a network error or a busy Claude (529) while online retries the saved read on its own, after a wait and not in a burst; `sw.js` falling back to the saved page on a 404/500; and the "New version" bar.
- `tests/safety.js`: nothing is removed before what replaces it is saved: "Describe it instead" (by hand and with Claude) and its Undo, Undo on removing a waiting photo, Supper Board "Enter the numbers" (✕ and Esc keep the meal, the next one opens), a failed save while moving an entry to another day, Undo after an edit, restore while read-only, and a photo read with a key that didn't work.
- `tests/tabs.js`: two copies open in one browser: entries added in both are kept and shown in both, a delete holds against a copy that hadn't seen it, an open sheet isn't redrawn (it catches up when closed), settings, one-tap meals, remembered foods and Supper Board ids from both are kept, Undo after the other copy saved, a 366-day restore followed at once by a reload keeps every day, and a waiting description is sent to Claude once.
- `tests/csp.js`: the Content-Security-Policy is first in the page and allows exactly the hosts the code uses; `script-src` allows the one inline script by its sha256 hash, with no `'unsafe-inline'` (`node tools/csp-hash.js --check` passes on `index.html` and fails on a copy with one character changed; the browser refuses a script whose hash is stale); no inline `on…=` handlers, `javascript:` URLs or `eval`; Claude reads, photos, the Firebase inbox, downloads, fonts and the service worker run with no violation; a blocked request shows its message once and is caught. `tests/_cspguard.js` (loaded by `run-all.js` and `smoke.js`) fails any test file whose pages hit a violation.
- `tests/startup.js`: a failed or repeatedly failing storage read at startup (nothing lost, read-only when it keeps failing), bad stored or restored settings, and the fallback screen with its backup button.
- `tests/toasts.js`: every literal toast message in the code, plus the error and restore messages built at run time, shown through the real toast at 320 px, 390 px with 200% text and 320 px with 200% text, with and without a sheet open: fully visible, on screen, clear of the sheet title and ✕; how long it stays; and that it waits while hovered or focused.
- `tests/restore-ids-caps.js`: numeric restored ids, the per-item caps, water in oz (tiny amounts, gal/qt/pt), the helper's protein weight, the editor's "Logs" line and the Supper Board add-on portion text.
- `tests/supper-board-days.js`: Supper Board "Today" vs plan day chips, the portion wording, date/time boxes inside their sheet or card at 320, 390 and 430 px and 200% text, "not sent" numbers, the hand-typed drink, the CSV formula guard and the slow-read queue move.
- `tests/claude.js`: "Fix it" leaves untouched items deep-equal (all fields, exact flags, unrounded numbers) when adding, changing or dropping one; label reads store 0 caffeine unless printed or known, and mark estimated fields (live and queued reads).
- `tests/drinks-late.js`: a typed alcoholic drink (% ABV, standard drinks, nothing toward water), "33 cl", the late-night Yesterday · Snack · 11:59 PM default on every sheet and quick snap, and the One tap edge hint at 320 px.
- `tests/late-night-adds.js`: with the clock at 12:01 and 3:59 AM (4:01 AM as the control), every one-tap add (water buttons, Other water, drinks, One tap and standard foods, Recent, Copy to today, Add it again, the coach's snack ideas) goes on yesterday at 11:59 PM with a toast naming yesterday, with Today and Undo; Repeat isn't offered then; a second-tap ask still works; no late-caffeine flag on the new day; storage persistence asked on every start and shown on the Backup card; a Supper Board paste names each meal it couldn't add.
- `tests/days.js`: after midnight a late dinner goes on yesterday (photo, describe and numbers sheets), "Check it over" on an earlier day moves the time with the meal, One tap and Recent on an earlier day, a pasted meal kept with "Not now" after a reload, and the Workout card off for a new install only.
- `tests/amounts-confirm.js`: the editor's Other amount (¾, 2 1/2, 3, the 1,000× cap), Supper Board meals over 5,000 cal ask once (Add and Claude's estimate), Supper Board numbers over the cap called wrong, typed calories vs protein, carbs, fat and alcohol (a 16 oz 7% beer at 250 cal doesn't ask), "Use N cal", one confirm listing every reason, typed drink kinds ("Water, 1.5 L" counts 1,500 ml), water reminders outside 1–6 hours and a caffeine limit of 0 refused.
- `tests/hunt.js`: earlier-day entries at their meal's usual time, water shown as typed or tapped, tiny unit-less amounts and water goals in the ml setting, CSV decimals, Undo after closing a read or photo, Stop, Supper Board Discard, removing a one-tap meal or your numbers, the waiting-reads banner, a deleted Supper Board meal pasted again, the caffeine cutoff warning on typed and checked-over drinks, the day named when a late-night meal goes on yesterday, Undo for remembered numbers and helper targets, a half-hour caffeine cutoff, and a cutoff over 16 hours refused; a typed alcoholic drink with no calories or over 20 standard drinks asking first, the editor's volume changing standard drinks, snack ideas held to the item limits, and Undo on an offline "Describe it instead".
- `tests/smoke.js`: a Playwright check of the Supper Board paste flow and the inbox at 390 px (`node tests/smoke.js`; needs Playwright with Chromium and python3).
- `tests/fbmock.js`: a small fake of the Firebase modules that `smoke.js` serves in place of the real ones.
- `tests/display.js`: Stats y-axis labels sit fully inside the chart at 320 and 390 px; the Today row shows grams to one decimal like the entry sheet; the editor sub-line for an item with no portion reads "½ of the item"; Fuel Facts is true with only water logged; and a drink label's omitted fiber, fat and protein are not marked estimated.
- `tests/night8.js`: between midnight and 4 AM a Supper Board meal sent for today offers Today and Yesterday (Yesterday chosen, at dinner's usual time),
  and 4:00 AM exactly is daytime; a label put on yesterday says so; a late quick snap's toast has Today and Undo; in a sheet, Copy to today and Add it
  again over a limit speak in the sheet's live region, tied to the button, instead of a toast (One tap off a sheet still asks by toast).
- `tests/night9.js`: a failed save is never left looking done (the warning comes back after an "Added" toast, a Not saved banner on every tab
  until Try again stores it, a storage open with no answer fails after 10 s); a repeat sheet error on the focused field is spoken; editing an entry
  without touching its day or time keeps both (after a flight west, on a fall-back night); a Supper Board paste with a byte-order mark; flags kept
  whole without Intl.Segmenter; a page whose script never starts says so after 12 s.
- `tests/night10.js`: with Quick snap on, a typed description is read while you wait (a vague one gets its question; offline it waits in
  the log and is read later), a fraction in a Settings daily target is refused, "Quick add" names only Quick add calories, the Not saved banner
  is a labelled region, an entry or the targets saved unchanged store nothing new (a 2,000 ml goal shown as 68 oz stays 2,000 ml), and the README
  and docs/behavior.md quote the self-check message and save timeout the code uses.
- `tests/save-failures.js`: every write path (adds, edit, delete, Undo, move, copy, water, One tap, restore, Supper Board paste, inbox and
  "Not now", settings, targets, the API key, one-tap meals, remembered foods, queued photos) with storage that throws and with storage that hangs
  (given up after 15 s): the last toast is the warning, the Not saved banner is up, nothing stored changes, and after Try again a reload shows
  what the screen did; two saves of one day or saved value where one fails keep both changes, with the banner up until both are stored.
- `tests/read-failures.js`: a queued photo or description whose read fails for good (declined, wrong shape, 400, revoked key, a network
  filter's 403, a 403 for the key) says why on its placeholder, stays stored, and offers Try again, Enter the numbers myself and Remove with
  Undo; a read that works on Try again is logged once.
- `tests/offline.js`: after one visit the service worker opens the app with no network (./ and ./index.html, fonts, the Claude library), and
  descriptions saved offline in two copies are read one at a time, once each, oldest first, when the connection is back.
- `tests/self-check-and-ask.js`: plain water typed in Add food, described or read from a label logs as water and counts like the Water buttons
  (an older water drink counts as water too; "water" with calories stays a drink); an entry logged past any "tap again" question (alcohol, macros,
  limits, a fraction, One tap, Add it again, the editor, label servings) is never exact; a fraction in a nutrient box asks first; the photo sheet
  says when there is no key; Claude-read items whose calories and macros don't add up are flagged ("numbers off"), never exact, numbers kept;
  and a vague typed description may get one question with tap-able answers and "Just estimate", never twice, never for photos, labels or
  queued reads.
- `tests/faster-logging.js`: Add food's type-ahead (matches from the log and your numbers in Japanese, emoji and accented names, best first, no
  duplicates; the keyboard combobox; what a pick fills in and how exact it logs; the list in the page flow at 320 px with the keyboard up and at
  200% text), Quick add calories (limits, Undo, the late-night day, no "numbers off", Fuel Facts and Stats' macro averages) and the weekly recap
  on Stats (each day's own targets, best day, fewer than 3 days, last night's hours, dark mode at 320 px and 200%, speed with 2 years of data).
