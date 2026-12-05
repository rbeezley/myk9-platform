# One rule, one place: four rules that keep coming back as bugs

> **Status:** Active

Linear: MYK9-2628 (parent). Phases: 0 MYK9-2629, 1a MYK9-2630, 1b MYK9-2631, 3a MYK9-2632, 3b MYK9-2633, 3c MYK9-2634, 2 MYK9-2635, 4 MYK9-2636. Drafted 2026-11-30 after the owner asked whether "each issue we fix spawns three new ones" points to a foundational architecture problem. No code has been written.

## Why

Most of the growth in the issue count is how work is filed: split issues, audit output, review findings and tooling. Of the 80 issues filed in the week to 2026-11-30, about 16 were new defects found by walking the app. But the defects that recur share one cause: **the same business rule is computed separately on each screen, printout, email and server function.** Fixing one copy exposes the next copy that disagrees, and that becomes a new issue.

Four rules account for most of the recurrences:

1. Which dogs are running in a class, and in what order.
2. The show's public facts: club name, venue, entry limit, closing date, fees.
3. Whether this person may act on this show.
4. Whether an edit sends only what changed.

The run order already shows the cure. `packages/ringside/src/pages/EntryList/runQueue.ts` is one rule that ringside and the exhibitor screens import, and those screens stopped producing ordering bugs. Where a surface wrote its own copy, the bugs kept coming. The same idea also works across the app/edge-function boundary: `supabase/functions/_shared/registrySelectors.ts` is a Deno-safe file that both the app (`getTrialRegistry`, `getTrialTimezone`) and edge functions import.

The findings below come from two code searches on 2026-11-30 against `main` at 771adc2503. Three were re-read and are marked **(re-read)**. The rest are each confirmed in Phase 0 before they are touched.

## Does this duplicate an existing plan?

No new page, sheet or control. This plan deletes copies of rules. It overlaps two Active plans and does not replace them:

- `improve-audit-2026-07-11/007-replication-core-split.md` (tracked in OpenSpec) splits the replication core into modules. Rule 4 below changes what one function in that core sends. Phase 0 checks the OpenSpec change for a conflict before Rule 4 starts.
- `plan-site-admin-roles-console.md` makes the permission editor read-only. Rule 3 below is about the predicates behind it, not the console.

## When

**After the December mock shows, not before.** Before the mock, the work is the existing December bucket. The mock walks will also show which copies the clubs actually hit, and that sets the order within each rule.

Order across rules is by show-day and money risk: Rule 1 and Rule 3 before entries open on 2027-01-22, then Rule 2 and Rule 4. Each phase is its own PR and can ship alone. Rule 3 touches money triggers and adds migrations, so it never joins a batch (CLAUDE.md, Gates step 1).

[ADDED] **No deploy on a show weekend.** No phase's migration, edge function or frontend deploy goes out from the Thursday before a scheduled show (a mock-show stage 2, or a real show) until it closes. Rule 1 changes the order printed sheets list dogs in, and Rule 3 changes who may record a payment; neither may change under a secretary mid-show.

[ADDED] **Dead surfaces are deleted, not migrated.** Phase 0 checks each surface in the tables below for a live route and a caller (the `audit-pages` route list, and an import search that includes relative and lazy imports). A copy on a dead surface is deleted in the phase that would have moved it. The TV display and the heritage/magazine email props are the first candidates.

## Rule 1: which dogs are running, and in what order

### Today

The canonical pieces are `runQueue.ts` (`WAITING_STATUSES`, `isInQueue`, `compareByRunOrder`) and `apps/myk9show/src/features/_shared/entryAccounting.ts` (`isRunnableEntry`, `isAwaitingApproval`, `isOnClassRunList`). Ringside and the exhibitor's at-show screens use them. These surfaces keep their own copy:

| Surface                   | Where                                                                                                       | How it differs                                                                                                                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Show Desk class panel     | `features/show-map/cockpit/cockpitClassEntries.ts` (`stateOf`, `isListed`)                                  | Uses its own precedence (withdrawn > pending > pulled > absent). The printed sheets use withdrawn > absent > pulled > pending. Ignores `result_status` absent or withdrawn. Drops held entries itself. |
| Printed sheets and packet | `supabase/functions/_shared/trialPacket/renderer/emergencyTrialPacket.ts:83` `compareEntries` **(re-read)** | Sorts a missing run order last. `runQueue` uses the armband in its place. A run order of 0 sorts first here.                                                                                           |
| Packet input (server)     | `emergency_packet_input`, latest in `20261125053700_myk9_2389_packet_input_entry_statuses.sql`              | A fourth spelling of the order in SQL (`run_order NULLS LAST`).                                                                                                                                        |
| Server place in line      | `entry_queue_places_for_classes`, `20261127183100_myk9_2391_pending_not_in_line.sql`                        | Matches `runQueue`, but does not leave out held entries.                                                                                                                                               |
| Run-proximity push        | `supabase/functions/push-trigger-run-proximity/runProximity.ts`, `proximityQueue.ts`                        | Status lists copied by hand. Ignores `result_status` absent, excused and DQ. No held filter.                                                                                                           |
| TV display                | `tv_board_entries` (`20260904160000…sql`), `pages/TVDisplay/TVClassCard.tsx`, `TVMobileClassCard.tsx`       | Pending and held dogs are not left out. No armband fallback, no tie-break.                                                                                                                             |
| Catalog                   | `lib/reports/catalogFields.ts` (`isNeverInClass`, `countCatalogClass`)                                      | A withdrawn entry with no reason code is dropped. The sheet rule prints it as Withdrawn.                                                                                                               |
| Held entries              | `features/dogs/identity/heldEntry.ts`, `ReportsPage/reportHeldEntries.ts`                                   | Two spellings of "held".                                                                                                                                                                               |

Issues this rule produced: MYK9-2376, 2387, 2388, 2389, 2391, 2412, 2453.

[ADDED 2026-12-04, Phase 0 for 1a] Re-read on `main` at dbc88794: the run-proximity push no longer orders or filters (it reads `entry_queue_places_for_classes` since MYK9-2519), and the catalog prints a withdrawn dog with no reason as WD (MYK9-2719, already R1-b). `features/pipeline/print/` was a dead fifth copy and is deleted in 1a. The print fingerprint already includes each dog's row, so step 6 needs no change. Findings: MYK9-2629.

### The change

1. **One Deno-safe file**, `supabase/functions/_shared/runOrder.ts`, holds the status sets, the held test, the state precedence and the comparator. It imports nothing, following `registrySelectors.ts`.
2. `runQueue.ts`, `entryAccounting.ts`, `sheetEntryRule.ts`, `runProximity.ts`, the catalog and the TV cards import it. Their own lists and comparators are deleted.
3. `cockpitClassEntries.stateOf` calls the shared state function.
4. The three SQL readers (`emergency_packet_input`, `entry_queue_places_for_classes`, `tv_board_entries`) are brought into line in one migration. SQL cannot import TypeScript, so a test pins them instead (see Testing).
5. [ADDED] **Edge functions redeploy.** `runProximity.ts` and the trial-packet renderer are edge code, so 1a ends with `supabase functions deploy` of `push-trigger-run-proximity` and every function that imports `_shared/trialPacket` (the `deploy` skill, which confirms first and covers both function trees). Until that deploy, the server and the app disagree, so 1a's frontend deploy waits for it.
6. [ADDED] **Printed sheets already in hand.** A changed order makes a packet printed before the deploy differ from Show Desk. Phase 0 checks whether the print fingerprint (MYK9-2103, MYK9-2116) marks sheets out of date when only the order changes. If it does not, 1a adds the order to the fingerprint, so the secretary is told to reprint.
7. [ADDED] **A device on the old version.** The app updates on a prompt (PWA prompt mode), so a laptop can run the old rule for a while after the deploy. The server places (`entry_queue_places_for_classes`) and the packet RPC are what print and alert, so they are fixed first in 1b's order of work, and Show Desk shows the new rule once she accepts the update. No compatibility shim is kept (pre-launch).

### Owner decisions

- **R1-a.** One precedence for a dog with two states (for example withdrawn and absent). Proposed: the sheets' order, withdrawn > absent > pulled > pending, because that is what is printed and kept.
- **R1-b.** Does the catalog list a withdrawn dog with no reason? Proposed: yes, as Withdrawn, as the sheets do.

## Rule 2: the show's public facts

### Today

The public show page is already one projection: all eight styles read `features/_shared/landing/landingData.ts` `buildLandingData`. Everything else reads raw columns:

| Fact         | Rules in use                                                                                                                                                                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Venue        | Three. The public page uses `location` only. Emails and the calendar feed use `_shared/exhibitorEmailDetails.ts` `formatVenueLines`. The premium narrative (`premiumNarratives.ts`) uses `venue_name` or `location` with city and state. |
| Club name    | Three. The app's show mapper uses `clubs.name`. The confirmation email uses `show.organization ?? show.name`. The registration email reads `clubs.name` only for pay-by-check.                                                           |
| Closing date | The public page honours a trial's own closing date. The premium PDF (`generate-premium/index.ts`) uses the show's only.                                                                                                                  |
| Entry limit  | Partly shared (`normalizeEntryLimit`, `premiumEntryLimitText`). Class limits were not mapped.                                                                                                                                            |

Issues this rule produced: MYK9-2227, 2229, 2230, 2576, 2610, 2611, 2612.

### The change

1. **One Deno-safe function**, `showPublicFacts(show, club, trials)` in `supabase/functions/_shared/`. It returns club name, venue lines (built on `formatVenueLines`), closing date per trial, limits and fees.
2. `buildLandingData`, `generate-premium`, the premium narratives, the confirmation, registration and change emails and the calendar feed all call it.
3. Phase 0 confirms whether `heritage/email/buildConfirmationProps.ts` and its magazine twin are dead outside tests. If so, they are deleted, not migrated.
4. [ADDED] **When a fact is missing.** `showPublicFacts` never prints an empty or invented value. A club row the caller cannot read (a visitor who is not signed in, an offline device without the club, a deleted club) falls back to the show's saved club name, then to "the host club", never to the organization field or "Kennel Club" (MYK9-2612). A missing venue prints "Venue to be announced"; a missing closing date prints nothing rather than a guessed date. The wording follows the plain-language rules (MYK9-1845).
5. [ADDED] **Class limits.** Phase 0 maps where `classes.max_entries` is printed (about 198 references in the app were not mapped). If the public page, the premium or the entry wizard state a class limit, it goes through `showPublicFacts`; if not, the function returns show and trial limits only.
6. [ADDED] **Edge functions redeploy.** `generate-premium`, `send-confirmation-email`, `send-registration-email`, `send-lifecycle-email` and `calendar-feed` are redeployed through the `deploy` skill. A premium already published keeps its old PDF until it is regenerated; Phase 2 does not regenerate anyone's premium on its own.

### Owner decisions

- **R2-a.** Which name is "the club" everywhere: the club's record (`clubs.name`) or the show's organization field? Proposed: the club's record, with the organization field only where a registry form asks for it.

## Rule 3: may this person act on this show?

### Today

The server's main answer is right: `can_manage_show` (latest in `20261113222900_myk9_1886_one_club_admin_rule.sql`) is scoped to the show's club. The client's main answer is right too: `utils/roleScopes.ts` `canManageShowSurface`. The leaks are checks that ask "is she a secretary anywhere?":

| Where                                                                                                         | The leak                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hooks/useShowManageScope.ts:83,147` **(re-read)**                                                            | `canOperate = isSecretary && canManage`, where `isSecretary = hasRole(SECRETARY)` holds in any club. A club admin of club X who is secretary of club Y can operate X's shows.    |
| `private.can_record_show_payment` (`20260925181937…sql:89`) **(re-read)**                                     | `is_show_office_manager(show) AND has_role('secretary')`. The same flaw, on money.                                                                                               |
| `restrict_payment_status_update` trigger (`20261114013900…sql`)                                               | A secretary in any club passes the guard.                                                                                                                                        |
| `components/rbac/PermissionGuard.tsx`                                                                         | 1 of 14 call sites passes a scope. The payment and status guards (`StaffPaymentChoices`, `PaymentMethodSelector`, `RegistrationManagementPanel`) pass none. (This is MYK9-2520.) |
| `features/at-show/ClassListUpButton.tsx`, `scoring/ResultEntryNavigation.tsx`, `panels/edit/ShowEditForm.tsx` | Any club.                                                                                                                                                                        |
| Edge functions `send-results`, `send-email`, `send-targeted-message`, `send-lifecycle-email`                  | Hand-written checks. They accept a show-pinned secretary that SQL refuses, and `send-email` leaves out the club admin.                                                           |
| Club admin                                                                                                    | Two rules on the server: `is_show_club_admin` (a show-pinned grant counts club-wide, MYK9-1886) and `private.can_administer_club` (club-wide grants only, MYK9-2539).            |

Issues this rule produced: MYK9-1886, 2440, 2520, 2539, 2601, 2604.

### The change

1. **Server:** `can_manage_show(show)` is the one predicate for "staff on this show". `is_show_office_manager` becomes an alias for it. A new `is_show_operator(show)` replaces `can_manage_show AND has_role('secretary')`, with the secretary test scoped to the show's club. `can_record_show_payment` and the payment-status trigger use it.
2. **Edge functions:** the four hand-written checks call the RPC, as `generate-premium` and `send-registration-email` already do.
3. **Client:** `canOperate` uses `hasClubSecretaryGrant(clubId)`. `PermissionGuard` requires a show for staff permissions; a call site with no show fails typecheck. `ClassListUpButton`, `ResultEntryNavigation` and `ShowEditForm` read `useShowManageScope`.
4. MYK9-2520 and MYK9-2601 close into this phase.
5. [ADDED] **Who loses access, before it ships.** 3a starts with a read-only query on the live database: every active grant (including expiry) whose answer changes under the new predicates, per show. Each person who loses access is named in the PR. If any is a real secretary of a club with a show in the next 30 days, 3a waits for the owner. Tightening a check never runs on a show weekend (see When).
6. [ADDED] **What she sees when refused.** A refused payment or status change already returns an error; 3a checks that the desk shows it in plain words naming what she cannot do, not a raw `42501`, and that an offline-queued payment refused on upload lands in the existing "could not be sent" list rather than vanishing.
7. [ADDED] **Speed.** New predicates in RLS policies are wrapped as `(SELECT …)` so they run once per statement, not once per row (MYK9-2577 measured 122 ms of 130 ms in a per-row call). 3a times the affected policies with the same method before and after.
8. [ADDED] **Rollback.** 3a's migration file carries the previous function bodies in a comment block, so a revert is one new migration copying them back. The client half (3c) reverts with its PR.
9. [ADDED] **Expiry.** Every predicate, SQL and edge, honours `expires_at` (MYK9-2604 fixed one function only). The SQL test covers an expired grant.

### Owner decisions

- **R3-a.** Which club-admin rule wins? Proposed: one rule, `is_show_club_admin` (a show-pinned grant counts club-wide), because that is what MYK9-1886 chose. Money pages keep `can_administer_club` only if the owner wants a show-pinned admin kept away from the club's money (MYK9-2539's reason).
- [ADDED] **R3-b.** Does a secretary pinned to one show count for that show? The edge functions say yes and SQL says no. Proposed: no, the edge functions follow SQL. The only way a secretary is granted access is the club admin's appointment on Club Members → Show Access (`grant_club_secretary`), which is club-wide. Phase 0 counts live show-pinned secretary grants; if there are none, 3b removes the edge functions' show-pinned branch.

[ADDED] Out of scope for Rule 3: `clubs_insert` calls `is_trial_secretary()` and `is_club_admin()` with no club on purpose. Club creation is harmless because publishing and the public listing are gated on `clubs.authorized_at`, and a comment in that migration says so. It is not drift.

## Rule 4: an edit sends only what changed

### Today

Smaller than it looked from the issue titles. Shows and entries already send only changed fields: `ReplicatedShowsTable.ts` with `showUpdatePayload.ts` (`narrowShowUpdatePayload`), and `ReplicatedEntriesTable.changedColumns.ts` (MYK9-1442). Trials and classes still send the whole row less a deny-list of server-owned columns:

- `ReplicatedTrialsTable.ts:461`: 22 columns less 5.
- `ReplicatedClassesTable.ts:1067`: 37 columns less 9, through `stripUnsetServerOwnedKeys` **(re-read)**. A call like `updateClass(id, { areaCount })` still uploads the device's copy of name, fees and judge.

Every past fix grew a deny-list by one column (MYK9-2431, 2450, 2499). The next server-owned column added to either table re-opens the bug.

### The change

1. Move the narrowing into the shared replication core (`ReplicatedTable.queueMutation` or `writeAndQueue`). An UPDATE sends the columns its `updates` keys map to, plus columns whose value differs from the device's copy.
2. Delete the trials and classes deny-lists.
3. The row `version` check stays as it is.
4. [ADDED] **Explicit keys still go.** A caller that sets a field to the value it already has (for example re-saving a status to force the server's trigger) still sends it, because its key is in `updates`. Only keys the caller did not name and whose value did not change are left out.
5. [ADDED] **Ringside routing.** `buildRingsideClassRpc` picks the RPC from `Object.keys(updates)`, not from the payload, so it is unaffected; the Rule 4 test covers a ringside-only class write going through `ringside_update_class`.
6. [ADDED] **Writes already queued.** A device holding whole-row writes queued before the deploy drains them as they are; `mutation-queue-rewrite.ts` keeps each write's original keys on a conflict retry. No queue migration. The walk below checks a device that was offline across the update.
7. [ADDED] **Conflict with OpenSpec 007.** If Phase 0 finds the replication core split in flight on `ReplicatedTable.ts`, Rule 4 waits for it to merge and builds on the split shape.

### Owner decisions

None. This is internal.

## What is not in scope

- The filing rule (when a finding becomes an issue). It is separate and needs no code.
- Any new page, sheet, menu or setting.
- Scoping dogs or people on devices (parked, see `plan-offline-scale.md`).
- Rewriting `runQueue.ts`'s ordering. It is the model; the others move to it.

## Phases

| Phase | What                                                                                                                                                                                                          | Ships alone? | Migration? |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ---------- |
| 0     | Confirm every row above on current `main`. Check OpenSpec 007 for conflicts. Check route liveness. Get R1-a, R1-b, R2-a, R3-a, R3-b. File the parent issue and one sub-issue per phase, each with a due date. | Docs only    | No         |
| 1a    | Rule 1: shared `runOrder.ts`, TypeScript callers moved, copies deleted                                                                                                                                        | Yes          | No         |
| 1b    | Rule 1: the three SQL readers brought into line                                                                                                                                                               | Yes          | Yes        |
| 3a    | Rule 3: server predicates and money triggers                                                                                                                                                                  | Yes          | Yes        |
| 3b    | Rule 3: edge functions call the RPC                                                                                                                                                                           | Yes          | No         |
| 3c    | Rule 3: client `canOperate`, `PermissionGuard` requires a show, stray checks                                                                                                                                  | Yes          | No         |
| 2     | Rule 2: `showPublicFacts` and its callers                                                                                                                                                                     | Yes          | No         |
| 4     | Rule 4: narrowing in the replication core, deny-lists deleted                                                                                                                                                 | Yes          | No         |

Each phase is one PR and goes through the review tier `pnpm qa:review-tier` reports. 3a and 1b go through the `db-push` skill.

[ADDED] Phases 3a, 3b and 3c also get a `security-audit` diff review before merge. Phase 0 runs `pnpm qa:inflight` on each phase's paths before it starts, since Show Desk, payments and replication are busy areas.

[ADDED] **Stop rule.** The convergence rule in CLAUDE.md applies per rule, not per phase: a second review finding on the same path, or a fix to code the previous fix introduced, stops that rule's work for a restructure proposal to the owner. This plan exists because patching copy by copy did not converge; it must not repeat that inside itself.

## Testing

Each rule gets one guard that fails when a new copy appears, so the fix holds after this plan is archived.

- **Rule 1.** One status table (each `entry_status` × `result_status` × check-in × held combination, and run orders 0, null and duplicate) run through every TypeScript surface: Show Desk, sheets, packet, push, TV, catalog, ringside. All must agree. The same table seeds a behavioural SQL test under `supabase/tests/` that checks the three SQL readers return the same set in the same order. A grep guard fails CI if a status list literal appears outside `runOrder.ts`.
- **Rule 2.** One fixture show with a trial closing date, a venue name and a club whose name differs from the organization field. The public page model, the premium PDF facts, the confirmation email and the calendar feed must print the same club, venue, closing dates and limit.
- **Rule 2, failure cases.** [ADDED] The same fixture with the club row unreadable, no venue and no closing date: every surface prints the same fallback and none prints "Kennel Club", an empty line or the organization field.
- **Rule 3.** A SQL test with one person who is club admin of club X and secretary of club Y. She must not record a payment, change a payment status or operate on X's show. The same person in a client test: `canOperate` is false on X's show. A type test: `PermissionGuard` with a staff permission and no show does not compile.
- **Rule 3, the other direction.** [ADDED] The SQL test also proves the people who should keep access do: the club's secretary, the club admin per R3-a, a site admin, and nobody with an expired grant. The edge functions get the same cases through their authz unit tests.
- **Rule 4.** A replication test: `updateClass(id, { areaCount })` and `updateTrial(id, { name })` each queue exactly the changed columns plus `id` and `updated_at`. A second test adds a made-up server-owned column to the row and checks it is not sent, with no deny-list.
- **Walks.** After 1a, 1b and 3c are deployed: the mock-show script's tasks 7 and 8 (print, check in, score) on a practice club, checking that Show Desk, the printed check-in sheet, the TV display and the judge's phone list the same dogs in the same order. After 2: the public page and the premium PDF of one show side by side.
- **Walks, offline.** [ADDED] After 4: a laptop edits a class offline, the app updates, and it reconnects; the class's other fields edited meanwhile on a second device survive.
- **Measure.** Count issues filed against each rule for four weeks after its phase ships. The target is none that the rule's guard would have caught.

## Validation Profile

- Risk: high
- Validation: full
- Rationale: [ADDED] Phases 1b and 3a are migrations, 3a changes who may record a payment, and Rule 4 changes what every offline class and trial edit sends, so each phase runs its full app suite, the shuffled run, and the behavioural SQL tests in CI before merge.
