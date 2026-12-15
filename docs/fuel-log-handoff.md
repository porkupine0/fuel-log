# Supper Board → Fuel Log handoff (contract v1)

This file is the same in both repos (porkupine0/meal-planner `docs/fuel-log-handoff.md`, porkupine0/fuel-log `docs/fuel-log-handoff.md`). Both apps code against it. Change it in both places or not at all.

Goal: log a chosen number of servings of a Supper Board meal in Fuel Log. Two ways to carry it:
1. **Copy and paste** (always works, no sign-in): Supper Board copies a text block; Fuel Log's "Paste from Supper Board" reads it.
2. **Firebase inbox** (optional, to be tested later): when signed in, Supper Board also writes the same payload to Firestore; Fuel Log, when signed in with the same family account, picks it up on open.

Both ways carry the **same payload**. Fuel Log shows it in one review sheet before anything is logged.

## Payload v1

```json
{
  "v": 1,
  "id": "uuid (crypto.randomUUID), one per tap of Send; duplicate key",
  "sentAt": "ISO 8601 time sent",
  "date": "YYYY-MM-DD the meal was eaten (the plan day; today by default)",
  "meal": "breakfast | lunch | dinner | snack",
  "name": "Recipe or meal name, max 80 chars",
  "recipeId": "Supper Board recipe id, or null for a free-text breakfast/lunch",
  "servingsEaten": 1.5,
  "recipeServings": 4,
  "perServing": { "kcal": 608, "protein": 38, "carbs": 6, "fat": 49 },
  "ingredients": ["1 1/2 pounds skirt steak", "..."],
  "addOnProtein": 14
}
```

Rules:
- `meal` uses Fuel Log's keys exactly (`MEALS` in fuel-log index.html): breakfast, lunch, dinner, snack. Supper Board dinners send `dinner`; breakfast and lunch slots send their own.
- `servingsEaten` is a positive number (> 0, ≤ 20). `recipeServings` is a positive number or null when unknown.
- `perServing` is **per one serving** of the recipe as Supper Board shows it (the edited recipe if the user edited it). Supper Board's `nuOf()` returns `{kcal, protein, carb, fat}`: map **`carb` → `carbs`**. Any field `nuOf` can't read is null. If `kcal` is null (no nu text, or nuOf dropped it as > 1800, or a free-text meal with no recipe), send `perServing: null`.
- Batch size (half/double batch) changes the serving count, not per-serving numbers. Send the per-serving figures and the batch-adjusted `recipeServings`.
- `ingredients` is the recipe's ingredient lines (edited version, unscaled), sent **only when `perServing` is null** so Fuel Log can ask Claude to estimate; otherwise null. Max 60 lines.
- `addOnProtein` is the recipe's `pAdd` grams if the recipe has an optional protein add-on, else omitted. Fuel Log shows it as an optional "+ add-on" toggle; it is not added by default.
- Unknown extra fields must be ignored by Fuel Log. `v` other than 1: Fuel Log says "Update Fuel Log to read this" and logs nothing.

## Clipboard format

```
Supper Board → Fuel Log: 1½ servings of 15-Minute Grilled Skirt Steak (dinner)
SBFL1:{"v":1,...}
```

Line 1 is human-readable (so a stray paste into Notes makes sense). The payload is the JSON after the marker `SBFL1:` on its own line. Fuel Log finds it with `/^SBFL1:(\{.*\})\s*$/m`. A clipboard can hold several `SBFL1:` lines; Fuel Log reads all of them.

## Firestore inbox

- Path: `fuelInbox/{uid}/items/{id}` where `uid` is the Firebase Auth uid of the signed-in account and `id` is the payload id. Document = the payload, plus `uid`.
- Supper Board writes it with `setDoc` (idempotent by id). It is **not** part of the synced board: not in `S`, not in `persistDiff`, not in `DIFF_MAPS`. Offline or signed out: skip quietly; the copy still happens.
- Fuel Log, when signed in, reads `fuelInbox/{uid}/items` on open and on return to foreground, and feeds each into the same review sheet. It **deletes an item only after the entry is saved** (`saveDay` resolved). "Not now" leaves it; "Discard" deletes it.
- Firebase project: `meal-planning-a2cb7` (FB_CONFIG in meal-planner index.html). The existing rule `match /{document=**} { allow read, write: if family(); }` already covers this path, so no rules change is needed. Both apps are served from `porkupine0.github.io`, so the authorized domain already covers Fuel Log.
- The same account must sign in on both apps (the inbox is per uid).

## Duplicates

Fuel Log keeps a list of imported payload ids (in its `kv` store, last 500). A payload whose id is already there is not logged again ("Already logged"), whether it came by paste or inbox. Inbox copies of already-imported ids are deleted.

## Fuel Log entry made from a payload

`makeEntry(date, 'meal', items, { title: name, meal, src: 'supperboard', sbId: id, exact: false, reviewed: true })` with one item:
`{ name, portion: "1½ servings (recipe makes 4)" (just "1½ servings" when recipeServings is missing; "½ serving (recipe makes 8)" for less than one; " + protein add-on" is added to the end when the user turns the add-on on, e.g. "½ serving (recipe makes 8) + protein add-on"), kind: 'food', ml: 0, kcal, protein, carbs, fat }` = perServing × servingsEaten, rounded (kcal to 1, grams to 1). With no numbers, the review sheet runs the existing describe-with-Claude flow on "name; ate N of M servings; ingredients: ..." and the user checks the estimate before it's added. Without an API key it opens the manual numbers form with the name filled in.
