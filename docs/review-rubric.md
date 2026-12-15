# Fuel Log review rubric (fixed: do not change between nights)

The independent reviewer scores each category 0–10 with evidence (file:line, test output, screenshot, or reproduced steps). Scores must be comparable night to night: judge the app as it is, against the anchors below, not against last night.

Overall = weighted mean, one decimal. The loop stops when Overall ≥ 9.1 **and** no category is below 8.0 **and** no open serious bug.

| # | Category | Weight | What is checked |
|---|---|---|---|
| 1 | Nutrition accuracy | 15 | Totals math, rounding, servings/mult, water from drinks, caffeine and bedtime cutoff, alcohol standard drinks, built-in drinks and standard foods' numbers, Supper Board payload math, Claude prompts for photos/labels/descriptions. With a working key: real estimates of ~5 known foods/labels vs. label truth (report % error). |
| 2 | Bugs and correctness | 15 | Reproduced defects, console errors, broken flows, edge cases. |
| 3 | Data safety | 12 | No lost entries; IndexedDB failures surfaced; backup/restore/merge; migrations; offline queue; undo. |
| 4 | Usability | 12 | Taps to log common things, clarity of wording, error messages, first-run, empty states, quick add / one tap, Supper Board paste/inbox. |
| 5 | Visual design / UI | 8 | Layout at 390 px and 320 px, consistency, hierarchy, dark mode if present, no overflow. |
| 6 | Accessibility | 8 | Labels, roles, focus order, contrast, tap size ≥ 44 px, large text (200%), reduced motion. |
| 7 | Offline, PWA and iOS | 7 | Service worker, updates reaching Home Screen apps, storage persistence, standalone mode quirks. |
| 8 | Privacy and security | 7 | API key handling, XSS/escaping, payload validation, Firebase rules and data, what leaves the phone. |
| 9 | Claude cost and errors | 5 | Image size, tokens, retries, timeouts, offline/busy handling, model choice. |
| 10 | Performance | 4 | Load time, render cost with a year of data, history/search speed. |
| 11 | Tests | 4 | Coverage of the flows above, determinism. |
| 12 | Code health and docs | 3 | Readability of the single file, dead code, README honesty. |

Anchors for every category:
- **10**: nothing a careful expert would change; tested; delightful.
- **8**: solid; only minor polish items; no bugs a user would hit in normal use.
- **6**: works but with real friction, gaps, or bugs a user would hit occasionally.
- **4**: frequent problems or a significant missing piece.
- **≤2**: broken or unsafe.

Severity for findings: **serious** (loses or corrupts data, wrong numbers logged, security hole, a main flow broken), **major** (a user would hit it and be annoyed), **minor** (polish).

The reviewer also lists anything important that isn't covered by these categories ("Other").

Report format (send to the coordinator, and nothing else is changed in the repo):
```
SCORES date=YYYY-MM-DD overall=X.X accuracy=X bugs=X data=X usability=X ui=X a11y=X offline=X privacy=X claude=X perf=X tests=X code=X
SERIOUS: n  MAJOR: n  MINOR: n
<numbered findings: severity, category, evidence, suggested fix>
<Other>
<top 5 changes that would raise the score most>
```
