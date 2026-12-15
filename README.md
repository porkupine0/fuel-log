# Fuel Log

Snap a meal and get its calories, protein, carbs and fat. Log drinks and water, and see your days, weeks and months.

**Open it:** https://porkupine0.github.io/fuel-log/

## What it does

- **Snap a meal.** Take a photo (several foods are fine) and Claude reads it: a short description and the calories, protein, carbs and fat for each item. With quick snap on, the photo goes straight into today's log and is read in the background; tap the entry later to check it. With quick snap off, you check every photo before it's added.
- **Photos are deleted right away.** Each photo is shrunk on the phone, sent to Claude, and deleted as soon as the numbers come back. A photo taken with no connection waits on the phone until it's read. Photos never go into your Photos library.
- **Say what it is and how much you ate.** After you snap or pick a photo, Fuel Log shows it with a box to describe it or say how much you ate, quick buttons for all, ¾, ½ or ¼ of it, and the meal and time. Claude counts only what you ate. (Turn off "Ask about each photo" in Settings and snapped photos go straight in, with a caption box above the camera button instead.)
- **Nutrition labels.** Snap a label for exact numbers, then pick how many servings you had (or type it, like 1/2, 1 1/2 or ½). A servings box takes only a count: "30g" or "2 cups" is refused with a message, and more than 20 servings asks you to tap Add again. Label numbers keep their decimals (1.5 g fat stays 1.5 g, and 4 servings of 0.5 g is 2 g); photo estimates still round calories to the nearest 5.
- **Describe it, or type the numbers.** Describe a meal in words, or enter exact numbers yourself. Each number box takes its own unit or none (calories: 250, 250 cal or 1.5k; grams: 12 or 12 g; milligrams: 140 mg); "k" for thousands is only for calories, and a box with the wrong unit says so instead of guessing. The water goal in Settings takes ml, L, oz or cups the same way.
- **Drinks and water.** One-tap water sizes ("Remove last" has Undo) and common drinks. "Other" takes any amount: a plain number is in your oz or ml setting, and you can type the unit instead (500 ml, 1 L, 16 oz, 2 cups); a weight like 500 g is refused. The built-in Cola is a 12 oz can of Coca-Cola (140 calories). Coffee, tea, soda, juice, milk and energy drinks count toward your water by how much water is in them; alcohol doesn't. Alcohol is counted in US standard drinks. Caffeine has a daily total and a bedtime cutoff; caffeine late at night, up to 4 AM, counts as after the cutoff.
- **Should I eat this?** Ask whether something fits what's left today, how much of it to eat, which dishes on a menu are best (snap the menu), or for a snack idea that suits the time of day and your macros so far.
- **Paste from Supper Board.** In Supper Board, send a meal with the servings you ate; on Today, tap "Paste from Supper Board" (or paste the text into the box if the phone won't let Fuel Log read the clipboard). You check the name, meal, day and servings, and the totals are the recipe's per-serving numbers times what you ate. If the recipe has a protein add-on, it's a switch that starts off; turning it on adds its protein and about 4 calories per gram of it. A meal that arrives without numbers is estimated by Claude from its ingredients (you check the estimate), or you type the numbers if there's no API key. "Not now" on a pasted meal, or on the Today banner, keeps the meals for as long as the app stays open: the banner hides until you paste again or a new meal arrives, and comes back the next time you open the app if the meals are still in the inbox (a pasted meal exists nowhere else, so closing or reloading the app forgets it; paste it again from Supper Board). The same meal can't be logged twice. The text format is in [docs/fuel-log-handoff.md](docs/fuel-log-handoff.md).
- **Supper Board inbox (optional).** Sign in under Settings → Supper Board inbox with the same account as Supper Board, and meals you send from Supper Board show up for review when you open Fuel Log, with no copy and paste. "Not now" keeps a meal for later; it leaves the inbox once you add or discard it.
- **Quick add.** One-tap meals you've saved, recent foods, and "repeat yesterday's lunch."  **+ My standard foods** on Today adds a starter set (protein shakes, banana, cottage cheese, Mamba, English muffins) to One tap in one go.
- **It learns your numbers.** Correct an item once and Fuel Log uses your numbers the next time that same food in that same portion shows up. A different portion (2 bananas after you saved 1 medium) keeps Claude's own scaled numbers.
- **Stats.** Daily, weekly and monthly calories, macros, water, alcohol and caffeine, compared with the period before.
- **New version bar.** A Home Screen app can stay open for days. When a newer version of Fuel Log has been downloaded, a small "New version — Tap to reload" bar appears at the top. It never reloads by itself, hides while a sheet is open, and if you tap it while you're typing it asks you to finish first. Nothing you've logged is affected by reloading.
- **History.** Every day you've logged, and a search across everything you've eaten. All of it works offline. If Fuel Log is open on Today at midnight, it moves to the new day by itself (it stays put if you're looking at an earlier day).
- **Targets.** Daily targets (until you save your own, or add a Claude key, Today shows one "Get set up" card with buttons for the target helper and the optional key; "Not now" dismisses it for good), a target helper (from age, height, weight, activity and goal; with Workout day on, the activity choices mean activity outside your planned workouts, because workouts are added separately, and it never changes your saved targets until you tap "Use these targets"), an optional weekly calorie budget, and optional fiber, sugar and sodium.
- **Workout days.** A checkbox on Today adds extra calories and carbs on a day you work out. Set your usual workout days and it's checked for you; uncheck it on a day you skip.
- **Reminders.** Meal and water reminders added to your phone's Calendar.
- **Easier to tap.** Every button, tab and switch is at least 44 px tall. While a sheet is open, the page behind it is switched off and the keyboard stays inside the sheet. The Undo message moves to the top of the screen so it never covers a sheet's buttons. Text sizes are set in rem and the page takes its base size from iOS's body text style, so your iPhone's Larger Text setting should now make Fuel Log's text bigger or smaller (not yet confirmed on a real iPhone; other browsers follow the browser's font size). The layout also holds up at 200% zoom and on 320 px wide screens: the tabs, the "Left today" strip and the water buttons wrap instead of running off the screen, and no text is smaller than 12 px (chart labels are drawn at 12 px too).
- **Spreadsheets and backups.** Export every entry or daily totals as CSV. Save a backup file, or copy your log to the Home Screen app or another phone. Photos still waiting to be read aren't included, and Fuel Log says so when you back up. Restoring adds what's missing and never replaces what's already on the phone; an odd entry from an old backup (an unknown meal, no time, no day) is tidied up so it shows on a day you can open. An entry with no id is kept and given a stable one from its day, time and title, so restoring the same backup twice doesn't add it twice. An entry you moved to another day since the backup isn't added again either. Numbers in a restored entry, one-tap meal or remembered food that are below zero or absurdly large are set to 0 or capped, so they can't throw off a day's totals. A one-tap meal or remembered food that a backup got wrong is repaired (or, if it's unusable, left out) instead of breaking Today or Settings, and the app repairs one already on the phone when it opens. If some entries can't be read at all, the message after a restore says how many. "Include my API key" is off by default; if you turn it on, the key goes onto the clipboard or into the file in plain text, so only paste or keep it somewhere private (Settings says so next to the box).

## Setting it up

1. Open https://porkupine0.github.io/fuel-log/ in Safari.
2. Tap Share, then **Add to Home Screen**, and open Fuel Log from the Home Screen. (A Home Screen app keeps its own data, separate from Safari, and iPhone won't clear it.)
3. Add your Claude API key in **Settings**:
   1. Sign in at [console.anthropic.com](https://console.anthropic.com/settings/keys).
   2. Under Billing, add a payment method and a few dollars of credit. A monthly spend limit is a good idea.
   3. Under API keys, create a key and paste it into Fuel Log, then tap **Test it**.

### Supper Board inbox (optional)

1. Open Fuel Log **from the Home Screen** and sign in there: the Home Screen app keeps its own storage, separate from Safari, so signing in in Safari doesn't carry over.
2. Settings → **Supper Board inbox** → **Sign in**, then use the **same account you use in Supper Board** (Google, or email and password). The inbox belongs to that account, so a different one sees nothing.
3. That account must be on the list in Supper Board's Firestore rules (see "Family sync" in the [meal-planner README](https://github.com/porkupine0/meal-planner#family-sync-firebase)). Fuel Log uses the same Firebase project, so nothing else needs setting up; `porkupine0.github.io` is already an authorized domain.

In the Home Screen app, Google's sign-in window sometimes doesn't come back. Tap "Sign in on a full page", or use email and password (that works only if your Supper Board account has a password). Each phone signs in on its own: backups and copies never include the sign-in. Until you sign in, Fuel Log doesn't load Firebase at all.

Water, drinks, saved meals and typed numbers work without a key. Photos, labels, descriptions and the "Should I eat this?" answers need it.

**Cost:** you pay Anthropic for what you use, about 2–3¢ a photo, about 1¢ a description (measured; it varies with the photo and the model).

## Your data

Your log lives only on your phone, in the app's own storage. It isn't stored on a server. If the phone won't let Fuel Log save (private browsing, or no free space), it tells you each time, at most every 10 seconds. If the log can't be read when Fuel Log opens (iPhone sometimes drops the connection to its storage), it tries again a few times; if it still can't, it says "Couldn't open your log", offers Reload, and saves nothing until the log opens, so an empty screen can never overwrite what's stored. Settings that are missing or damaged (in storage or in a restored backup) fall back to their defaults one by one, and if a screen still fails to show, Fuel Log shows a plain screen with a Save a backup button instead of getting stuck. If you cleared the Day or Time while editing an entry, the entry keeps the day and time it had; an entry saved that way by an older version is moved back to a real day the next time Fuel Log opens.

If you turn on the Supper Board inbox and sign in, meals you send from Supper Board pass through the family's Supper Board database (Google Firebase, the same one Supper Board uses for family sync) on their way to Fuel Log, and are deleted from it once you log or discard them here. A meal you put off with "Not now" stays there until you do. Your log itself still stays only on your phone; nothing from Fuel Log is sent to Firebase. Firebase keeps its own sign-in on the phone; it isn't in backups. The API key stays on the phone too, and is left out of backups unless you choose to include it when moving to another phone. Save a backup now and then (Settings → Backup & move); Fuel Log reminds you after a week.

Fuel Log's fonts (Archivo and Libre Franklin) are bundled in the app (`fonts/`), so opening it makes no request to Google Fonts. Firebase code is loaded from gstatic.com only if you sign in to the Supper Board inbox.

## How it's built

One page, no build step:

- `index.html`: the whole app (HTML, CSS and JavaScript). The log is kept in IndexedDB on the phone.
- `sw.js`: offline support. Keeps the app, its icons, its fonts (`fonts/`) and the Claude library on the phone. Opens the saved copy of the page when the network is down, slow, or answers with an error.
- `fonts/`: Archivo and Libre Franklin as woff2 (Latin and Latin Extended), from Google Fonts, under the SIL Open Font License 1.1 (license texts with each font's copyright line: `fonts/OFL-Archivo.txt` and `fonts/OFL-LibreFranklin.txt`).
- `vendor/anthropic-sdk-0.131.0.js`: the official Anthropic TypeScript SDK, bundled for the browser with esbuild (MIT license in `vendor/anthropic-sdk-LICENSE.txt`). Loaded only when a photo or description is read.
- `node tests/run-all.js` runs every test file below and fails if any does. `tests/amounts.js` checks typed amounts (1/2, 1 1/2, ½, 1,5), the units every kind of box takes or refuses (water "Other" in both settings, servings, nutrients, Settings, the item editor) and the Supper Board add-on calories.
- `tests/a11y.js`: keyboard, focus and screen-reader checks. `tests/zoom.js`: layout at 200% zoom and iOS Larger Text. `tests/dates.js`: day boundaries, dates and times. `tests/numbers.js`: saved "your numbers" apply only to the same portion, and label amounts keep their decimals.
- `tests/fixes.js`: typed amounts with units and "k", editor number-field errors, "servings per container", long names cut at a word, standard-food sodium, "I ate half" with saved numbers, retry backoff, and the bundled fonts.
- `tests/core.js`: day totals and portion math, water from drinks, standard drinks, built-in numbers, Stats, edit/delete/Undo, the describe, photo and label flows and the offline queue (Claude mocked), and the standard-food sodium top-up.
- `tests/restore.js`: restoring entries without an id or with bad items (and the unreadable count), "Not now" on a pasted Supper Board meal, Undo on "Remove last" water, and the "Get set up" card. `tests/targets.js`: the target helper counts workouts once, saved targets change only on "Use these targets", the Supper Board banner's "Not now", "2% milk" vs "50% of the pizza", "1 / 2" amounts, one first-run card and one cost line.
- `tests/hardening.js`: a malformed one-tap meal or remembered food (restored or already on the phone), re-restoring an entry that was moved to another day, and negative or huge restored numbers. `tests/xss.js`: a script payload in every text field of a restored entry, item, one-tap meal and remembered food (and in Claude's replies) never runs, in any view or sheet.
- `tests/retry.js`: a network error or a busy Claude (529) while online retries the saved read on its own, after a wait and not in a burst; `sw.js` falling back to the saved page on a 404/500; and the "New version" bar.
- `tests/startup.js`: a failed or repeatedly failing storage read at startup (nothing lost, read-only when it keeps failing), bad stored or restored settings, and the fallback screen with its backup button.
- `tests/smoke.js`: a Playwright check of the Supper Board paste flow and the inbox at 390 px (`node tests/smoke.js`; needs Playwright with Chromium and python3). `tests/fbmock.js` is a small fake of the Firebase modules it serves in place of the real ones.
- Firebase (`firebasejs 11.0.2` from gstatic.com) is loaded only after you sign in to the Supper Board inbox, and isn't part of the offline files in `sw.js`.
- `manifest.webmanifest` and `icons/`: the Home Screen icon. Regenerate the icons with `node source/make-icons.js` (needs Playwright); bump the `-v1` in the file names, `index.html`, `manifest.webmanifest` and `sw.js` when they change.

Changes to `sw.js` or the cached files should bump the cache name in `sw.js` (`fuellog-shell-v3`).

Deploy (coordinator session only, after all tests pass) by fast-forwarding `main` and `gh-pages` to the working branch:

```
git push origin HEAD:main HEAD:gh-pages
```
