# Night 1 review 2026-12-15 (reviewer session_01PZsg8nRzuCJrQdZ2X82jko, Opus high, code at 797dcaf)

SCORES date=2026-12-15 overall=7.2 accuracy=9 bugs=6 data=5 usability=8 ui=8 a11y=5 offline=8 privacy=8 claude=8 perf=9 tests=7 code=7
SERIOUS: 2  MAJOR: 3  MINOR: 8
run-all: 6 files, 318 ok, 0 fail. Real Claude via FUELLOG_CLAUDE_KEY works (spend ~$0.09).
Coordinator check: both serious findings exist unchanged on live main (pre-existing, not regressions) → deploy allowed.

1. SERIOUS data: failed startup read wipes the day on next save. Startup `try { await loadAll(); } catch (e){ S.storeOK = false; }` renders empty S.days and keeps accepting entries; saveDay overwrites the stored day. Repro: 3 entries, one days openCursor throw (WebKit "Connection to Indexed Database server lost"), reopen → empty + misleading "Turn off private browsing" toast; tap water; reopen → only Water. Same for kv (S.saved=[] overwrites one-tap list). Fix: retry loadAll (drop dbp, reopen, 2–3 tries); else read-only (block all writes, "Couldn't open your log. Reload" banner); backstop saveDay merge-by-id when load not succeeded. Test with one injected read failure.
2. SERIOUS bugs/data: restoring a backup with malformed settings bricks the app: restoreText applies mergeSettings(o.settings) unchecked when the phone never saved settings (new-phone case). {"kind":"fuel-log-backup","days":[],"settings":{"bedtime":null}} → TypeError in cutoffMinutes inside render, saved to IDB, every reload stuck on "Opening your log…". Same root cause for stored settings. Fix: per-field validation in mergeSettings (finite in-range numbers, bedtime HH:MM, unit oz|ml, train.days array of 0–6, booleans), default per field; render try/catch with a safe fallback view reaching Settings → Backup. Test.
3. MAJOR a11y: 200% zoom (195 px) breaks: 66 px sideways scroll, SETTINGS tab off-screen, "Left today" numbers overlap, water buttons overflow, 220 kcal spills from Fuel Facts, titles wrap per letter-group; px fonts ignore iOS Larger Text; 9.5 px .left span, 10 px tags. Fix: wrap tabs/left strip/water row (or 2-row grid < ~260 px), min-width:0 + overflow-wrap:anywhere, clamp() big numbers, min text 12 px; rem + `font: -apple-system-body`. Test at 195 px: no sideways scroll, 4 tabs visible.
4. MAJOR usability: "Not now" on a pasted Supper Board meal drops it (case 'sbLater' shifts sbQ; only inbox meals return), contrary to README. Fix: keep paste payloads in sbQ so the banner offers them again, or rename to "Close" + toast.
5. MAJOR data: restore silently skips entries without id or with non-array items, toast doesn't mention them. Fix: stable id from hash(date+t+title), coerce items to [], report "N entries couldn't be read".
6. MINOR accuracy/bugs: parseAmount strips any trailing 1–12-letter word ("1.5k" → 1.5, "2k" → 2); item editor number fields turn unparseable to 0 silently. Fix: whitelist units (g, mg, oz, ml, cal, kcal, cup(s), serving(s)), k = ×1000 or reject; inline editor error.
7. MINOR usability: first run never asks for targets (silent 2,200/150/220/70). Fix: one-time "Set your targets" banner → target helper.
8. MINOR data: "Remove last" water (case 'undoWater') has no Undo. Pass undo callback like delEntry.
9. MINOR ui: label sheet "1 servings per container" (labelSheet) → plural().
10. MINOR accuracy: STD provolone lacks sodium (~150–200 mg/slice), Isopure 2 scoops lacks sodium (~300+ mg); built-in "Protein shake" 5 g carbs vs STD Premier 4 g — pick one.
11. MINOR ui: cleanItem cuts names at 80 / portions at 60 mid-word. Trim at word boundary + "…", or ask Claude for short names.
12. MINOR code/docs: README test list misses a11y/dates/numbers; README deploy line differs from CLAUDE.md; photo cost measured ~2–4 ¢ (descriptions 1.3–2.5 ¢), not 3–7 ¢; very long lines (STD_FOODS ~2,000 chars, templates > 600).
13. MINOR offline: failed-load toast says "Turn off private browsing" (fix with #1).

Real-Claude accuracy (app's own prompts, claude-opus-5-5, effort medium): banana 0%, Premier 0% kcal, Chipotle bowl 0% kcal, Starbucks grande 2% latte 0%, rendered label read exactly, Supper Board no-numbers recipe +7% kcal. Mean abs kcal error ~1.2%, max 7%. No real food photo tested (photo-estimate accuracy unmeasured).

Worked well: typed fractions, drinks/water/alcohol, late caffeine incl. 00:30, midnight rollover, edit/delete/Undo, Supper Board paste math and add-on, v:2 message, duplicates, escaping, label "1 1/2", 1568 px downscale, 529/offline queue, old-format backup tidy-up; year of data: load 117 ms, renders ≤ 10 ms; SW offline reload ~50 ms; dark mode good; contrast ≥ 5.5:1; no console errors.

Other: no CSP meta (defence in depth; limit connect-src); busy/rate retries every 45 s forever (add backoff); deleting a Supper Board entry keeps its id in sbImported so re-pasting says "Already logged" (consider unmarking on delete).

Top 5: safe startup load (#1); settings validation + render fallback (#2); 200% zoom layout + Dynamic Type + 195 px test (#3); restore repair/report, paste "Not now", water Undo (#4, #5, #8); tests + small fixes (#6, #7, #12).
