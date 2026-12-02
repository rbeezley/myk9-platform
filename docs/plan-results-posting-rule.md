# Posting results: one rule for every show

> **Status:** Active

Tracking: MYK9-2709. Decisions: the owner's brainstorm of 2026-12-02, quoted on MYK9-2693 and MYK9-2709. Comes before MYK9-2693 (fold class work into Show Desk) and MYK9-2711 (About → Details).

## Goal

One rule on every show, following the paper sheet taped to the wall:

1. Exhibitors (signed in or not, the entry's own people included) see no Q/NQ, time, faults or placement for a class until the secretary posts it (`classes.results_released_at`).
2. A posted result reads "preliminary", on screen and on the printed sheet, until the judge's initials are recorded for that class (`classes.judge_signed_off_at`).
3. No visibility setting is offered. Privacy (MYK9-969) still decides who sees a posted result.
4. On screen the word is "Post", not "Release". Code and column names do not change. "Hide results" keeps its name.

Title legs and statistics keep counting from posting (MYK9-1178, unchanged).

## What the code does today (checked 2026-12-02)

**Server.** `resolve_class_result_visibility(class_id)` resolves show row → trial override → class override → per-field timing, then compares it with the class state. The two result views mask every result column through it. `entries` result columns are not granted to `authenticated` or `anon`, so the views are the only way to read results.

**Data on production** (read-only query, 2026-12-02):

| Source                       | Rows | Timings                                |
| ---------------------------- | ---- | -------------------------------------- |
| `show_visibility_settings`   | 12   | all `open` (Q, time, faults immediate) |
| shows with no settings row   | 52   | the resolver's fallback, also `open`   |
| `trial_visibility_overrides` | 0    |                                        |
| `class_visibility_overrides` | 0    |                                        |

So updating rows alone is not enough: **a show with no row falls back to Immediately** in the resolver (and to `standard` on the client, `getDefaultShowSettings`). The override tables also carry `self_checkin_enabled`, which stays; only their timing columns are cleared.

**The three unknowns from the handoff:**

1. _Are the entry's own people subject to the timing rule?_ Yes. In the authenticated view (`20261116041700_myk9_2068_element_and_area5_time.sql` ~L976-1029) `is_own_entry` lifts only the privacy mask, not the timing flags. Staff (`can_view_scores`) bypass both.
2. _Does an exhibitor's device carry `judge_signed_off_at`?_ Signed in: yes. `CLASS_AUTHENTICATED_COLUMN_SELECT` (`services/database/classes/reads.ts`) includes it and `ReplicatedClassesTable` maps it to `judgeSignedOffAt`. Signed out: no, `anon` has no grant on the column.
3. _Does any other surface show run detail before posting?_ No.
   - The TV board reads `tv_board_entries` (no result columns) and `view_public_entry_results`.
   - The Nationals leaderboard RPC is staff-only and gated on `results_released_at`.
   - The ringside replica fills only from the masked views.
   - Realtime broadcasts carry `{table, id}` only.
   - The "Results Posted" push fires when `qualification_visible` turns true (`20260925194700_myk9_737_class_results_push.sql`). Under the new rule that is the moment of posting.
   - Left visible by design: `is_scored` and `scored_count`. Anyone who can see the class can tell that a dog has been scored, but not the result.

## Design

**The rule lives in the resolver, not in the rows.** Rows can be written straight through PostgREST by any secretary, and new shows are created without one. So:

- `resolve_class_result_visibility` returns `manual_release` for all four fields on every class, ignoring the settings rows. Its signature, its callers and both views are unchanged. The preset helpers and cascade tables stay (non-goal: deleting them before launch).
- The rows are rewritten to match, so nothing that still reads them tells a different story:
  - show rows become `preset='review'` with every timing `manual_release`;
  - override timing and preset columns are set to NULL;
  - the column defaults become `review` / `manual_release`.
- The client follows the same rule. `useVisibleResultFields` resolves every non-staff viewer to the `review` timings, and `getDefaultShowSettings` returns `review`. Staff still see everything (`getVisibleResultFields`).
- `anon` gets `SELECT (judge_signed_off_at)` on `classes`, so the signed-out class page can tell preliminary from final. It is a timestamp of when the judge initialled and is not sensitive. Its sibling `results_released_at` is already granted to anon.

**The private-show switch gets a new home.** `ShowResultsPrivacyToggle` moves from the Visibility settings sheet to Edit show › "This show uses…" (`ShowUsesSwitches`), beside self check-in, which already writes the same `show_visibility_settings` row.

## Work, in order (one PR each)

### PR 1: the server rule (migration; its own branch, never batched)

- [ ] Migration `YYYYMMDDHHMMSS_myk9_2709_results_post_only.sql` (load the `db-push` skill; pick an odd timestamp against `origin/main` and the linked DB), which:
  - [ ] replaces the resolver body with the fixed rule;
  - [ ] updates the show rows, the override columns and the column defaults;
  - [ ] grants `anon` the column.
- [ ] `supabase/tests/` behavioural test:
  - [ ] a show whose row says `open`, a trial override, a class override and a show with no row each resolve to all-false before posting and all-true after;
  - [ ] the authenticated view masks the entry's own people before posting;
  - [ ] `class_results_push_due` is false for a completed, unposted class.
- [ ] Client:
  - [ ] both `getDefaultShowSettings` return `review`, and so does `buildShowRow`'s fallback;
  - [ ] `useVisibleResultFields` uses `review` for non-staff (`postedOnlyResultFields`);
  - [ ] the replica's per-class preset (`resolveClassVisibility.ts`) is `review` and reads only self check-in;
  - [ ] `judge_signed_off_at` moves into the anon class select (`reads.ts`) and the load harness copy.

  Unit tests pin all of it.

- [ ] Existing SQL tests that assumed pre-post visibility now post their fixtures: 126 parity (pass 5 rewritten, pass 6 added), 737 push, 969 defaults, 1030 sign-off grant, pre-rule grants count, subscription entitlement.
- [ ] Two fixture-restore functions (`20261006014300`, `20261101221700`) still seed `open` rows. These are inert now, since the resolvers ignore the rows, and are left alone.
- [ ] Merge holds `needs:operator`, because it adds a migration. `supabase db push` needs the owner's confirmation, and the frontend deploys after the push.

### PR 2: the secretary's screen loses the choice

- [ ] Delete `ResultsVisibilitySheet`, its More-menu entry in `ResultsTab.tsx` and the default export of `ResultsControlPage`. Delete the files only `ResultsControlPage` uses:
  - [ ] `PresetSelector`;
  - [ ] `ResultsBulkBar`;
  - [ ] `readinessSummary`;
  - [ ] `resultsControlErrorCopy`, if nothing else imports it.
- [ ] Route: `/secretary/results-control` keeps its `SecretaryNoContextRedirect`.
- [ ] `OverrideTree` keeps its self check-in facet (`SelfCheckinTool`), and its `visibility` facet goes. `ShowCheckinToggle` stays.
- [ ] Move `ShowResultsPrivacyToggle` into `ShowUsesSwitches`, under self check-in, online-only like it.
- [ ] The exhibitor's class popover drops its "Results:" preset row (`ClassDetailsPopoverSlot`, `atShowChrome.helpers.ts`): one rule needs no per-class label.
- [ ] `HideResultsButton`: drop the "shows results as they are scored" branch of `hideBlockedReason`, then delete `classManualReleaseTiming.ts` if nothing else uses it. Hide results works on every posted class.
- [ ] Before deleting any test, `git log -S` its assertion (LESSONS).

### PR 3: "preliminary until initials" and "not posted yet"

- [ ] `deriveResultReleaseDisplay` takes `judgeSignedOffAt`:
  - placement still shows from posting;
  - `isPreliminary` = posted and not initialled.

  Thread the column into its four callers: `ownResultLine`, `ActivityTab`, `PastResultsSection` and `scheduleEntryResult`, through `DogEntriesSection`, `WhereToBe` and `MyEntryRow`. Check what each source row carries first.

- [ ] An exhibitor whose dog has run in an unposted class sees "Results not posted yet", not a blank or "Pending".
- [ ] The printed class results sheet (`components/reports/ResultsSheet.tsx`, `features/pipeline/print/print-templates.tsx`, `lib/reports/types.ts`) is titled "Preliminary Results" from posting until initials, then "Results". This reverses the first half of MYK9-2698 (#4714); keep its blank NQ time.
- [ ] `git log -S "preliminary"` on the assertions first (MYK9-263, 805, 1179, 2094, 2698).

### PR 4: Release → Post, on screen

- [ ] Every user-visible "release/released" about class results becomes "post/posted":
  - the button ("Post results", or "Post and print results" once MYK9-2693 builds it);
  - schedule status lines;
  - the Finish list ("2 classes to post", "Every class is posted");
  - toasts;
  - the secretary guide and AskQ assets (regenerate them, or CI fails);
  - how-to video scripts.
- [ ] Registry wording ("Submit to AKC") is untouched. A grep of user-visible strings is the check.

## Testing phase

- [ ] Unit:
  - [ ] the resolver rule on the client;
  - [ ] `deriveResultReleaseDisplay` across posted × initialled;
  - [ ] the results sheet title;
  - [ ] `ShowUsesSwitches` renders the privacy switch.
- [ ] SQL behavioural tests (PR 1). These run in CI only.
- [ ] `pnpm vitest run --sequence.shuffle` for each PR. The app suite, `pnpm typecheck` and `pnpm lint`.
- [ ] Browser, after PR 1 is pushed and deployed (two sessions, production practice show or staging):
  - [ ] an exhibitor signed in and a signed-out visitor see nothing for a completed, unposted class;
  - [ ] after Post they see the result, own dog marked preliminary;
  - [ ] after the judge's initials, the mark is gone;
  - [ ] a private entry still reads "Private entry" to another exhibitor;
  - [ ] the "Results Posted" alert arrives at Post.
- [ ] Browser, after PR 2: no visibility preset or override anywhere on the secretary's screens; the private-show switch works from Edit show; Hide results works on a posted class with no grey note.
- [ ] Browser, after PR 3: the printed sheet title before and after initials (the owner clicks Print; headless cannot read the blob iframe).

## Not included

- Who can see a result (MYK9-969).
- Deleting the cascade tables, preset helpers or the visibility write paths on the server (after launch).
- The Post-and-print button and moving class work to Show Desk (MYK9-2693).

## Risks

- Mock shows are about to start: the 12 `open` shows on production change behaviour at the db push. Q/NQ no longer shows as dogs are scored. That is the decided rule. Say so in the deploy note.
- The push alert is claimed once per class. A class completed before the push under the old rule may already have sent its alert, and will not send it again at Post.
