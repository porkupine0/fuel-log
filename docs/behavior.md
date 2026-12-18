# Fuel Log behaviour

The detailed rules behind the app: what each screen does at its edges (late nights, limits, restore, Supper Board and so on). The
[README](../README.md) is the short tour. Numbers here come from the code (the limits table `LIMITS` in `index.html`, and the tests in `tests/`).
Where a rule and the code disagree, the code is right: please fix this page.

## Features in detail

- **Snap a meal.**
  - Take a photo (several foods are fine) and Claude reads it: a short description and the calories, protein, carbs and fat for each item.
  - With quick snap on, the photo goes straight into today's log and is read in the background; tap the entry later to check it.
  - With quick snap off, you check every photo before it's added.
- **Photos are deleted right away.**
  - Each photo is shrunk on the phone, sent to Claude, and deleted as soon as the numbers come back.
  - A photo taken with no connection waits on the phone until it's read.
  - Photos never go into your Photos library.
- **Say what it is and how much you ate.**
  - After you snap or pick a photo, Fuel Log shows it with a box to describe it or say how much you ate, quick buttons for all, ¾, ½ or ¼ of it, and the meal and time.
  - Claude counts only what you ate.
  - Turn off "Ask about each photo" in Settings and snapped photos go straight in, with a caption box above the camera button instead.
- **Nutrition labels.**
  - Snap a label for exact numbers, then pick how many servings you had (or type it, like 1/2, 1 1/2 or ½).
  - A servings box takes only a count: "30g" or "2 cups" is refused with a message, more than 20 servings asks you to tap Add again, and more than 100 is refused.
  - Label numbers keep their decimals (1.5 g fat stays 1.5 g, and 4 servings of 0.5 g is 2 g); photo estimates still round calories to the nearest 5.
  - Caffeine is 0 unless the label prints it or the product is a known caffeinated one (coffee, tea, energy drinks, cola, chocolate).
  - A number that isn't printed is estimated and named under the numbers and in the item editor ("Not on the label, estimated: sodium."); typing that number yourself clears the mark.
  - On a drink label, a fiber, fat or protein number that is left off is taken as 0 and isn't marked as estimated.
- **Describe it, or type the numbers.** Describe a meal in words, or enter exact numbers yourself.
  - A description is read while you wait whenever you're online with a key, whether or not Quick snap is on (Quick snap is for photos). Offline it
    goes into your log at once and is read when you're back online.
  - One clarifying question: a description that names a single food too vaguely to estimate ("a sandwich", "pizza") may come back with one question
    and 2 to 4 answers to tap. An answer is read with the description; "Just estimate" asks for a typical portion; "Enter the numbers myself" opens
    Add food. It never asks twice for the same entry, and never for a photo, a label or a read that waited offline.
  - Calorie self-check on Claude's numbers: each item's calories are checked against 4 cal a gram of protein and carbs, 9 of fat and 7 of alcohol
    (with room for fiber and rounding). One that doesn't add up says "Calories and macros don't add up — check the numbers" (for a label, "check the
    label"), its row is tagged "numbers off", and it is never shown or exported as exact. Changing its numbers in the item editor so they add up clears it.
  - Type-ahead in Add food: typing a name lists up to 5 foods you've logged or whose numbers you saved, names starting with what you typed first, then
    the ones you eat most and most recently. Arrow keys and Enter pick one; it fills the form with your latest numbers for it.
  - A fraction typed in a number box ("1/2" in Calories) was probably meant for the portion, so Add food and the item editor ask once ('"1/2" in
    Calories logs 0.5 cal. For part of a portion, type the numbers for what you ate.'). In Settings a fraction in a daily target is refused ("Protein is a daily total: type a whole number, like 150.").
  - Water typed in Add food as a drink of kind Water, with no calories, logs as water, like the Water buttons.
- **Quick add calories.**
  - For when you only know the calories: type them and an optional name. Protein, carbs and fat are left unknown, not 0, so the item is never
    flagged by the self-check, its row is tagged "quick add" and Fuel Facts says how many of the day's calories are quick adds.
  - Picked again from the type-ahead, a quick add stays calories-only; typing any macro into it makes it an ordinary item.
  - Every read (typed description, photo or label) uses Claude's most capable model: a cheaper one missed calories on big or mixed meals by up to 43%.
  - Drinks:
    - In "Add food", "This is a drink" takes an amount (oz or ml, or type the unit, like 33 cl) and counts it toward your water.
    - Tick "Alcohol" and type the % ABV (0.5 to 95) and it logs standard drinks instead (ml × ABV × 0.789 ÷ 14, so a 16 oz 7% IPA is about 1.9) and adds nothing to water.
    - A typed drink without alcohol has a kind, Water, Coffee, Tea or Other, guessed from its name (water, coffee, latte, cold brew, tea, matcha…) and changeable with a tap.
    - Water, coffee and tea count fully toward water, other drinks 90%, so "Water, 1.5 L" counts 1,500 ml.
  - Calorie checks:
    - If the calories are empty or less than the alcohol alone has (7 cal a gram, about 180 for that IPA), it says so and offers "Use N cal": the alcohol plus typical carbs when the name says beer, cider or wine (about 255 for that IPA), or the alcohol alone for anything else, and it says which.
    - Typed calories are also checked against the protein, carbs and fat (4, 4 and 9 cal a gram, plus 7 for alcohol): when they differ by more than 35% and more than 50 cal it asks and offers "Use N cal".
    - An entry logged with "Use N cal" is an estimate, not exact: its row says "estimate", and the item editor says which numbers were estimated ("Estimated: calories, carbs.").
    - With some macro boxes left blank it asks only when the macros alone come to more than the calories; with none typed it doesn't check.
    - Everything that looks off is listed in one message, and one more tap of Add logs what you typed.
  - Item editor:
    - Changing a drink's volume changes its standard drinks to match (same strength), and a portion that only said the old amount says the new one.
    - The ¼ … 2× chips scale what you logged (the sheet says so); "Other" opens a box for any amount from ⅛ to 1,000× (¾, 2 1/2, 2.5 or 3), and the chip then shows it, like ¾.
      Less than ⅛ is refused ("At least ⅛ of the item"); for less, change the item's numbers.
    - An item with no portion text and a size chip reads like "½ of the item" or "2 × the item"; with portion text, like "1 cup × 2".
    - "Fix it" (type what's off, like "I also had a cookie") changes only what you mention: Claude sees every number of each item, and items it says are unchanged stay exactly as they were, label numbers and decimals included.
    - An exact label item stays exact; the entry as a whole is marked exact only if nothing new was added or changed.
  - Units in number boxes:
    - Each number box takes its own unit or none (calories: 250, 250 cal or 1.5k; grams: 12 or 12 g; milligrams: 140 mg); "k" for thousands is only for calories, and a box with the wrong unit says so instead of guessing.
    - The water goal in Settings takes ml, L, oz or cups the same way (a goal under 250 ml is refused; in the ml setting "2.5" asks you to type 2.5 L).
  - Slow reads:
    - If a live read is still going after 30 seconds, the sheet says it is taking longer than usual and offers "Move it to the queue".
    - That keeps the photo or words, day and time and keeps trying in the background.
  - Earlier days:
    - Something added to an earlier day (typed numbers, a Supper Board meal for its plan day) gets that meal's usual time from Settings → Reminders instead of the clock time, so yesterday's dinner logged this morning sits at 6:30 PM, not 8:10 AM; snacks and today keep the clock time.
    - The same goes for One tap and Recent while you're looking at an earlier day: a recent food keeps its meal (a one-tap meal the meal it was saved from, else the meal by the clock) at that meal's usual time.
    - In "Check it over" for a new entry on an earlier day, picking a meal moves the Time to that meal's usual time, unless you typed a time yourself.
    - The "Added" message names the day ("Added Chili to yesterday"), so it's clear where it went.
  - After midnight:
    - "Last night" follows your bedtime (Settings → Caffeine). With a bedtime between 4 PM and 4 AM (10:30 PM, 12:30 AM), midnight to 4 AM still counts as last night, as below.
      With a daytime bedtime (you sleep from 8 AM, say) the night ends at midnight: what you log from midnight to 4 AM goes on today, as at any other hour, and none of the rules below apply.
    - Between midnight and 4 AM on Today, the photo, describe, numbers and label sheets show Today and Yesterday chips, starting on Yesterday's snack at 11:59 PM, so something eaten after midnight goes on last night instead of the new day.
    - Tap Dinner for a late dinner (at its usual time) or Today for a snack now, and the meal and time follow the day you pick.
    - A quick snap (no questions asked) in that window goes on yesterday as a snack at 11:59 PM too, and the message says so, with **Today** and **Undo**.
    - A Supper Board meal sent for today offers Today and Yesterday the same way, starting on Yesterday (below).
    - So does everything you add in one tap in that window: the water buttons and Other water, drinks, One tap (your standard foods too), Recent, Copy to today, Add it again and the "Should I eat this?" picks. The message says "Added Coffee, black to yesterday at 11:59 PM" with **Today** (moves it to today, at the time you logged it) and **Undo**. If a big amount asks for a second tap first, the second tap logs it the same way.
    - "Repeat yesterday's …" isn't offered before 4 AM, since yesterday's meal is still tonight's.
  - Between midnight and 4 AM (or for a day sleeper, in their night) the sheet button says "Copy to last night", since that is where the copy goes. A day sleeper's 0–4 AM meal guess is dinner, not snack.
- **Targets by date.** Each day is judged by the targets you had that day. Changing your calories, macros, water, fiber, sugar, sodium, caffeine limit
  or workout plan applies from today: earlier days keep their own targets on Today, in Stats ("days within 10% of target", "days you hit protein", water
  and caffeine days), in the daily-totals CSV's "Calorie target" column and in the week view. Two changes on the same day count as one. Days before
  your first change after updating keep the targets you had until then. The app keeps up to 400 dated changes; past that the oldest go.
- **Number limits.** One table of limits covers every box that takes a number.
  - The limits are on what an item logs: its numbers times its size (2×, 15 servings, 1,000×), so a 220 cal cottage cheese at 1,000× counts as 220,000 cal.
  - A plausible but unusual amount asks for a second tap before it's logged or saved ("That's a lot — 6,000 cal? Tap Add again to log it."):
    - Over 5,000 cal, 500 g of protein, carbs, fat or sugar, 200 g fiber, 20,000 mg sodium, 1,000 mg caffeine, 5 L or 20 standard drinks for one item,
      or a size over 10× (so a "15" typed for "1.5" asks "That's a lot — 15 × Cottage cheese (3,300 cal)?", and 15 label servings ask too).
    - This applies in Add food, label servings, Supper Board's Add (20 servings at 608 cal is 12,160 cal) and the item editor. The editor asks about a new
      entry's items and about items whose numbers or size you changed, so renaming an entry never asks.
    - One tap, Recent, Repeat yesterday, Copy and the coach's "Log this" ask with a message; a second tap of the same button within 10 seconds logs it.
      Copy to today, Add it again and the coach's buttons are in a sheet, so there the message shows in the sheet, names the button ("Tap Add it again once more"), and is read out.
  - An impossible amount is refused with a message:
    - Over 150,000 cal; 50,000 g of protein, carbs, fat or sugar; 5,000 g fiber; 200,000 mg sodium; 20,000 mg caffeine; or 50 L for one item (so a typed 10,000,000 cal never reaches Today or Stats).
    - That includes the size: the item editor's chips and Other box refuse a size that logs over a limit ("1,000 × Cottage cheese logs 220,000 cal…"),
      100 label servings of a 2,000 cal bar are refused, and One tap, Recent, Repeat and Copy don't add a copy over a limit.
    - Claude's reads are held to the same caps.
    - Entries already saved over a limit (from an older version or a backup) are lowered to log the limit when restored or when the app opens;
      they open and save, and only a change to their numbers or size is checked.
  - One drink or water typed in Add food or Water stops at 5 L, label servings at 100, Supper Board servings at 20.
  - Settings targets:
    - Calories 800 to 8,000, protein up to 500 g, carbs up to 1,000 g, fat up to 400 g, fiber up to 1,000 g, sugar 2,000 g, sodium 50,000 mg.
    - A water goal from 250 ml to 20 L.
    - A caffeine limit of 1 to 5,000 mg (0 is refused; for no limit, turn off Track caffeine).
    - Water reminders every 1 to 6 hours (anything else is refused with a message, not changed quietly).
    - A caffeine cutoff up to 16 hours before bed, workout extras up to 5,000 cal and 1,000 g carbs.
  - Every limit sits at or above the most any screen can save (a 20-serving Supper Board meal with its add-on is 140,000 cal), so anything you can log comes back from a backup exactly as it was.
  - In the item editor, a Time later than now on Today is saved as now.
  - Every amount box reads numbers the same way: a comma between groups of three digits separates thousands ("1,000", "2,500 ml", or with a space, "1 000"),
    any other comma is the decimal point ("1,5" is 1.5, "0,500" is 0.5), and a dot is always the decimal point ("1.000" is 1). Full-width digits from
    a Japanese or Chinese keyboard (１，５) and Arabic or Hindi digits work too. Numbers Claude sends back as text follow the same rule.
- **Drinks and water.**
  - One-tap water sizes ("Remove last" has Undo) and common drinks. The built-in Cola is a 12 oz can of Coca-Cola (140 calories).
  - "Other" takes any amount: a plain number is in your oz or ml setting, and you can type the unit instead (500 ml, 33 cl, 1 L, 16 oz, 2 cups); a weight like 500 g is refused.
  - Gallons, quarts and pints work too (½ gallon, 1 qt, 2 pints).
  - In the ml setting, a plain number under 10 (like 0.5) isn't logged as a few ml: Fuel Log asks you to type 0.5 L.
  - In the oz setting, a plain number under 2 (like 1/2) is questioned the same way ("1/2 oz? Type '16 oz' or '0.5 L'"), while "1 oz" typed on purpose is accepted.
  - The 16.9 oz button shows as 16.9 oz in your log.
  - Coffee, tea, soda, juice, milk and energy drinks count toward your water by how much water is in them; alcohol doesn't. Alcohol is counted in US standard drinks.
  - Caffeine has a daily total and a bedtime cutoff (whole or half hours before bed, like 8 or 8.5); caffeine late at night counts as after the cutoff. Caffeine logged between midnight and 4 AM goes on yesterday (above), and an entry timed between midnight and 4 AM never marks its own day as "after your cutoff". With a daytime bedtime, a 3 AM coffee is judged by the cutoff like any other hour (with an 8 AM bedtime and an 8-hour cutoff, it counts as after the cutoff).
  - Anything with caffeine added after the cutoff says so when it's added, whether it's a one-tap drink, typed numbers or a checked-over read.
- **Should I eat this?** Ask whether something fits what's left today, how much of it to eat, which dishes on a menu are best (snap the menu), or for a snack idea that suits the time of day and your macros so far.
- **Paste from Supper Board.**
  - In Supper Board, send a meal with the servings you ate; on Today, tap "Paste from Supper Board" (or paste the text into the box if the phone won't let Fuel Log read the clipboard).
  - You check the name, meal, day and servings, and the totals are the recipe's per-serving numbers times what you ate.
  - A meal from an earlier plan day (a leftover you're eating today) shows two day chips, Today and the plan day, with the plan day chosen; the Add button, and the numbers-by-hand and Claude-estimate paths, use the day you pick.
  - Between midnight and 4 AM (with a night bedtime) a meal sent for today (Supper Board's default) is usually last night's, so it shows Today and Yesterday, with Yesterday
    chosen (a dinner then goes on at your usual dinner time); from 4 AM it goes on today.
  - The entry's portion reads like "½ serving (recipe makes 8)" (with "+ protein add-on" on the end when you turned the add-on on, for meals added from now on).
  - A protein, carbs or fat number Supper Board didn't send shows as "not sent" (it logs as 0; you can edit it).
  - If the recipe has a protein add-on, it's a switch that starts off; turning it on adds its protein and about 4 calories per gram of it.
  - A meal that arrives without numbers is estimated by Claude from its ingredients (you check the estimate), or you type the numbers if there's no API key.
  - Numbers that can't be right (over 5,000 cal a serving) aren't called missing: the sheet says "5,001 cal a serving is more than Fuel Log accepts" and offers the same two ways.
  - "Not now" on a pasted meal, or on the Today banner, keeps the meals: the banner hides until you paste again or a new meal arrives, and comes back the next time you open the app.
  - A pasted meal exists nowhere else, so Fuel Log keeps the ones waiting (up to 20) on this phone, and forgets each once you add or discard it; inbox meals wait in the inbox.
  - The same meal can't be logged twice; if you deleted it from your log since, the message says to tap Send to Fuel Log in Supper Board again.
  - When you paste several meals and some can't be added, the message names each one (by its name, or "one meal" if it has none), for example "Not added: “Skirt steak”. Update Fuel Log to read this." for a meal sent by a newer Supper Board; the others still go on to review. The inbox names them the same way.
  - "Discard" has Undo.
  - The text format is in [fuel-log-handoff.md](fuel-log-handoff.md).
- **Supper Board inbox (optional).**
  - Sign in under Settings → Supper Board inbox with the same account as Supper Board, and meals you send from Supper Board show up for review when you open Fuel Log, with no copy and paste.
  - "Not now" keeps a meal for later; it leaves the inbox once you add or discard it.
- **One tap and Recent.**
  - One-tap meals you've saved, recent foods, and "repeat yesterday's lunch."
  - **+ My standard foods** on Today adds a starter set (protein shakes, banana, cottage cheese, Mamba, English muffins) to One tap in one go.
  - The One tap and Recent rows scroll sideways; a fade and an arrow show on the side that has more.
- **It learns your numbers.**
  - Correct an item once and Fuel Log uses your numbers the next time that same food in that same portion shows up.
  - In the item editor the number boxes are labelled "per 1× (whole item)": with ½ (or any other size chip) chosen, the box still holds the whole item's number, and a "Logs 225 (at ½)" line under each box shows what will be logged.
  - A different portion (2 bananas after you saved 1 medium) keeps Claude's own scaled numbers.
  - Undo on "Added … and remembered your numbers" or "Saved, and remembered your numbers" also puts back the numbers you had remembered before (or forgets them if there were none), so a typo isn't reused.
- **Today.**
  - Grams show to one decimal everywhere (rows, Fuel Facts, History, Stats, search results, the Claude answers); whole numbers have no .0.
  - Each row shows its protein, carbs and fat to one decimal, like the entry sheet.
  - Fuel Facts counts food entries ("1 entry logged plus water" when water is logged too); with only water it says "No food logged yet", and with nothing it says "Nothing logged yet".
- **Stats.** Daily, weekly and monthly calories, macros, water, alcohol and caffeine, compared with the period before.
  - Protein, carbs and fat averages leave out days where quick adds are more than 10% of the calories (their macros aren't known), and say how many.
  - Weekly recap: on the current week or month (not the Day view or an earlier period), "Your last 7 days" shows the 7 days before today
    (before yesterday between midnight and 4 AM) against each day's own targets: calories and protein a day, days within 10% of target, water a
    day and the best day; then "This week so far".
- **New version bar.**
  - A Home Screen app can stay open for days. When a newer version of Fuel Log has been downloaded, or when you bring the app back to the front and the page on the server has changed since it opened (looked up at most once every 10 minutes, and only online; the look asks for the page's headers, not the whole page), a small "New version — Tap to reload" bar appears at the top.
  - It never reloads by itself, hides while a sheet is open, and if you tap it while you're typing it asks you to finish first.
  - Nothing you've logged is affected by reloading.
- **History.**
  - Every day you've logged, and a search across everything you've eaten. All of it works offline.
  - Search works in any language: "cafe" finds "Café", part of a Japanese word finds it, an emoji finds that emoji, and Hebrew or Arabic typed
    without vowel points finds names written with them.
  - Search waits about a tenth of a second after you stop typing, so a long history stays smooth; Enter or clearing the box searches at once.
  - Long names and notes are shortened by whole characters, so an emoji, an accented letter or a Hindi or Thai vowel sign is never cut in half.
  - If Fuel Log is open on Today at midnight, it moves to the new day by itself (it stays put if you're looking at an earlier day).
- **Targets.**
  - Daily targets. Until you save your own, or add a Claude key, Today shows one "Get set up" card with buttons for the target helper and the optional key; "Not now" dismisses it for good.
  - A target helper works from age, height, weight, activity and goal. With Workout day on, the activity choices mean activity outside your planned workouts, because workouts are added separately. It never changes your saved targets until you tap "Use these targets", which has Undo.
  - Protein is worked out from a reference weight, the lower of your weight and the weight at a BMI of 25 for your height, so a heavier person isn't sent to 250 g or more; the helper says when it did that.
  - The helper never suggests under 800 cal (the lowest target Save accepts), and under 1,200 it says that's very low for most adults.
  - An optional weekly calorie budget, and optional fiber, sugar and sodium.
- **Workout days.**
  - A checkbox on Today adds extra calories and carbs on a day you work out.
  - It starts off on a new install (turn it on in Settings → Workout days); if you already used Fuel Log, your setting stays as it was.
  - Set your usual workout days and it's checked for you; uncheck it on a day you skip.
- **Reminders.** Meal and water reminders added to your phone's Calendar.
- **Easier to tap.**
  - Every button, tab and switch is at least 44 px tall.
  - While a sheet is open, the page behind it is switched off and the keyboard stays inside the sheet. The Undo message moves to the top of the screen so it never covers a sheet's buttons.
  - Messages are never cut short: a toast grows to fit its text (at 320 px wide or 200% text a long one can be several lines, and past half the screen height it scrolls inside itself), and the open sheet makes room for it.
  - A toast stays up longer the longer the text is (about 3 seconds for a short one, up to 20), and it waits while the pointer is on it or its Undo button has keyboard focus.
  - Errors in a sheet are read out: "Give it a name.", a number that can't be read, an amount over a limit and the rest are spoken when they appear (not again on every redraw, but again if you press the button again and it fails the same way). The field the error is about is marked as having an error, is tied to the message, and gets the keyboard focus. This was tested with the page's accessibility markup, not with a real screen reader. Errors on the Settings tab are alerts too.
  - The little pictures on Snap a meal, Label, Add food, Drink, Add water and Should I eat this? grow with the text size instead of staying one size.
  - Text sizes are set in rem and the page takes its base size from iOS's body text style, so your iPhone's Larger Text setting should make Fuel Log's text bigger or smaller (not confirmed on a real iPhone; other browsers follow the browser's font size).
  - The layout also holds up at 200% zoom and on 320 px wide screens: the tabs, the "Left today" strip and the water buttons wrap instead of running off the screen, and no text is smaller than 12 px (chart labels are drawn at 12 px too, and the Stats axis labels stay inside the chart).
- **Nothing disappears by mistake.**
  - A photo that couldn't be read stays in your log, with its photo, until you remove it or what replaces it is added.
  - "Describe it instead" keeps the photo's day, time and meal, and the photo goes only once the description is added (closing the sheet leaves the photo as it was). Offline, or with quick snap on, the description waits to be read in the photo's place, and Undo on that message puts the photo back.
  - With quick snap off, a photo that can't be read because the API key didn't work is kept with the meal and time you chose: fix the key and tap "Try again now".
  - A read that couldn't be done offers Try again now, Enter the numbers myself (Add food, with the words you wrote), Describe it instead (photos)
    and Remove it. If the network blocks Claude (a 403 from a school or office filter), it says so and suggests another Wi-Fi or mobile data.
  - Removing a waiting photo, deleting an entry and saving an edit all have Undo.
  - So do closing a read before it's added ("Check it over" or a label's servings, which brings the read back), closing a photo before it's sent, Stop while a photo is being read (Undo keeps the photo to be read in the background), and removing a one-tap meal or forgetting your numbers in Settings (an edit's Undo puts back the old version, on its old day).
  - A Supper Board meal stays waiting while you type its numbers or check Claude's estimate; closing that sheet is the same as "Not now", and once it's added the next waiting meal opens.
  - Moving an entry to another day stores it on the new day before taking it off the old one.
  - While the log couldn't be opened (read-only), restoring a backup is refused too.
- **Spreadsheets and backups.**
  - Export every entry or daily totals as CSV (grams keep one decimal, so a label's 1.5 g isn't written as 2; text that starts with = + - or @ gets a ' in front so a spreadsheet doesn't run it as a formula).
    The files are UTF-8 with a byte order mark, so Excel shows café, ½ and Member’s Mark correctly.
  - Save a backup file, or copy your log to the Home Screen app or another phone. Photos still waiting to be read aren't included, and Fuel Log says so when you back up.
  - "Include my API key" is off by default; if you turn it on, the key goes onto the clipboard or into the file in plain text, so only paste or keep it somewhere private (Settings says so next to the box).
  - Restoring:
    - Restoring adds what's missing and never replaces what's already on the phone.
    - A backup made by a newer Fuel Log (from a file or pasted) first says "This backup is from a newer Fuel Log — reload to update first." Reloading gets the new version,
      which can read everything in it; **Restore anyway** goes ahead with this version, which may leave out anything it doesn't know.
    - Your targets come back with your dated target history. On a phone that already has saved targets, those stay as they are, and the backup's history only
      fills in the days before this phone's first target change (all earlier days if it has none).
    - It shows "Restoring…" until everything is stored and only then says how much it added; if the phone couldn't store all of it, it says so, and you can restore the same backup again.
    - An odd entry from an old backup (an unknown meal, no time, no day) is tidied up so it shows on a day you can open.
    - An entry with no id, or an id that is neither text nor a number (true, an object), is kept and given a stable one from its day, time and title (with no time either, from its place in the day, its title and its items, at noon of that day), so it can be opened, edited and deleted and restoring the same backup twice doesn't add it twice.
    - The app does the same when it opens for any such entry already on the phone (two copies get two different ids, so either can be deleted).
    - An entry whose id was written as a number is given a text id when it is restored (or when the app opens, if one is already on the phone), so it can be opened, edited and deleted.
    - An entry you moved to another day since the backup isn't added again either.
    - Numbers in a restored entry, one-tap meal or remembered food that are below zero are set to 0, and absurd ones are capped just above anything the app itself can log (150,000 cal; 50,000 g of protein, carbs, fat or sugar; 5,000 g fiber; 200,000 mg sodium; 20,000 mg caffeine; 50 L of drink; an amount multiplier of 1,000), and what an item logs (its number × its multiplier) is held to the same caps on restore and whenever the app opens, so a corrupt item can't log billions while a real entry, even a 20-serving meal, comes back exactly as it was.
    - A text field holding something else (a caption or note that is a number becomes its text; one that is an object or true/false is left out, and such a title becomes the first item's name) and a yes/no field holding something other than true or false (exact, reviewed, alcohol) are tidied the same way; values the app saves are never changed.
    - A one-tap meal or remembered food that a backup got wrong is repaired (or, if it's unusable, left out) instead of breaking Today or Settings, and the app repairs one already on the phone when it opens.
    - If some entries, one-tap meals or remembered foods can't be read at all, the message after a restore says how many.
    - You can have up to 60 one-tap meals: a backup that would go over adds up to 60 and the message says how many were not added ("10 one-tap meals not added (limit 60)").
- **Open in two places at once.** Fuel Log can be open in two tabs, or as the Home Screen app and in the browser, without one copy overwriting the other. (On iPhone the Home Screen app and Safari keep separate logs, so this is about two Safari tabs there.)
  - Each save stores only what that copy changed, on top of what is stored right then: entries by their id, one-tap meals, remembered foods and Supper Board meals one by one.
  - So an entry added in one copy is kept, and one deleted in the other stays deleted.
  - Settings are saved as a whole, so the copy that saves its settings last wins. If both copies change the same entry, the later save wins.
  - The other copy shows the change within a moment (in a browser without BroadcastChannel, when you switch back to it). While it has a sheet open, such as an entry you're editing, it waits until you close it. Undo still undoes only your own change.
  - Only one copy at a time sends waiting photos and descriptions to Claude, so none is read twice, and a copy that hasn't caught up yet leaves the other copy's waiting photos alone.

## When storage fails

- Your log lives only in the app's own storage on the phone (IndexedDB). Each time it opens, Fuel Log asks the browser to keep that storage even when space is low (most browsers decide without asking you).
  Settings → Backup & move says which it is: "Stored to keep", or "The phone may clear your log if space runs low".
- If the phone won't let Fuel Log save (private browsing, or no free space), it says so right away, and a "Not saved on this phone" banner stays at the top of every tab until those changes are stored.
  Tap Try again once there's space, or Save a backup to keep a copy. A save that gets no answer from storage for 15 seconds counts as failed, so it never just looks done (the "Added" message shows at once; the warning
  follows if the save then fails).
- If Fuel Log doesn't start within about 12 seconds, the opening screen says so and offers Reload; your log stays stored.
- If the log can't be read when Fuel Log opens (iPhone sometimes drops the connection to its storage), it tries again a few times. If it still can't, it says "Couldn't open your log", offers Reload and saves nothing until the log opens, so an empty screen can never overwrite what's stored.
- Settings that are missing or damaged (in storage or in a restored backup) fall back to their defaults one by one. If a screen still fails to show, Fuel Log shows a plain screen with a Save a backup button instead of getting stuck.
- If you cleared the Day or Time while editing an entry, or left them as they were, the entry keeps the day and time it had (so after a flight west an entry stays on its own day, even when that day is still tomorrow where you are now).
- A backup reminder (a banner on Today) appears once you have logged 7 more days since your last backup; "Later" hides it for 3 days.

## What leaves the phone

- Photos, descriptions, labels and "Should I eat this?" questions go to Claude (`api.anthropic.com`) with your key, and nothing else is sent there. Nothing from Fuel Log is sent to any other server.
- With the Supper Board inbox on, meals you send from Supper Board pass through the family's Supper Board database (Google Firebase, the same one Supper Board uses for family sync) and are deleted from it once you log or discard them here.
  A meal you put off with "Not now" stays there until you do. Firebase's own sign-in stays on the phone and is never in a backup.
- The API key stays on the phone and is left out of backups unless you choose to include it when moving to another phone.
- Fonts (Archivo and Libre Franklin) are bundled in `fonts/`, so opening the app makes no request to Google Fonts. Firebase code is loaded from gstatic.com only if you sign in to the inbox.

## Content-Security-Policy

The page carries a Content-Security-Policy. Scripts, styles, fonts, images and the service worker come only from the app itself (images may also be your own photos, held in memory as `blob:` or `data:` URLs).
Beyond that it allows only: `api.anthropic.com` (Claude reads); for the Supper Board inbox, Firebase's code from `www.gstatic.com`, Google's sign-in helper from `apis.google.com`, Firebase's sign-in frame from
`meal-planning-a2cb7.firebaseapp.com`, and Firebase's sign-in and database servers (`identitytoolkit.googleapis.com`, `securetoken.googleapis.com`, `firestore.googleapis.com`).
Plugins, forms and `<base>` are blocked. The one inline script is allowed by its sha256 hash, not `'unsafe-inline'` (see the README's developer section). Inline styles are still allowed, because the whole app is one page.
If the policy ever blocks something, Fuel Log shows a short message naming what was blocked (once per kind each time the app opens).

## Supper Board inbox setup

1. Open Fuel Log **from the Home Screen** and sign in there: the Home Screen app keeps its own storage, separate from Safari, so signing in in Safari doesn't carry over.
2. Settings → **Supper Board inbox** → **Sign in**, then use the **same account you use in Supper Board** (Google, or email and password). The inbox belongs to that account, so a different one sees nothing.
3. That account must be on the list in Supper Board's Firestore rules (see "Family sync" in the [meal-planner README](https://github.com/porkupine0/meal-planner#family-sync-firebase)). Fuel Log uses the same Firebase project; `porkupine0.github.io` is already an authorized domain.

In the Home Screen app, Google's sign-in window sometimes doesn't come back. Tap "Sign in on a full page", or use email and password (that works only if your Supper Board account has a password).
Each phone signs in on its own: backups and copies never include the sign-in. Until you sign in, Fuel Log doesn't load Firebase at all.

## Error wording

Error messages fit what you did: a refused typed description says to reword it, a photo says to try another photo, a label says to try another photo of the label, and a Fix it reply or a coach question says to ask differently.
A negative amount gets the same "above 0" message as 0. The Stats water chart's dashed goal line steps with the goal that was in force each day.

## Files

- `index.html`: the whole app (HTML, CSS and JavaScript); the section map is at the top of the script.
- `sw.js`: offline support. Keeps the app, its icons, its fonts and the Claude library on the phone, and opens the saved copy of the page when the network is down, slow, or answers with an error. Bump the cache name (`fuellog-shell-vN`) when it or its file list changes.
- `fonts/`: Archivo and Libre Franklin as woff2 (SIL Open Font License 1.1; license texts in `fonts/OFL-*.txt`).
- `vendor/anthropic-sdk-0.131.0.js`: the official Anthropic TypeScript SDK, bundled for the browser with esbuild (MIT; `vendor/anthropic-sdk-LICENSE.txt`). Loaded only when a read happens.
- Firebase (`firebasejs 11.0.2` from gstatic.com) is loaded only after you sign in to the inbox, and isn't in the offline files.
- `manifest.webmanifest` and `icons/`: the Home Screen icon. Regenerate with `node source/make-icons.js` (needs Playwright); bump the `-v1` in the file names, `index.html`, `manifest.webmanifest` and `sw.js` when they change.
- `tests/`: Playwright tests; see [tests/README.md](../tests/README.md).
