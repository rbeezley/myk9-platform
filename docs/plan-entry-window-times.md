# Plan: real entry opening and closing times (MYK9-2613)

> **Status:** Active

Owner decision (2026-11-30), option A: the opening and closing times a secretary types in
`ShowDatesFields` (defaults 8:00 AM and 11:59 PM) are stored, enforced on the server in the
show's timezone, and shown on the public page, the entry status and the premium in every style
(AKC Ch. 3 §15 prints date and time).

## 1. The existing design and why

The window is whole calendar days in the show's timezone. The time the secretary picks is thrown
away: `buildCreateShowPayload.ts` sends `toLocalDateOnly(show.entryOpenDate)`, the create RPC
(`create_show_with_children`, latest in `20261119223100_myk9_2197_show_publish_blockers.sql`)
casts it with `::date`, and the `timestamptz` column stores midnight UTC of that day. Edit Show
passes `dateOnly` to `ShowDatesFields`, so it never shows a time it would drop, and
`ShowEditForm.tsx` saves `YYYY-MM-DD`.

History, from `git log -S`:

- `c8d22d7e7` (Feb 2026) turned the columns into `timestamptz` and added time pickers.
- `2a3340f26` (#99, Apr 2026) found that a late-evening pick in a west-of-UTC zone landed on the
  next day, and went back to sending local dates.
- `ff3157af5` (#1223, Jul 2026) added the server close guard. `stripe-checkout` had compared
  `Date.now()` with the stored instant, which closed entries about a day early west of UTC and
  disagreed with the cart gate. Both server paths were rewritten to compare "today in the show's
  zone" with the stored day read in UTC. `8c22216a1` (#1282) added the matching open guard.
- MYK9-642 (`20260918211700`, BOUNDARIES comment) reused the same rule for the day-of flag:
  entries are open on the close day, so day-of starts the day after (`>`).

What the rule protected: every reader agreeing on one day, whatever the viewer's zone, so no
surface closes a day early and no exhibitor pays after checkout already refuses them. This plan
keeps that property; it only makes the boundary a minute instead of a midnight.

## 2. Data shape

Keep `entry_open_date` and `entry_close_date` exactly as they are (a day, stored at midnight UTC,
read in UTC), so readers that only display or sort by the day (browse filters, exports) keep
working. Every reader that decides open or closed, or prints a deadline, moves to the moments
(section 3). Add two columns:

- `shows.entry_open_time time NOT NULL DEFAULT '00:00'`
- `shows.entry_close_time time NOT NULL DEFAULT '23:59'`

The moment is the wall-clock time on that day in the show's timezone (the first trial's
`timezone`, the rule `submit_show_entries` already uses), resolved to an instant when it is read,
never compared as local wall time: `opens_at = (open_day + open_time) AT TIME ZONE tz` and
`closes_at = (close_day + close_time) AT TIME ZONE tz + interval '1 minute'` (so "closes at
11:59 PM" accepts through 11:59:59). Not yet open is `now() < opens_at`; closed is
`now() >= closes_at`. One SQL function returns both instants, and every SQL reader calls it. It
takes the four fields (`entry_open_date`, `entry_open_time`, `entry_close_date`,
`entry_close_time`) plus the show id, and the id is used only to resolve the trial timezone
(`private.show_time_zone`, `20260925181937_myk9_677_show_payments_ledger.sql`). Readers of a
stored row pass that row's fields. The publish gate passes `NEW`, because on `BEFORE UPDATE` a
lookup by id still sees the old, valid window (a close moved before the opening would pass), and
on `BEFORE INSERT` there is no stored row at all. Resolving at read time means a later change to a
trial's timezone moves the moment with it, which a stored instant would not.

DST: every reader resolves the local time to an instant first and compares instants, never
wall-clock strings, so a moment happens once. The rule is the one Postgres applies to
`timestamp AT TIME ZONE` (PostgreSQL docs, Appendix B.1), stated here so every reader restates
it rather than inherits it:

- A repeated fall-back time takes the offset in effect after the change, which in US zones is
  standard time. A 1:30 AM close on 2027-11-07 in America/Chicago is the second 1:30 (07:30 UTC),
  so the window stays open through the repeated hour and closes once.
- A nonexistent spring-forward time takes the offset in effect before the change, also standard
  time. A 2:30 AM close on 2027-03-14 in America/Chicago is 08:30 UTC, which the clock shows as
  3:30 AM daylight time. The window is not shortened and nothing errors; the printed time stays
  the 2:30 AM the secretary typed.

The client helper and the Deno helper implement this rule (not the JavaScript `Date` default,
which takes the earlier 1:30), and their tests assert the same two instants the SQL test asserts,
so a mismatch fails before merge.

Why not store a real instant in the existing columns: every day reader would change at once, and
an instant goes stale when the first trial's timezone or date changes.

Backfill: existing shows get the defaults, 00:00 and 23:59, which is the whole-day rule exactly
(23:59 plus one minute is the next midnight). No discriminator, no provenance column and no
second code path. New shows get 8:00 AM and 11:59 PM from the wizard.

Midnight: a secretary may choose 12:00 AM, and 00:00 cannot tell that choice from a backfilled
row, so nothing is suppressed. Every surface prints the stored time for every show: a backfilled
show reads "opens December 5 at 12:00 AM, closes December 19 at 11:59 PM", which is exactly when
it opened and closed under the old rule, so legacy rows need no different copy and provenance is
not tracked.

Migration: `ALTER TABLE` adds the columns; anon and authenticated need `SELECT` on them, because
the public page reads them. If `shows` uses column-level grants, add explicit
`GRANT SELECT (entry_open_time, entry_close_time) ON public.shows TO anon, authenticated`. After
`db push`, verify against the applied database through `pg_attribute.attacl` and
`pg_class.relacl`, never the migration text.

## 3. Readers and writers kept in step

Server (one migration, PR 1):

- `submit_show_entries` (latest: `20261201183700_myk9_2520_refuse_desk_payment_without_record_right.sql`):
  the exhibitor open and close guards read `private.show_entry_window`. `v_is_day_of_show` (the
  fee tier and the stored registry flag) keeps today's either-or rule: day-of when the show-local
  date is after the close day, OR when it has reached the start date (also the fallback for a
  show with no close date). Under the recommended decision D1 (section 9) that expression is not
  touched at all, so the fee and the flag are identical to today for every show, backfilled or
  not, including a show that closes on its first trial day (that morning's entries are day-of
  through the start-date branch, as now). Only if the owner picks D1 option (a) does the first
  branch become "after the closing moment". Rebuild from the latest definition at the time of
  writing.
- `request_own_entry_class_change` (latest: `20261128043700_myk9_2425_same_day_move_ups_switch.sql`,
  its closed test at the `entry_close_date` comparison) and `update_own_entry_jump_height`
  (latest: `20261002151829_myk9_939_jump_height_ownership_fail_closed.sql`): both compare the
  show-local day with the close day. They read `private.show_entry_window` instead, so after a
  5:00 PM close an exhibitor can no longer change jump height or ask for a class change when the
  club disabled post-close requests (`allow_class_changes_after_close`). Rebuild each from its
  latest definition at the time of writing.
- `create_show_with_children`: read `entry_open_time` / `entry_close_time` from `p_show`.
- `private.show_publish_blockers_for`: `entry_dates_out_of_order` compares the moments, so a
  same-day window with open before close passes.
- `public.enforce_show_publish_gate` and `trg_enforce_show_publish_gate` (latest in
  `20261119223100_myk9_2197_show_publish_blockers.sql`): the trigger fires on
  `UPDATE OF ... entry_open_date, entry_close_date`, and the function's `v_dates_changed` reads
  only the dates. Add `entry_open_time` and `entry_close_time` to the trigger's column list and
  to `v_dates_changed`, so a time-only edit of a published show (close moved before open on the
  same day) is re-checked against `show_publish_blockers_for` and refused.

Edge functions:

- `stripe-checkout/index.ts` (the open/close gate after `showOnlineEntryRefusal`, which today
  compares `calendarDateInTimeZone` days): select the times, resolve both moments to instants
  and compare them with `Date.now()`. `_shared/showTimeZone.ts` gains
  `instantInTimeZone(day, time, tz)` beside `calendarDateInTimeZone`, implementing the DST rule in
  section 2. Deploy:
  `bash scripts/supabase.sh functions deploy stripe-checkout --workdir apps/myk9show --remote=sojmvhhwsjxmfistvzbe --yes --no-verify-jwt`.
- `generate-premium/index.ts`: select the times and pass them into `show`. Deploy:
  `bash scripts/supabase.sh functions deploy generate-premium --remote=sojmvhhwsjxmfistvzbe --yes --no-verify-jwt`.

Client (one shared helper, `features/_shared/entryWindowMoment.ts`, beside
`utils/calendarDate.ts` and `utils/entryWindowDate.ts`, returning `opensAt` and `closesAt` as
instants resolved with the section 2 DST rule, plus an `isEntryWindowOpen(window, now)`
predicate; callers compare instants, never local strings):

- `utils/entryStatusUtils.ts` `getEntryStatus`: `not_yet_open` and `closed` use the moments;
  labels gain the time ("Entries open Dec 5 at 8:00 AM").
- `features/_shared/isDayOfShowEntry.ts`: unchanged under D1 (b); its header gains one line
  saying the closing time deliberately does not move the day-of boundary. Under D1 (a), its close
  branch becomes "after the closing moment" in the same PR as the SQL.
- `features/_shared/landing/entryOpenBoundary.ts` (`msUntilEntryDayBoundary`) and
  `hooks/useEntryOpenBoundaryTick.ts`: the next boundary is the earliest of next local midnight,
  the opening moment and the closing moment.
- `components/cart/CartSummary.tsx` cart gate: today it uses the exhibitor's local day. Use the
  show's zone and the closing moment; the cart's show join gains the close time and the first
  trial's timezone.
- Every gate that offers the Enter action. `features/_shared/hooks/useCountdown.ts`
  (`useCountdown` and `isCountdownTargetClosed`) derives `closed` from the close day today; it
  takes the closing instant instead. All eight styled landing pages read it for their Enter
  buttons: `features/{headline,heritage,gazette,fieldGuide,poster,magazine,monogram,banner}/landing/`
  (the page plus its hero and final call-to-action sections). `ShowPublicLanding.tsx` uses
  `isCountdownTargetClosed` for its Enter gate and its payment note, and
  `features/_shared/landing/landingData.ts` supplies the dates; both go through the helper.
  The eight style families format those dates in their own hero, particulars, schedule and final
  call-to-action components, so `landingData.ts` also supplies shared formatted window labels
  (opening and closing, with time) and every renderer prints those instead of formatting a raw
  date. `features/_shared/landing/pendingEntryCopy.ts` compares calendar days, so at 7:59 AM on an
  8:00 AM opening day it drops the known opening and returns undated copy; it compares the opening
  instant instead.
- Registration wizard: `pages/RegistrationWizardPage/entryCloseGuard.ts`
  (`getEntryOpenSubmitBlocker`, `getEntryCloseSubmitBlocker`, `getEntryCloseAvailability`) and
  `useEntryCloseAvailability.ts` gate opening and closing on their own through
  `utils/entryWindowDate.ts` `currentEntryWindowDate`; both move to the helper, so the wizard is
  unavailable before the opening moment and from the closing moment.
- Entry changes: `pages/MyEntriesPage/modules/dayCheckIn.ts` (`isEntryCloseDayPast`,
  `isOrderEntryClosePast`) reads the closing moment, and its two callers follow:
  `changeClassRow.ts` `classChangesClosedByShow` (the "Change class" offer) and
  `myEntryCardState.ts` (`isPastEntryDeadline`). `services/database/entries/search.ts`
  `canModifyEntry` has two read paths, the replicated one (`isEntryCloseDayPast`) and
  `postgrestCanModifyEntry`; both use the moment, and the PostgREST select gains the times. The
  order's `entryCloseDate` source (`MyEntry`) carries the close time as well. The zone is the
  show's entry-window zone (its first trial's, as the server resolves it), not the trials of the
  order's classes: an exhibitor entered only in a later trial must get the same answer the RPC
  gives. The same show-level day, time and zone feed `derivePullTiming` (below), where
  `useEntryManagementData` passes the entry's own trial zone today, and both projections in
  `services/database/shows/reads.ts` (`getSecretaryShows`) select the times. The public landing
  reads the show's window, not a trial close date, wherever the two differ.
- Pull timing: `features/payments/pullReconciliation.ts` `derivePullTiming` labels a pull
  `before_close` when the show-local pull day is on or before the close day, so an evening pull
  after a 5:00 PM close is labelled `before_close` and `getSuggestedPullRefundDecision` suggests
  a refund. It takes the closing instant and labels by instant (`pulledAt < closes_at`), and its
  caller `hooks/useEntryManagementData.ts` passes the time. This changes only the suggestion. A
  refund is still never automatic: a person approves it in the dialog, as now, and this plan
  does not touch that path.
- Refresh when the boundary passes. Comparing instants is not enough if nothing re-renders at the
  boundary. `pages/RegistrationWizardPage/useEntryCloseAvailability.ts` memoizes
  `getEntryCloseAvailability` on its inputs with no clock, so a wizard left open before the
  opening stays blocked after it. It reads the shared `hooks/useNow.ts` and arms a timeout for
  `msUntilEntryDayBoundary` (the opening and the closing moment), so it re-evaluates exactly at
  the boundary. `pages/exhibitor/AmountDueSection.tsx` uses `useNow(15 * 60 * 1000)`; it adds the
  same boundary timeout, so "pay by" disappears at the closing moment, not up to 15 minutes
  later. The landing pages already tick through `useEntryOpenBoundaryTick`. Any new gate that
  renders Enter or Pay uses the same boundary tick.
- Pay-by copy: `features/payments/entryCloseDeadline.ts` (`formatEntryCloseDeadline`,
  `formatShowWithEntryCloseDeadline`, rendered by `pages/exhibitor/AmountDueSection.tsx`) says
  "pay by" with the closing time and stops once the closing moment passes, instead of at
  midnight. The time must reach the formatter: `services/database/entries/userEntriesSelect.ts`
  selects only `entry_close_date` today, and `features/payments/entryBalanceSummary.ts` reduces
  the show to `entryCloseDay` (`toEntryCloseDay(show?.entry_close_date)`), so a 5:00 PM show and
  an 11:59 PM show are indistinguishable on Amount Due. Add `entry_close_time` to the select, the
  show shape at `entry_close_date?:` in `entryBalanceSummary.ts`, the per-entry and per-show
  balance types (`entryCloseDay` gains an `entryCloseTime` beside it, merged the same way as
  `existing.entryCloseDay`), and the formatter input.
- Edit Show (`components/panels/edit/ShowEditBasicInfoTab.tsx`, `ShowEditForm.tsx`,
  `ShowEditPanel.helpers.ts`, `ShowEditPanel.types.ts`): drop `dateOnly` for the entry period,
  read both times back and save them. The MYK9-2565 bug class (a saved field reopening at its
  default) is guarded by `services/mappers/replicatedShowRowFields.ts` and its test; add both
  columns there, plus `services/replication/showRowMapping.ts`, `services/mappers/showMappers.ts`
  and the `Show` type. Edits to an existing show, from Edit Show
  (`ShowManagementShell.tsx` `onSave`) and from the wizard's edit mode
  (`useShowCreationWizardActions.ts`), both go through `store/showStore.ts` `updateShow`, whose
  field map `store/showUpdateFields.ts` decides what reaches the replicated row (add both times
  beside `entryCloseDate`), then `replicatedShowsTable.updateShow`, whose queued payload is built
  by `toSupabaseRow` in `services/replication/ReplicatedShowsTable.ts`. Both maps must carry
  `entry_open_time` and `entry_close_time`, or the edit is dropped on the server while the
  optimistic local row still shows it.
- Wizard create and edit: `buildCreateShowPayload.ts` sends `entry_open_time` /
  `entry_close_time` beside the dates. The day and the clock text are carried as typed, never
  derived from a converted `Date`: a 5:00 PM pick in Los Angeles during daylight time is midnight
  UTC the next day, and `utils/date-format.ts` `toLocalDateOnly` on that ISO value would store the
  wrong day. `components/ui/date-range-picker.tsx` (`applyTime`) also normalizes a nonexistent
  2:30 AM to 3:30 AM before the writer sees it, so the picker hands the writer the picked calendar
  day and the `HH:MM` text separately, through create and edit. The payload builder and `saveShowAtomicOnline.ts` carry them into the saved `Show` and the local seed. The wizard's
  edit mode (`ShowCreationWizard/buildEditModeDraft.ts`, `showCreationWizardTransformers.ts`)
  reduces entry values to days today; it reads the times back and keeps them, and its save goes
  through the same `showUpdateFields` and `toSupabaseRow` path.
- Validation: `entryWindowPublishError` (defined in `features/payments/onlineEntryGate.ts`,
  called by `features/publishing/publishBlockers.ts`) and the wizard's entry-period check in
  `ShowCreationWizard/showCreationWizardValidation.ts` (today `toDatePart` on each date) compare
  moments, matching `show_publish_blockers_for`: a same-day window with open before close passes,
  the reverse is refused with the same message the server gives.
- Premium zone: `supabase/functions/generate-premium/index.ts` selects `trials(... )` but not
  `trials.timezone`, and the result's `show` has no zone. Add `timezone` to the trials select,
  resolve the entry-window zone with the same rule the server uses (the first trial's, then the
  `America/New_York` default; `_shared/showTimeZone.ts`), and return it as
  `show.entryWindowTimeZone`, beside `entryOpenTime` and `entryCloseTime`. Carry it through
  `types/premium-types.ts` `GeneratedPremium` and `premiumPublishSchema.ts`, which strips
  undeclared fields. Without it the PDF cannot tell a Central deadline from an Eastern one.
- Premium: `features/premium/premiumFacts.ts` builds `entry.opens` / `entry.closes` with the time
  and zone ("Monday, December 5, 2026, 8:00 AM Eastern"), so the style bodies change from one
  place. Midnight follows section 2: printed for every show, never suppressed. Three more places
  carry or format the dates on their own: `features/premium/premiumPublishSchema.ts` strips
  undeclared `show` fields, so it declares both times and the zone; `features/premium/pdf/covers/PosterCover.tsx`
  (`composeClosing(data.show.entryCloseDate)`) and `features/premium/pdf/AtAGlancePanel.tsx`
  format the raw close date, so they read the facts instead.

## 4. Mail-in reserve release

`get_judge_day_capacity_live` (latest: `20261114201700_myk9_1929_requested_entries_hold_their_seat.sql`)
releases the mail-in reserve when `mail_in_release_date <= CURRENT_DATE`, which is UTC: in US
zones it releases in the evening of the day before. Use `(now() AT TIME ZONE tz)::date` with the
same first-trial timezone. It is a separate migration and a separate concern, so it ships as its
own PR (PR 6), not inside PR 1.

## 5. Interaction with MYK9-2644

MYK9-2644 merged (`aa81a239b`, #4675) as "no switch, no migration": PR #4663, which added a
day-of entries switch, was replaced. So there is no switch on main for the day-of rule to read.
The combination is today's two-branch rule: an entry is day-of once the show-local date is after
the close day or has reached the start date; otherwise it is a pre-entry. After the closing
moment, exhibitors are refused and only officials can add an entry. The one open question is the
gap between a closing moment earlier than 11:59 PM and the end of that day, which only officials
can enter in; D1 (section 9) puts it to the owner. A club that takes no day-of entries leaves the
day-of fee blank and closes before the show. If a switch is added later, it decides whether
entries after the closing moment are taken at all.

## 6. Option B: do nothing, remove the time inputs

Remove the time half of the entry pickers (`showTime` off for the entry period) and say "closes
at the end of the day" everywhere. One small client PR, no migration, no edge deploys, and the
whole-day rule stays exactly as tested. The cost: the premium cannot print a closing time, which
AKC Ch. 3 §15 expects, and a club that closes at noon or 5 PM cannot say so. Today the picker
shows times that are silently ignored, which is the worst of both, so B is the right fallback if
A stalls, but A is what the owner chose.

## 7. Phasing

Each PR is independently mergeable. Until PR 5 writes a time, every show has 00:00 / 23:59 and
behaves exactly as today.

1. **Migration** (alone, never batched): columns, grants, defaults, `show_entry_window`,
   `submit_show_entries`, `create_show_with_children`, `show_publish_blockers_for`, the publish
   gate trigger and function, `request_own_entry_class_change` and `update_own_entry_jump_height`.
   After merge: `supabase db push` (owner confirms), then verify
   grants on the applied database.
2. **`stripe-checkout` gate.** After merge: deploy the function (owner confirms).
3. **Client readers**: shared helper, `getEntryStatus`, entry boundary tick, `useCountdown` and
   all eight styled landing pages, `ShowPublicLanding` (Enter gate and payment note), the
   registration wizard guards, `entryCloseDeadline` with its balance query and mapper, the boundary refresh, entry-change
   gates (`dayCheckIn`, `canModifyEntry`), `derivePullTiming`, cart gate, and `isDayOfShowEntry`
   only if D1 is (a). After merge: next Deploy myK9Show run.
4. **Premium**: `premiumFacts.ts`, `premiumPublishSchema.ts`, `PosterCover`, `AtAGlancePanel`
   and `generate-premium` (with the zone field). After merge: deploy `generate-premium` (owner confirms), next Deploy
   myK9Show run.
   Rollout for already-published premiums: adding columns with defaults does not advance a
   show's `updated_at`, and `features/premium/usePublishInfo.ts` checks the facts fingerprint
   only when the timestamps already say stale, so a published show keeps its date-only PDF with
   republish disabled. This PR makes the new time and zone fields part of the facts fingerprint
   (so every published premium reads as stale and republish is offered), and lists the published
   shows affected (a SQL query in the PR body) so they can be republished. Verify an existing
   download as well as a newly generated one.
5. **Writers**: wizard create (`buildCreateShowPayload`, `saveShowAtomicOnline`) and edit mode,
   Edit Show, `showUpdateFields` and the `ReplicatedShowsTable` write path, publish validation
   (`entryWindowPublishError`, `showCreationWizardValidation`). Last, so no time is stored before every reader honors it. After merge:
   next Deploy myK9Show run.
6. **Mail-in release** migration. After merge: `supabase db push` (owner confirms).

## 8. Testing

- SQL behavioural tests (new `supabase/tests/entry_window_times_test.sql`, beside
  `submit_entries_day_of_show_flag_test.sql`; these run only in CI). A new file does not run until
  it is listed in `scripts/qa/run-behavioral-sql-tests.sh` and its registry test
  `scripts/qa/run-behavioral-sql-tests.test.ts`; PR 1 registers it, and the PR is not done until
  the CI log shows the file ran:
  - Open and close: a show opening at 8:00 in America/Chicago refuses an exhibitor entry at 7:59
    and accepts one at 8:00 local; a 23:59 close accepts at 23:59:30 and refuses at 00:00 next
    day; a 17:00 close refuses an exhibitor at 17:01; a show in America/Los_Angeles checked at a
    UTC time on the other side of midnight.
  - DST, both transitions: a 1:30 AM close on 2027-11-07 accepts at the first 1:45 AM (06:45 UTC)
    and refuses at 07:31 UTC, after the second 1:30; a 2:30 AM close on 2027-03-14 resolves to
    08:30 UTC, accepting at 08:29 UTC and refusing at 08:31 UTC. The client and Deno helper tests
    assert the same instants.
  - Fee and stored flag, asserted together (the line's price and `entries.is_day_of_show` in one
    assertion): a backfilled show closing on its first trial day, entry taken that morning (day-of
    fee, flag true, as today); a show with no close date on its start date (day-of through the
    start-date fallback); and an official's entry at 17:01 on the close day of a 17:00 close,
    before the start date: pre-entry fee and flag false under D1 (b), day-of fee and flag true
    under D1 (a). A backfilled show (00:00 / 23:59) otherwise behaves exactly as today.
  - Entry changes at 5:00 and 5:01 PM for a 5:00 PM close (club setting off): `update_own_entry_jump_height`
    and `request_own_entry_class_change` both succeed at 17:00:30 and are refused at 17:01:00;
    with `allow_class_changes_after_close` on, the class change still succeeds at 17:01.
  - Publish gate, proposed row: accepts a same-day window with open before close, refuses the reverse at
    publish, and refuses an `UPDATE` that changes only `entry_close_time` of an already-published
    show to before its opening on the same day (the stored window is valid, so only `NEW` shows the
    error); a `BEFORE INSERT` with close before open is refused though no row exists.
  - PR 6 releases the reserve on the show's local day, not UTC's. It also updates the release-date
    matrix and the self-service release assertion in `myk9_1005_manager_judge_day_capacity_test.sql`,
    which expect release on UTC `CURRENT_DATE`; their expectations derive from the fixture's zone,
    so the suite passes when CI runs after UTC midnight but before show-local midnight.
- Unit tests (clock injected; every gate checked at 4:59 PM and 5:01 PM for a 5:00 PM close):
  - The shared helper, including both DST instants above; `getEntryStatus` at each boundary
    minute; `isDayOfShowEntry` unchanged under D1 (b) for an evening after the closing moment;
    `msUntilEntryDayBoundary` picking the opening and the closing moment.
  - The actual Enter action: render one styled landing page per `useCountdown` consumer family
    and `ShowPublicLanding`, and assert the Enter link is present at 4:59 PM and gone at 5:01 PM
    (the rendered control, not the hook's return value); `ShowPublicLanding`'s payment note at the
    same two minutes.
  - Registration wizard availability: `getEntryCloseAvailability` and `getEntryCloseSubmitBlocker`
    report closed at 5:01 PM and open at 4:59 PM, and not-yet-open one minute before an 8:00 AM
    opening; the wizard page renders its closed state at 5:01 PM.
  - Payment copy: `formatEntryCloseDeadline` prints "pay by December 19 at 5:00 PM" at 4:59 PM and
    no pay-by line at 5:01 PM, as rendered in `AmountDueSection`.
  - Entry changes: `isOrderEntryClosePast`, `classChangesClosedByShow` and both `canModifyEntry`
    read paths (replicated and PostgREST) at 4:59 and 5:01 PM; `derivePullTiming` labels a 6:00 PM
    pull after a 5:00 PM close `after_close`, and `getSuggestedPullRefundDecision` suggests
    `denied`, while a 4:00 PM pull stays `before_close` (suggestion only, the refund stays human).
  - Balance query: from a raw entry row with `shows.entry_close_date` and `entry_close_time`
    `17:00`, run the mapper in `entryBalanceSummary.ts` and render `AmountDueSection`, asserting
    "pay by December 19 at 5:00 PM", not the 11:59 PM text; a row with `23:59` prints 11:59 PM.
  - Refresh without remount, fake timers: mount `useEntryCloseAvailability` one minute before an
    8:00 AM opening, advance the clock across 8:00, and assert it flips to open with no
    remount; mount `AmountDueSection` at 4:50 PM for a 5:00 PM close, advance to 5:01 PM, and
    assert the pay-by line and Pay action are gone without waiting for the 15 minute tick.
  - The cart gate at the same two minutes; the `stripe-checkout` gate and `instantInTimeZone` with
    a Deno test.
  - Writers, from the picker through persistence: a 5:00 PM close picked in America/Los_Angeles
    during daylight time stores that calendar day and `17:00`, not the next day; a 2:30 AM pick on
    a spring-forward day stores `02:30` as typed (the server resolves it, section 2), not 3:30.
  - Writers: `buildCreateShowPayload` sending the times; `entryWindowPublishError` and
    `showCreationWizardValidation` accepting open-before-close on one day and refusing the
    reverse; `showUpdateFields` and `replicatedShowRowFields` covering both columns.
  - Edit paths, offline-first: for Edit Show and for the wizard's edit mode, change only the
    closing time to 5:00 PM and assert the queued mutation payload has `entry_close_time: '17:00'`
    and omits `entry_open_time`: `ReplicatedShowsTable.updateShow` narrows the payload through
    `services/replication/showUpdatePayload.ts` (`narrowShowUpdatePayload`) so an offline edit
    cannot replay stale values over another secretary's change. Then update the opening time on the
    server separately, replay the queued close-only edit, and assert both values survive; then
    clear the local replica,
    run a fresh sync from a server row holding those values, and assert the reopened form shows
    5:00 PM, so an optimistic local value cannot mask a dropped column.
- Premium: `allStylesMatrix.test.tsx` and `premiumFacts` tests assert the date, time and zone text
  in every style, including a chosen 12:00 AM opening and a backfilled show (12:00 AM / 11:59
  PM). One test takes a raw `generate-premium` response with both times and a
  Central-time zone, parses it through
  `premiumPublishSchema`, and renders the PDF, asserting the closing time and "Central" appear in
  the `PosterCover` closing block and in `AtAGlancePanel`; dropping the times or the zone from
  the schema fails it.
- One browser walk with two non-default times (8:00 AM is the wizard default, so it would not
  catch a writer that ignores the opening): create a show with entries opening tomorrow at 9:15 AM
  and closing at 5:00 PM, publish it, reopen the saved show and confirm both times read back, then
  confirm the public page text in the show's style, entry status and premium show 9:15 AM and
  5:00 PM, and that Enter appears at 9:15 AM and disappears at 5:01 PM (clock injected in the
  browser).
- Landing text: per style family, render the landing at 4:59 PM and assert the visible opening and
  closing text (with times), not only Enter visibility; `pendingEntryCopy` at 7:59 AM on a 9:15 AM
  opening day returns the dated opening copy.

## 9. Decisions for the owner

Decided 2026-12-01: (b)

D1. Day-of fee and registry flag between the closing moment and midnight. Today day-of starts the
day after the close day (or on the start date, whichever comes first). With a 5:00 PM close, only
officials can add entries between 5:01 PM and midnight; the question is which fee and flag those
entries get. Exhibitors are unaffected either way: a displayed 5:00 PM close accepts them through 5:00:59 PM
and refuses them from 5:01 PM (section 2), so the decision takes effect at 5:01 PM.

- (a) Day-of starts at the closing moment (5:01 PM for a displayed 5:00 PM close, the same
  instant exhibitors are first refused). One boundary for everything, but it changes pricing
  and the registry flag for those evening entries, and `isDayOfShowEntry` and
  `submit_show_entries` change together.
- (b) Day-of keeps today's calendar-day rule exactly; the closing time only stops exhibitor
  entries. No fee or flag changes for any show, and neither `isDayOfShowEntry` nor the day-of
  expression changes.

Recommendation: (b). It is the "preserve the rule exactly" option, it keeps PR 1 and PR 3
smaller, and an entry made the evening before the show is not a day-of-show entry for the
registry. The plan is written for (b); choosing (a) adds the two changes named in section 3 and
flips the one test case marked for it.
