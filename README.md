# Fuel Log

A food log for your phone. Snap a meal, describe it or type the numbers, and Fuel Log gives you calories, protein, carbs and fat, plus water, caffeine and alcohol, with daily, weekly and monthly views.
It works offline, and your log never leaves your phone.

**Open it:** https://porkupine0.github.io/fuel-log/

## What it does

- **Snap a meal.** Take a photo (several foods are fine) and Claude reads it: a short description and the numbers for each item. Say how much you ate (all, ¾, ½ or ¼) and Claude counts only that.
  The photo is shrunk on the phone, sent to Claude and deleted as soon as the numbers come back; a photo taken with no connection waits on the phone until it can be read. Photos never go into your Photos library.
- **Nutrition labels.** Snap a label for exact numbers, then say how many servings you had.
- **Describe it, or type the numbers.** "Two eggs and toast", or exact numbers of your own.
  - **Type-ahead:** as you type a food's name in Add food, foods you've logged before appear with your latest numbers, the ones you eat most and most recently first. Tap one to fill the form.
  - **One clarifying question:** a vague description ("a sandwich", "pizza") may come back with a single tap-able question about size or filling, then the estimate. "Just estimate" skips it.
    A description is read while you wait whenever you're online (Quick snap is for photos); offline it waits in your log and is read later, without a question.
  - **Calorie self-check:** each item's calories are compared with its protein, carbs, fat and alcohol.
    When Claude's numbers (a photo, label or description) don't add up, the item says "Calories and macros don't add up — check the numbers" (or "check the label"),
    and the entry is tagged "numbers off" and is never shown as exact, until you fix the numbers in the item editor.
    When numbers you typed in Add food don't add up, it asks before adding and offers "Use N cal" (the sum); an entry logged that way is marked as an estimate.
- **Quick add calories.** Only know the calories (a menu, a friend's pizza)? Type the calories and an optional name; protein, carbs and fat are left out (not counted as 0).
  In Stats, a day where quick adds are more than a tenth of the calories is left out of the protein, carbs and fat averages, and Stats says how many days it left out.
- **Drinks and water.** One-tap water sizes, common drinks, any amount with its unit (500 ml, 16 oz, 2 cups). Coffee, tea and soda count toward water; alcohol is counted in standard drinks.
  Caffeine has a daily total and a bedtime cutoff, and says so when you add some after it.
- **Should I eat this?** Ask whether something fits what's left today, how much to eat, which dish on a menu is best (snap the menu), or for a snack idea.
- **One tap and Recent.** Meals you've saved for one tap, your recent foods and "repeat yesterday's lunch". Fuel Log learns your numbers: correct an item once and it uses yours next time.
- **Stats and recap.** Calories, macros, water, alcohol and caffeine by day, week or month, each day judged by the targets you had that day.
  On the current week or month, the **weekly recap** shows the 7 days before today against target (averages, days on target and your best day) and this week so far.
- **History.** Every day you've logged, and a search across everything you've eaten, in any language. It all works offline.
- **Targets.** A target helper works out calories and macros from your age, height, weight and goal. It changes nothing until you tap "Use these targets". Optional workout days add extra calories and carbs.
- **Supper Board.** Paste a meal you planned in the Supper Board meal planner (or have it arrive in an optional inbox) and log the servings you ate. See [Privacy](#privacy).
- **Never lose an entry.** Every delete, edit and remove has Undo, and a photo that can't be read stays in your log until what replaces it is added. If the phone can't save, one
  "Not saved on this phone" banner stays at the top of every tab, with Try again and Save a backup, until everything is stored.

The detailed rules (late nights, limits, restoring, the Supper Board paste, and so on) are in [docs/behavior.md](docs/behavior.md).

## Install it on your iPhone

1. Open https://porkupine0.github.io/fuel-log/ in **Safari**.
2. Tap **Share**, then **Add to Home Screen**, then open Fuel Log from the Home Screen. A Home Screen app keeps its own data, separate from Safari, and iPhone won't clear it to free up space.
3. Optional but recommended: add a Claude key (below) so photos, labels, descriptions and "Should I eat this?" work.

Water, drinks, saved meals and typed numbers work without a key. To move your log to the Home Screen app or another phone, use Settings → Backup & move.

## The Claude key (optional)

1. Sign in at [console.anthropic.com](https://console.anthropic.com/settings/keys).
2. Under Billing, add a payment method and a few dollars of credit. A monthly spend limit is a good idea.
3. Under API keys, create a key, paste it into Settings in Fuel Log, and tap **Test it**.

**Cost:** you pay Anthropic for what you use, measured on Opus: about 2–3¢ a photo, about 1–2¢ a description; a label read is about 1–2¢ too. It varies with the photo and the meal.

## Privacy

- **Your log lives only on your phone**, in the app's own storage. It isn't on a server.
- **What goes to Claude:** the photo (shrunk), label, description or question you send, with your key, to `api.anthropic.com`. Nothing else leaves the phone. A "Should I eat this?" question also tells Claude what you have left today.
- **Your key** stays on the phone. Backups leave it out unless you choose "Include my API key"; then it is in the file in plain text, so keep that file private.
- **Supper Board inbox (optional).** If you sign in under Settings → Supper Board inbox (same account as Supper Board), meals you send from Supper Board pass through its Firebase database and are deleted from it
  once you log or discard them. Nothing from Fuel Log is sent to Firebase, and its sign-in is never in a backup. Until you sign in, Firebase isn't even loaded.
- Fonts are bundled, so there are no requests to Google Fonts.

## Backups

Settings → Backup & move saves a backup file (or copies your log to another phone) and exports every entry or daily totals as CSV for a spreadsheet. A banner on Today reminds you after 7 more logged days.
**Restoring only adds what's missing; it never replaces what's on the phone.** Odd entries are tidied so they open, edit and delete; a backup from a newer Fuel Log asks before it goes ahead.
Restore and load keep numbers up to 150,000 cal and 50,000 g of protein, carbs, fat or sugar per item, just above anything the app can log, so a corrupt file can't fill a day with billions.
Photos still waiting to be read aren't in a backup, and Fuel Log says so.

## For developers

One page, no build step: `index.html` (the whole app; a section map is at the top of its script), `sw.js` (offline), `fonts/`, `vendor/` and `tests/`. Notes on how files fit together are in [docs/behavior.md](docs/behavior.md#files).

- **Tests:** `NODE_PATH=$(npm root -g) node tests/run-all.js` runs every test file in Chromium with Claude mocked (nothing leaves the machine) and fails if any does. What each file checks is in [tests/README.md](tests/README.md).
  `tests/axe.js` runs axe-core on every tab and sheet, light and dark.
- **After any edit to the inline script (comments included), run `node tools/csp-hash.js`.** The page's Content-Security-Policy allows the one inline script by its hash; a stale hash makes the browser refuse the
  whole script. `tests/csp.js` checks it with `node tools/csp-hash.js --check`. No inline `on…=` handlers, no `eval`, no second inline script: use the delegated `data-act` click handler.
- Bump the cache name in `sw.js` (`fuellog-shell-vN`) when `sw.js` or its cached file list changes.
- The Supper Board text format is in [docs/fuel-log-handoff.md](docs/fuel-log-handoff.md).
- Deploy (coordinator session only, after all tests pass): `git push origin HEAD:main HEAD:gh-pages`.
