# Request budgets (MYK9-3228)

`requestBudgets.json` holds the most Supabase API requests one browser may make in each workflow window of
`e2e/isolated/requestBudgets.spec.ts`. Browser preflights (OPTIONS) are counted apart and not budgeted.

- `exhibitor-run-schedule` opens today's show-day fixture show (a closed Ringside gate would make a tiny count); judge-open-class uses the judge-assigned class 031. First numbers measured 2026-12-18 on the isolated stack with the seeded demo data (secretary, judge and
  exhibitor fixture accounts), main at b82ab270 (includes MYK9-3222 heartbeats and MYK9-3221 message batching,
  not yet deployed). Each ceiling is the highest measured run plus 25%: runs of the same walk differ by about 10%.
- `targetApi` is the owner's goal (under 60 in the first minute). The ceilings are not the goal: when a change
  lowers a count, lower the ceiling in the same PR. Never raise one without saying why in the PR.
- `exhibitor-returning-reload` lowered 163 -> 145 (MYK9-3275): My Entries no longer re-saves every entered show on a
  reload it saved in the last 10 minutes. CI measured 116 (was 177), so 116 plus 25%.
- `secretary-returning-reload` lowered 155 -> 132 (MYK9-3550): a reload keeps the saved people directory (one
  `people_directory_stamp` call replaces its count and pages). Measured 105, plus 25%.
- `secretary-returning-reload` lowered 132 -> 130 (MYK9-3606): the account's favorites are read once
  instead of once per change of the watched show list. Measured 103 (was 105), plus 25%.
- Measure: `REQUEST_BUDGET_REPORT=1` writes `request-budgets.json` (with suggested budgets) and does not fail.

- A `*-first-minute` window starts when sign-in starts and closes exactly 60 s later; the screen check runs after it closes, so
  its own requests are never counted. Every window must name its screen (`path` and a content marker that proves seeded
  data is showing, not an empty replica); the spec throws for a window with none.
- Announcements are loaded at startup and shown on the Ringside screen ("Messages and announcements"), so they are counted
  inside `exhibitor-run-schedule`. `exhibitor-show-messages` is the exhibitor's message page for a show (`/messages/:showId`).
