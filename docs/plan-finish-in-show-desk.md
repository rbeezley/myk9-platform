# A class finishes on Show Desk; the Results tab becomes Finish

> **Status:** Active

Tracking: MYK9-2693 (with MYK9-2705; MYK9-2711 tab rename noted). Decisions: the owner's brainstorm of 2026-12-02, numbered as in MYK9-2693's description and quoted in its comments. They are not re-opened here. Layouts: the "Simpler · Show Desk" and "Simpler · Finish" boards on the design canvas linked from the issue. The issue names this file `plan-results-tab-organization.md`; this is that plan.

**Supersedes** in [`plan-results-tab-redesign.md`](plan-results-tab-redesign.md) (2026-10-06): decision 1 ("a class lives on Overview until scoring is complete, then on Results"), Phase 4 (the Results class list, detail, "Next action" column, "Print all ready") and Phase 5 (Overview hands finished classes to Results). Its Phase 2 (the per-judge-per-day sign-off storage) and Phase 3 (the stored check) stand and are reused. That plan is flipped to `Complete` and archived in PR 3.

## The existing design, and why it is that way

- **Results has its own class list** because of MYK9-1031 part 1 (#2791, `git log -S ResultsClassList`): no tab showed the scores, so Results was rebuilt as a `MasterDetailLayout` class list with a per-class detail (check, release, print, initials). The class "changed tab once", at scoring complete. MYK9-2072 (#4000) later added tick boxes and "Release checked classes".
- **Show Desk's after-scoring steps are status only** because of MYK9-1032 and MYK9-1319. On 2026-10-20 the owner chose Option 1 (Show Desk's focused class owns the class end to end), on the condition that `ResultsClassDetail` mount as-is. It could not, so MYK9-1319 shipped Option 2 (#3192): `classChecklist.ts` `resultsItem` drops the paperwork row, `classStepActions.ts` sends initials to "Open on Results", and `ClassChecklistSection.tsx` ends in a "Continue on Results" link.
- **Result: two class lists.** The secretary finds a finished class on Results below the Judges box and the Finish list. "Print →" and "Print all ready" do not print, and a results sheet is recorded through "Record as printed" (MYK9-2638 walk, 2026-12-01).
- **The judges box counts the whole show.** `judgeReview.ts` `judgeProgress` reads "N of M judges initialled" across days, and `buildJudgeReviews` counts a class whose day never "finishes" (no dogs ran) as not done, which is MYK9-2705. `judgeRecord.ts` already builds one record per judge per day.

## The shape, decision by decision

**D1. Class work folds into Show Desk.** The release controller moves out of `ResultsTab.tsx` into one hook (PR 1) that Show Desk's focused class calls (PR 2). There is one release path (MYK9-1318): the hook wraps the unchanged `releaseClassRow`, `useClassRowSyncState`, `useClassUnsyncedScores`, `useReleaseResults`, `useUnreleaseResults` and `useResultsVerifiedMutations`. Data shape: Show Desk already mounts the three reads `useResultsTabData` combines (`useShowDeskScheduleRead`, `useSecretaryShowEntriesQuery`, `useShowClassPaperwork`), so the hook builds the one class's `ResultsClassRow` from the same cached queries through `buildResultsClassRows`. No second whole-show network read.

**D2. Judge initials once per judge per day, on Finish.** Show Desk's `judge-signature` step stays status only. Its "Open on Results" action is removed, and its text tells her where to go ("Initials: on Finish, end of Pat's day").

**D3. "Release checked classes" goes.** `BulkReleaseBar.tsx`, `useBulkRelease.ts` and the ticks in `ResultsClassList` are deleted in PR 3. It is not ported to Show Desk's bulk bar.

**D4. Results sheet and labels print through `ClassPrintPanel`.** `classChecklist.ts`'s `resultsItem` becomes a plain `printItem` with its paperwork row attached, so `results-sheet` and `result-labels` open the panel through the existing step-bar `print` action. The panel records the print when the dialog closes, and "Mark not printed" corrects it. The `CockpitPaperworkRow` "Record as printed" branch stays only for callers without `onPrint`; no Results caller is left in PR 3.

**D5. One print button per judge per day.** `ResultsJudgeProgress` becomes one row per `JudgeRecord` (judge × day), with one button whose label follows the day: "Print results so far" (quiet, still judging), "Print results for initials" (last class done), "Record initials" (printed), "Judge's record" plus a quiet "Print again" (initialled). "Print every judge's results" goes; the packet panel's "Every judge" picker covers it.

**D6. One button posts, then prints.** On a complete, unposted class, the hook's `release` resolves `{kind: 'released'}`, and only then does Show Desk open `ClassPrintPanel` with `['results-sheet']`. A failed or refused release opens nothing. Printing or previewing a posted class calls no release.

**D7. The rule is MYK9-2709's.** This plan adds no visibility branch. It builds on the single rule (#4728, #4730) and on PR #4729, which removes `hideBlockedReason`'s preset branch.

**D8. Results is renamed "Finish" in PR 3.** Only the label in `SHOW_TABS`, the breadcrumb, `pageDirectory.ts`, the help text and the guide change. The id `results`, the address `/shows/:id/results` and the order stay. MYK9-2711 (About → Details) is the same file and the same label test, so it may join PR 3.

**D9. Simpler Show Desk on a finished class.** The class steps (`ClassStepBar`) collapse to one line with "Show steps". The scores table (`ResultsTable`, extracted from `ResultsClassDetail.tsx`) follows the class name in place of the entries table, so there is one list, not two. Below it a bar stays at the bottom of the screen with the question "Do the scores match the judge's sheets?" and the one button. Undo check, Hide results, the coin flip and Fix score stay reachable from the class's menu or rows. The control count must not rise above the MYK9-1298 baseline (36 at 1280px). "Continue on Results" is removed.

**D10. Simpler Finish.** One numbered list in work order: the Finish list (MYK9-1945, unchanged counts), with the judges' rows inside the initials step, grouped by day and counted in judge-days. The Nationals leaderboard link stays on a Nationals show. A line that counts classes ("2 classes to post") opens Show Desk filtered to exactly those classes, using a `class=` list param on Show Desk. That is the same explicit-set form Entry Forms already takes from `writeCockpitScope`. MYK9-2705 folds in here: a class with no dogs expected counts as done for its judge's day and asks for no initials.

**D11. The screen says "Post".** MYK9-2709's PR 4 does the rename. New strings in this plan are written as "Post" ("Post and print results", "2 classes to post"). Code names (`release`, `results_released_at`) do not change.

## Delete, do nothing, or link

This plan is mostly a deletion. Doing nothing leaves two class lists and Print controls that do not print. A link already exists ("Continue on Results"), and it is the problem: it sends a show-day task off the page where the class is run. The fold removes, in PR 3:

- `ResultsClassList.tsx`, `ResultsClassDetail.tsx` (its table moves), `ResultsPrimaryWork.tsx`, `ResultsTabToolbar.tsx`, `BulkReleaseBar.tsx`, `useBulkRelease.ts`, `resultsNextAction.ts` (if nothing else imports it), the `MasterDetailLayout` on Results;
- "Print all ready", "Release checked classes", "Print every judge's results" and "Continue on Results";
- the whole-show "N of M judges" count (`judgeProgress`).

Nothing new is added. A Show Desk class filter param is the only new surface, and it replaces Results' own `?left=` filtering.

## Sequencing

**First:** MYK9-2709's PR #4729 (open, branch `claude/myk9-2709-no-visibility-ui`) and its PR 4 (Release → Post wording) both merge. #4729 touches these files that this plan also edits: `features/results-tab/ResultsTab.tsx`, `ResultsTabToolbar.tsx`, the eight `ResultsTab.*.test.tsx` files (`bulkRelease`, `carriedClass`, `coinFlip`, `hide`, `leaderboard`, `placement`, `realReplica`, `releaseRace`) and `ResultsTab.test.tsx`, `show-closeout/__tests__/whatIsLeft.test.ts` and `callSites.test.ts`, `test/e2e/secretary/resultsTabJourney.spec.ts`, `docs/user-guides/secretary-guide.md`, `supabase/functions/_shared/askq/documentAssets.ts` and `scripts/qa/guide-screenshot-screens.json`. PR 4 will touch the button and Finish-list strings in `ResultsClassDetail.tsx`, `ResultsPrimaryWork.tsx`, `finishList.ts` and `whatIsLeft.ts`. PR 1 here waits for both, and rebases on `main` before it opens. No PR here adds a migration.

### PR 1: extract the class-results hook (no behaviour change)

- New `features/results-tab/useClassResultsControl.ts`. It holds everything `ResultsTab.tsx` now owns for one class: `releaseDeps`, `handleRelease`, `handleHide`, `checkGeneration` with undo-check, `releaseBlockedReason`, `verifyBlockedReason`, `classRowSending`, the busy flags and the coin-flip open state. `ResultsTab.tsx` calls it and keeps no copy. `useBulkRelease` takes its `releaseDeps` from the hook until PR 3 deletes it.
- `handleRelease` returns the outcome (D6 needs it). The toasts stay as they are.
- Must keep passing unchanged: `releaseClassRow.test.ts`, `useClassRowSyncState.test.tsx`, `ResultsTab.releaseRace`, `.hide`, `.coinFlip`, `.realReplica`, `.bulkRelease`, `.carriedClass`, `.placement`, `.leaderboard`, `ResultsTab.test.tsx`, the four `ResultsClassDetail.*.test.tsx`, `useRecordCoinFlip.test.tsx`. New: `useClassResultsControl.test.tsx` (gates offline, unsynced, check taken back mid-release, hide refused while releasing).

### PR 2: Show Desk posts, prints and shows the steps on one line

- `useClassResultsRow.ts` (one class's row from the shared reads), and `ClassResultsTable.tsx` (moved out of `ResultsClassDetail.tsx`, which imports it until PR 3).
- `classChecklist.ts`: `resultsItem` → `printItem` with the row. `classStepActions.ts`: drop `resultsHref` and the "Open on Results" case. `ClassChecklistSection.tsx`: remove "Continue on Results" and add the collapsed "Show steps" line on a finished class. `SecretaryCockpitFocusedClass.tsx`: scores after the class name, then the post-and-print bar, with Hide, Undo check and the coin flip in the class menu. `ClassPrintPanel.tsx` unchanged.
- Tests: update `classChecklist`, `classStepActions`, `ClassChecklistSection`, `ClassChecklistUsage` and `SecretaryCockpitFocusedClass` (incl. `.compact`, `.guards`) to the new steps. `git log -S "Continue on Results"` and `-S "Open on Results"` first. Move the behaviours pinned by `ResultsClassDetail.releaseChip`, `.releasedSaving` (MYK9-2694), `.toastLift` and `.verifiedBy` into focused-class tests before PR 3 deletes the originals. New: posting opens the results sheet only on success; a reprint or preview posts nothing; the control count is ≤ the baseline.
- Walk it (Testing below) before PR 3 starts.

### PR 3: Results becomes Finish

- `ResultsTab.tsx` keeps: refresh alert, show-stats link, Nationals link and board, `ResultsPackets` (the Finish list with the judge rows in its initials step), Submit, Close. Delete the files listed under "Delete" and the tests that only cover them (`ResultsTab.bulkRelease.test.tsx`; `resultsNextAction.test.ts` if the module goes). `git log -S` each assertion first; none of the release tests is deleted to make the move work.
- `resultsTabRoutes.ts`: a `classId` link (Show Desk, alerts, `judgeSignOffActions.ts`, `showMapActions.ts`, bookmarks) redirects to `getShowDeskClassHref` with the row's `trialDate`, and a `?left=` link redirects to Show Desk with that line's class set. `getCockpitResultsControlHref` callers that mean a class move to `getShowDeskClassHref`.
- `cockpitRoutes.ts`: the `class=` list param on `CockpitUrlState`, with a "Showing the classes behind …" line and "Show all classes". `finishList.ts`: class-counting lines link there.
- `ResultsJudgeProgress.tsx` and `judgeReview.ts`: rows per judge-day, `judgeProgress` deleted, the MYK9-2705 rule (empty class = done). `ResultsJudgeSignOff.tsx` and `judgeSignOffGroup.ts` move from the class detail into the judge-day row.
- `showManagementSections.ts` "Finish" (and "Details" if MYK9-2711 joins), `pageDirectory.ts`, breadcrumb, `CockpitResultsHandoff.tsx` copy, the secretary guide, AskQ assets (regenerate) and video scripts. `docs/INTENT.md` six phases: initials move to "After", and "cross-class list" leaves the After home.
- Tests: a render test pins the tab labels; `judgeReview.test`/`ResultsJudgeProgress.test` cover Pat's day with one empty class; `whatIsLeft.test.ts` and `ResultsFinishRow*.test.tsx` keep passing; `resultsTabJourney.spec.ts` follows Show Desk post → print → Finish initials → judge's record.

## Owner questions still open

None.

## Testing phase

- [ ] Unit, per PR, as listed above; `pnpm vitest run --sequence.shuffle`, `pnpm typecheck`, `pnpm lint`, and `pnpm qa:code-quality-ratchet` (PR 2 adds to `SecretaryCockpitFocusedClass.tsx` and `ClassChecklistSection.tsx`).
- [ ] PR 1: no visible change. A spot-check of Release and Hide on Results is enough.
- [ ] Browser walk after PR 2 and again after PR 3, on the practice show `b46af698-f2fe-4c9c-9450-612ff00d1eb2`, at 1366×768 and 375px:
  - [ ] Sunday Container Novice A on Show Desk: steps on one line, scores after the name, the bar in view, "Post and print results" posts and opens the results sheet; closing the dialog records it; result labels print from the same panel; a second print posts nothing.
  - [ ] Pat Donovan's three Sunday classes (Container Novice B has no dogs): his Sunday row reads done once the two that ran are initialled.
  - [ ] Anthony Ginter: his own row per day, independent of Pat's.
  - [ ] Finish (PR 3): the heading and first open step are visible without scrolling at 1366×768; "N classes to post" opens Show Desk showing exactly those classes; an old `/results?classId=` link lands on that class on Show Desk; the tab row reads Show Desk · Entry Forms · Finish · Reports · About/Details.
  - [ ] Offline: Post says it needs a connection; printing still works.

## Not included

New pages, sheets or dialogs; the posting rule (MYK9-2709); what the Finish list counts, Submit and Close (MYK9-1945); bulk posting on Show Desk.

## Risks

- The release path has had sync and stale-check bugs (MYK9-1445, MYK9-2694). PR 1 has no UI change so a regression is attributable.
- Show Desk's focused class is the densest panel. Every control D9 adds replaces one.
- Clubs in mock shows learn "Results" now. The rename lands with PR 3, not before.
