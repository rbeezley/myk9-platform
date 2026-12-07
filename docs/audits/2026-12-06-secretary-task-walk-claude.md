# Two-trial close-out walk (MYK9-1945, MYK9-2554)

**Run:** 2026-12-06, cloud session, local isolated stack (native Supabase), app built from `origin/main` a5cbf829, Playwright (Chromium).
**Show:** `ZZ Walk 1206a AKC - teardown me`, id `a2000000-0000-0000-0000-000000000001`, AKC, two trials, four classes, nine entries.

## How this differs from the walk's own script

- The stack is throwaway, so setup was done in SQL, not the wizard: the show, two trials, four classes and nine entries were cloned from the seeded Heartland Scent Work Classic. One cloned class has no dogs.
- Scoring (step 1) and posting/checking classes (step 2) were set in SQL. The app's current Finish tab has no release checkboxes (bulk release was retired in #4789), so step 2 as written no longer exists.
- Stripe legs skip on this stack, so no form owed money; the unpaid line (step 4) and refund line (step 5) were not exercised.
- Everything else was driven through the UI as `secretary@myk9t.com`.

## Results

| Step                                     | Result                  | What the screen said                                                                                                                                                                                    |
| ---------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1-2 score, post                          | not exercised in the UI | set in SQL (see above)                                                                                                                                                                                  |
| 3 Mark as submitted                      | pass                    | dialog "Mark results as submitted to AKC?"; history row "Marked submitted"; "Results are in. Next, close the show."; list line reads "Results file sent to AKC" (accepted wording, owner 2026-12-05)    |
| 4 unpaid line                            | not exercised           | no unpaid form on this stack                                                                                                                                                                            |
| 5 refund line                            | not exercised           | absent, as expected                                                                                                                                                                                     |
| 6 list top to bottom                     | pass                    | handler line, "Every class is posted", "3 classes with results to print", "Judge initials at end of day / 0 of 3 judge days initialled", Submit to AKC with "Due at AKC by Thu, Jan 28", Close the show |
| 7 close                                  | pass                    | dialog lists the same open lines as the list, **Close anyway**; show, both trials and classes read completed                                                                                            |
| 8 closed-open-lines note                 | pass                    | `[{"key":"to-print","count":3},{"key":"akc-results-file","count":null}]`, `reopen_reason` null, `closed_at` set, trials `status_before_close` = upcoming                                                |
| 9 score correction                       | pass                    | each result row keeps a **Fix** control on the closed show                                                                                                                                              |
| 9 entry edit                             | pass                    | **Change handler…** enabled                                                                                                                                                                             |
| 9 late entry                             | pass                    | register page says "Reopen the show to add a late entry."                                                                                                                                               |
| 9 class change                           | pass                    | **Change class…** disabled, "This entry has already run."                                                                                                                                               |
| 10 submission history from a closed show | not exercised           | the show was reopened before this check                                                                                                                                                                 |
| 11 reopen                                | pass                    | Reopen button disabled until a reason is typed; `status` published, `closed_at` null, `reopened_at` set, `reopen_reason` = "walk 1206a / Reopened by secretary@myk9t.com at ..."                        |
| 12 undo                                  | pass                    | button disabled until a reason; row keeps its place, "Undone by you ... Reason: walk 1206a"; list line returns to "Submit to AKC"                                                                       |

Parity check for MYK9-2810: with three classes posted but not printed, the Finish list ("3 classes with results to print") and the close step ("3 classes have results to print.") agree, and the close note records `to-print` 3. With classes not yet posted, both said "3 classes to post" / "3 classes are not posted yet." The initials line stays out of the close step until a class is printed, matching the list, where the line is informational until then.

## Findings

1. **The "Ready to close" chip contradicts the card below it.** On `?step=close` the header chip read "Ready to close" while the card beneath it said "Review before closing the show: 3 classes have results to print. No result submission has been recorded for this show." Cause: `summarizeCloseoutStatus` (`features/show-workbench/showCloseoutStatus.ts`) only reads reviews, refunds, pull flags, payments and incidents, not the lines the close step now lists. This is MYK9-1945's "three places count ready to close differently".
2. **Reopen stores an email, not a name.** The dialog says "Your reason is kept with your name and the time"; the stored text says "Reopened by secretary@myk9t.com". Minor; decided in 2026-11-25 as "person".
3. **The Finish tab badge keeps counting on a closed show** (it read 3 after closing).
4. **Entry Forms offers "Remove entry" ("Entered by mistake") on a scored entry of a closed show.** Not clicked. Whether the server refuses it was not checked.
5. **Show Desk on a closed show still shows "Before you publish, AKC still needs" and "Next: Print paperwork".** The cloned fixture lacks judges and event numbers, so the card may be a fixture artifact; the show was already published.

## Not covered

Unpaid and refund lines, the two release lines in a real judge-day flow, the Windows PC's run on the real site, and teardown (the whole stack is thrown away).
