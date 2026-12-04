# A class finishes on Show Desk; the Results tab becomes Finish

> **Status:** Active

Tracking: MYK9-2693 (with MYK9-2705; MYK9-2711 tab rename noted). Decisions: the owner's brainstorm of 2026-12-02, numbered as in MYK9-2693's description and quoted in its comments. They are not re-opened here. Layouts: the "Simpler · Show Desk" and "Simpler · Finish" boards on the design canvas linked from the issue. The issue names this file `plan-results-tab-organization.md`; this is that plan.

**Supersedes** in [`plan-results-tab-redesign.md`](archive/plan-results-tab-redesign.md) (2026-10-06): decision 1 ("a class lives on Overview until scoring is complete, then on Results"), Phase 4 (the Results class list, detail, "Next action" column, "Print all ready") and Phase 5 (Overview hands finished classes to Results). Its Phase 2 (the per-judge-per-day sign-off storage) and Phase 3 (the stored check) stand and are reused. That plan is flipped to `Complete` and archived in PR 3.

## The existing design, and why it is that way

- **Results has its own class list** because of MYK9-1031 part 1 (#2791, `git log -S ResultsClassList`): no tab showed the scores, so Results was rebuilt as a `MasterDetailLayout` class list with a per-class detail (check, release, print, initials). The class "changed tab once", at scoring complete. MYK9-2072 (#4000) later added tick boxes and "Release checked classes".
- **Show Desk's after-scoring steps are status only** because of MYK9-1032 and MYK9-1319. On 2026-10-20 the owner chose Option 1 (Show Desk's focused class owns the class end to end), on the condition that `ResultsClassDetail` mount as-is. It could not, so MYK9-1319 shipped Option 2 (#3192): `classChecklist.ts` `resultsItem` drops the paperwork row, `classStepActions.ts` sends initials to "Open on Results", and `ClassChecklistSection.tsx` ends in a "Continue on Results" link.
- **Result: two class lists.** The secretary finds a finished class on Results below the Judges box and the Finish list. "Print →" and "Print all ready" do not print, and a results sheet is recorded through "Record as printed" (MYK9-2638 walk, 2026-12-01).
- **The judges box counts the whole show.** `judgeReview.ts` `judgeProgress` reads "N of M judges initialled" across days, and `buildJudgeReviews` counts a class whose day never "finishes" (no dogs ran) as not done, which is MYK9-2705. `judgeRecord.ts` already builds one record per judge per day.

## The shape, decision by decision

**D1. Class work folds into Show Desk.** The release controller moves out of `ResultsTab.tsx` into one hook (PR 1) that Show Desk's focused class calls (PR 2). There is one release path (MYK9-1318): the hook wraps the unchanged `releaseClassRow`, `useClassRowSyncState`, `useClassUnsyncedScores`, `useReleaseResults`, `useUnreleaseResults` and `useResultsVerifiedMutations`. Data shape: Show Desk already mounts the three reads `useResultsTabData` combines (`useShowDeskScheduleRead`, `useSecretaryShowEntriesQuery`, `useShowClassPaperwork`), so the hook builds the one class's `ResultsClassRow` from the same cached queries through `buildResultsClassRows`. No second whole-show network read. The read must keep Results' refresh behaviour: `useResultsTabData` calls `useSecretaryShowEntriesQuery` with `rereadOnMount: true` and invalidates on every `replicatedEntriesTable` notice, and Show Desk's own call (`ShowWorkbenchShowDeskPage.tsx`) does neither. So the shared read carries both, or an offline Fix would not reach Show Desk's scores table.

**D2. Judge initials once per judge per day, on Finish.** Show Desk's `judge-signature` step stays status only. Its "Open on Results" action is removed, and its text tells her where to go ("Initials: on Finish, end of Pat's day").

**D3. "Release checked classes" goes.** `BulkReleaseBar.tsx`, `useBulkRelease.ts` and the ticks in `ResultsClassList` are deleted in PR 3. It is not ported to Show Desk's bulk bar.

**D4. Results sheet and labels print through `ClassPrintPanel`.** `classChecklist.ts`'s `resultsItem` becomes a plain `printItem` with its paperwork row attached, so `results-sheet` and `result-labels` open the panel through the existing step-bar `print` action. The panel records the print when the dialog closes, and "Mark not printed" corrects it. The `CockpitPaperworkRow` "Record as printed" branch stays only for callers without `onPrint`; no Results caller is left in PR 3.

**D5. One print button per judge per day.** `ResultsJudgeProgress` becomes one row per `JudgeRecord` (judge × day), with one button whose label follows the day: "Print results so far" (quiet, still judging), "Print results for initials" (last class done), "Record initials" (printed), "Judge's record" plus a quiet "Print again" (initialled). "Print every judge's results" goes; the packet panel's "Every judge" picker covers it. Today `ResultsPackets` passes only `judgeKey` to the review packet (`JudgeReviewPanelBody` prints the judge's whole show), and the print's completion stays inside the panel. So the request gains `day`, and the panel returns the printed selection (`{judgeKey, day}`) when the print dialog closes. Only that judge-day advances to "Record initials". Opening the preview advances nothing. The advance lives in the page's state, like today's packet print. After a reload the row reads "Print results for initials" again, with "Record initials" still offered as a quiet link.

**D6. One button posts, then prints.** On a complete, unposted class, the hook's `release` resolves `{kind: 'released'}`, and only then does Show Desk open `ClassPrintPanel` with `['results-sheet']`. A failed or refused release opens nothing. Printing or previewing a posted class calls no release.

**D7. The rule is MYK9-2709's.** This plan adds no visibility branch. It builds on the single rule (#4728, #4730) and on PR #4729, which removes `hideBlockedReason`'s preset branch.

**D8. Results is renamed "Finish" in PR 3.** Only the label in `SHOW_TABS`, the breadcrumb, `pageDirectory.ts`, the help text and the guide change. The id `results`, the address `/shows/:id/results` and the order stay. MYK9-2711 (About → Details) already merged (#4763); PR 3 extends its label test.

**D9. Simpler Show Desk on a finished class.** The class steps (`ClassStepBar`) collapse to one line with "Show steps". The scores table (`ResultsTable`, extracted from `ResultsClassDetail.tsx`) follows the class name in place of the entries table, so there is one list, not two. Below it a bar stays at the bottom of the screen with the question "Do the scores match the judge's sheets?" and the one button. Undo check, Hide results, the coin flip and Fix score stay reachable from the class's menu or rows. The control count must not rise above the MYK9-1298 baseline (36 at 1280px). "Continue on Results" is removed.

**D10. Simpler Finish.** One numbered list in work order: the Finish list (MYK9-1945, unchanged counts), with the judges' rows inside the initials step, grouped by day and counted in judge-days. The Nationals leaderboard link stays on a Nationals show. A line that counts classes ("2 classes to post") opens Show Desk filtered to exactly those classes, using a `class=` list param on Show Desk. That is the same explicit-set form Entry Forms already takes from `writeCockpitScope`. MYK9-2705 folds in here, and two cases stay distinct. (a) A **confirmed-empty** class (`isClassConfirmedEmpty`: no entries, no run list) is finished for its judge's day, as `classifyJudgeDays` already says, and owes no initials. (b) A class whose dogs were **all absent** still owes initials, as `buildResultsClassRows`' `signOffOnly` keeps it. Both are read from the shared classifier, and Finish adds no rule of its own. PR 3 first reads Container Novice B's facts on b46af698 (entry count, run list, status, wrap-up status) to see which case it is, and why `buildJudgeReviews` still counted it as not done.

The initials step is shown whenever it has judge-day rows, even before any class needs initials. Today `finishList.ts` `itemFor` drops the `judge-sign-off` line until something is due, which would hide "Print results so far". The step's state does not turn due early: it reads open only once a judge-day is due.

**D11. The screen says "Post".** MYK9-2709's PR 4 does the rename. New strings in this plan are written as "Post" ("Post and print results", "2 classes to post"). Code names (`release`, `results_released_at`) do not change.

## Delete, do nothing, or link

This plan is mostly a deletion. Doing nothing leaves two class lists and Print controls that do not print. A link already exists ("Continue on Results"), and it is the problem: it sends a show-day task off the page where the class is run. The fold removes, in PR 3:

- `ResultsClassList.tsx`, `ResultsClassDetail.tsx` (its table moves), `ResultsPrimaryWork.tsx`, `ResultsTabToolbar.tsx`, `BulkReleaseBar.tsx`, `useBulkRelease.ts`, `resultsNextAction.ts` (if nothing else imports it), the `MasterDetailLayout` on Results;
- "Print all ready", "Release checked classes", "Print every judge's results" and "Continue on Results";
- the whole-show "N of M judges" count (`judgeProgress`).

Nothing new is added. A Show Desk class filter param is the only new surface, and it replaces Results' own `?left=` filtering.

## Sequencing

**First (done):** MYK9-2709 merged in full (#4728, #4729, #4730, #4748) and was deployed 2026-12-03 at `044b828c6a`. MYK9-2711 (About → Details) merged separately as #4763, so PR 3 renames only Results. Each PR here starts from current `main`. No PR here adds a migration.

### PR 1: extract the class-results hook (no behaviour change)

- New `features/results-tab/useClassResultsControl.ts`. It holds everything `ResultsTab.tsx` now owns for one class: `releaseDeps`, `handleRelease`, `handleHide`, `checkGeneration` with undo-check, `releaseBlockedReason`, `verifyBlockedReason`, `classRowSending`, the busy flags and the coin-flip open state. `ResultsTab.tsx` calls it and keeps no copy. `useBulkRelease` takes its `releaseDeps` from the hook until PR 3 deletes it.
- `handleRelease` returns the outcome (D6 needs it). The toasts stay as they are.
- Must keep passing unchanged: `releaseClassRow.test.ts`, `useClassRowSyncState.test.tsx`, `ResultsTab.releaseRace`, `.hide`, `.coinFlip`, `.realReplica`, `.bulkRelease`, `.carriedClass`, `.placement`, `.leaderboard`, `ResultsTab.test.tsx`, the four `ResultsClassDetail.*.test.tsx`, `useRecordCoinFlip.test.tsx`. New: `useClassResultsControl.test.tsx` (gates offline, unsynced, check taken back mid-release, hide refused while releasing).

### PR 2: Show Desk posts, prints and shows the steps on one line

- `useClassResultsRow.ts` (one class's row from the shared reads), and `ClassResultsTable.tsx` (moved out of `ResultsClassDetail.tsx`, which imports it until PR 3).
- `classChecklist.ts`: `resultsItem` → `printItem` with the row. `classStepActions.ts`: drop `resultsHref` and the "Open on Results" case. `ClassChecklistSection.tsx`: remove "Continue on Results" and add the collapsed "Show steps" line on a finished class. `SecretaryCockpitFocusedClass.tsx`: scores after the class name, then the post-and-print bar. As built (PR 2 review): Hide sits in the bar beside the button on a posted class, Undo check in the "Scores checked by" line, and "Change coin-flip order" under the scores, where Results already had them; each replaces a Results control rather than adding one, and putting them in the class menu would mean lifting the class's release control out of the checklist section. The entries table stays on a finished class behind a closed "Entries and run order" disclosure, because its row menu (change handler, armband label, details) has no other home on Show Desk and it stands in when the scores cannot be read. The judge-signature step names where initials are recorded. `ClassPrintPanel.tsx` unchanged.
- Tests: update `classChecklist`, `classStepActions`, `ClassChecklistSection`, `ClassChecklistUsage` and `SecretaryCockpitFocusedClass` (incl. `.compact`, `.guards`) to the new steps. `git log -S "Continue on Results"` and `-S "Open on Results"` first. Move the behaviours pinned by `ResultsClassDetail.releaseChip`, `.releasedSaving` (MYK9-2694), `.toastLift` and `.verifiedBy` into focused-class tests before PR 3 deletes the originals. New: posting opens the results sheet only on success; a reprint or preview posts nothing; the control count is ≤ the baseline. Move the correction assertion of `ResultsTab.realReplica.test.tsx` (a replica write reaches the scores without a reload) into a Show Desk real-replica test, so the offline-first guarantee is pinned on Show Desk before PR 3 deletes the Results table.
- Walk it (Testing below) before PR 3 starts.

### PR 3: Results becomes Finish

**Split (2026-12-03).** Recording initials lived only in the class detail that PR 3 deletes, so PR 3 lands as two PRs. **PR 3a** builds the judge-day rows first: one row per judge per day with the D5 button, `day` and the printed selection on the review packet, the sign-off controls moved into the row, `judgeProgress` deleted, and the Finish list's initials line linking to the rows (`#judge-days`). A finished class with no judge set gets a row of its own that records its initials, since it has no packet or record to print. **PR 3b** does the rest: the deletion, the redirects, the `class=` filter, the rename, and nesting the judge rows inside the Finish list's initials step, with that step shown whenever it has judge-day rows. The nesting and the step's visibility wait for 3b because they edit `ResultsFinishRow.tsx`, which #4775 (MYK9-2704) holds. Container Novice B on b46af698 (Sun, Dec 6) is case (a): no entries, status Completed. MYK9-2705 already counts it as done.

- `ResultsTab.tsx` keeps: refresh alert, show-stats link, Nationals link and board, `ResultsPackets` (the Finish list with the judge rows in its initials step), Submit, Close. Delete the files listed under "Delete" and the tests that only cover them (`ResultsTab.bulkRelease.test.tsx`; `resultsNextAction.test.ts` if the module goes). `git log -S` each assertion first; none of the release tests is deleted to make the move work.
- `resultsTabRoutes.ts`: a `classId` link meant for class work (Show Desk, alerts, `showMapActions.ts` `review-results`, bookmarks) redirects to `getShowDeskClassHref` with the row's `trialDate`. A class-work `?left=` link (`unreleased`, `to-print`) redirects to Show Desk with that line's class set. Initials links stay on Finish: `judgeSignOffActionsForClassNode` (collect-judge-signature) and the legacy `?left=akc-judge-initials` / `ukc-judge-signature` / `asca-judge-signature` links land on the Finish initials step (anchor) for that judge's day. Show Desk redirects are only for class work. A registry-wide initials `?left=` bookmark with no judge lands on the registry's initials step, not on one judge-day (plan review round 2). `getCockpitResultsControlHref` callers that mean a class move to `getShowDeskClassHref`.
- `cockpitRoutes.ts`: the `class=` list param on `CockpitUrlState`, with a "Showing the classes behind …" line and "Show all classes". `finishList.ts`: class-counting lines link there.
- `ResultsJudgeProgress.tsx` and `judgeReview.ts`: rows per judge-day, `judgeProgress` deleted, and the MYK9-2705 rule from the shared classifier (D10 cases a and b). `finishList.ts`: the initials step stays visible with judge-day rows before anything is due (D10). `ResultsPackets.tsx`, `JudgeReviewPanelBody.tsx`: `day` in the request, and the printed selection on completion (D5). `ResultsJudgeSignOff.tsx` and `judgeSignOffGroup.ts` move from the class detail into the judge-day row.
- `showManagementSections.ts` "Finish", `pageDirectory.ts`, breadcrumb, `CockpitResultsHandoff.tsx` copy, the secretary guide, AskQ assets (regenerate) and video scripts. `docs/INTENT.md` six phases: initials move to "After", and "cross-class list" leaves the After home.
- Tests: a render test pins the tab labels. `judgeReview.test` and `ResultsJudgeProgress.test` cover a judge-day with one confirmed-empty class (done) and one with every dog absent (owes initials). The Finish list test covers a show where every judge is still judging: the step shows "Print results so far" and is not due. A packet test checks that printing Sunday advances only Sunday and that a preview advances nothing. The printed selection reports only the judge-days the print completed: none for a partial packet ("Print results so far"), one for a final individual packet, and every judge-day it included for an "Every judge" packet (plan review round 2). Route tests check that collect-judge-signature and the legacy initials `?left=` keys land on Finish, and that class-work links land on Show Desk. In addition: `whatIsLeft.test.ts` and `ResultsFinishRow*.test.tsx` keep passing; `resultsTabJourney.spec.ts` follows Show Desk post → print → Finish initials → judge's record.

## Owner questions still open

None.

## Testing phase

Each PR's checks run on that PR alone. Every PR runs `pnpm vitest run --sequence.shuffle`, `pnpm typecheck` and `pnpm lint`. PR 2 also runs `pnpm qa:code-quality-ratchet`, because it adds to `SecretaryCockpitFocusedClass.tsx` and `ClassChecklistSection.tsx`. Walks use the practice show `b46af698-f2fe-4c9c-9450-612ff00d1eb2` at 1366×768 and 375px.

**Fresh data per post-and-print walk.** Posting a class that is already posted proves nothing. Before each walk, reset Container Novice A (Hide results, Undo check, Mark not printed on both sheets). Or use another complete, unposted class, and name it in the PR.

- [ ] **PR 1** (unit tests listed under PR 1): Release and Hide on one class on Results behave as before. Nothing else changes.
- [ ] **PR 2** (unit tests listed under PR 2; Results still has its class list):
  - [ ] Container Novice A on Show Desk, after the reset:
    - [ ] the steps sit on one line, the scores follow the name and the bar stays in view;
    - [ ] "Post and print results" posts the class and opens the results sheet;
    - [ ] closing the dialog records the print;
    - [ ] result labels print from the same panel;
    - [ ] a second print posts nothing.
  - [ ] Offline, Post says it needs a connection and printing still works.
  - [ ] A score fixed offline shows in Show Desk's scores table without a reload.
- [ ] **PR 3** (unit tests listed under PR 3; judge-day checks belong here):
  - [ ] Finish shows its heading and first open step without scrolling at 1366×768.
  - [ ] Pat Donovan:
    - [ ] his Sunday is one row, which reads done once the classes that owe initials are initialled;
    - [ ] Container Novice B's case (D10 a or b) is recorded in the PR.
  - [ ] Anthony Ginter has his own row per day.
  - [ ] Printing Pat's Sunday advances only Sunday, and a preview advances nothing.
  - [ ] "N classes to post" opens Show Desk showing exactly those classes.
  - [ ] Links:
    - [ ] an old `/results?classId=` link lands on that class on Show Desk;
    - [ ] a collect-judge-signature link lands on the Finish initials step.
  - [ ] The tab row reads Show Desk · Entry Forms · Finish · Reports · Details.
  - [ ] `resultsTabJourney.spec.ts` passes on the new path.

## Not included

New pages, sheets or dialogs; the posting rule (MYK9-2709); what the Finish list counts, Submit and Close (MYK9-1945); bulk posting on Show Desk.

## Risks

- The release path has had sync and stale-check bugs (MYK9-1445, MYK9-2694). PR 1 has no UI change so a regression is attributable.
- Show Desk's focused class is the densest panel. Every control D9 adds replaces one.
- Clubs in mock shows learn "Results" now. The rename lands with PR 3, not before.
