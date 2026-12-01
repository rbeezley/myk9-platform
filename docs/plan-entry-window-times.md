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
`now() >= closes_at`. One SQL function, `private.show_entry_window(show_id)`, returns both
instants, and every SQL reader calls it. Resolving at read time means a later change to a
trial's timezone moves the moment with it, which a stored instant would not.

DST: comparing instants means a moment happens once. A repeated fall-back time (1:30 AM on
2027-11-07) and a nonexistent spring-forward time (2:30 AM on 2027-03-14) resolve the way
Postgres resolves `timestamp AT TIME ZONE` for them; the client helper restates that exact
resolution and the SQL tests pin it, so the server, checkout and the page agree. Both cases are
tested.

Why not store a real instant in the existing columns: every day reader would change at once, and
an instant goes stale when the first trial's timezone or date changes.

Backfill: existing shows get the defaults, 00:00 and 23:59, which is the whole-day rule exactly
(23:59 plus one minute is the next midnight). No discriminator and no second code path. New
shows get 8:00 AM and 11:59 PM from the wizard.

Migration: `ALTER TABLE` adds the columns; anon and authenticated need `SELECT` on them, because
the public page reads them. If `shows` uses column-level grants, add explicit
`GRANT SELECT (entry_open_time, entry_close_time) ON public.shows TO anon, authenticated`. After
`db push`, verify against the applied database through `pg_attribute.attacl` and
`pg_class.relacl`, never the migration text.

## 3. Readers and writers kept in step

Server (one migration, PR 1):

- `submit_show_entries` (latest: `20261201183700_myk9_2520_refuse_desk_payment_without_record_right.sql`):
  the open and close guards and `v_is_day_of_show` read `private.show_entry_window`. The day-of
  rule keeps both of today's branches: day-of once the closing moment has passed, OR once the
  show-local date has reached the start date (also the fallback for a show with no close date).
  Only the first branch changes, from a day to a moment. So a backfilled show that closes on its
  first trial day still prices and flags that morning's entries as day-of, exactly as now. Rebuild
  from the latest definition at the time of writing.
- `create_show_with_children`: read `entry_open_time` / `entry_close_time` from `p_show`.
- `private.show_publish_blockers_for`: `entry_dates_out_of_order` compares the moments, so a
  same-day window with open before close passes.
- `public.enforce_show_publish_gate` and `trg_enforce_show_publish_gate`: the trigger fires on
  `UPDATE OF ... entry_open_date, entry_close_date`, and the function's `v_dates_changed` reads
  only the dates. Add both time columns to each, so a time-only edit of a published show (close
  moved before open on the same day) is re-checked and refused.

Edge functions:

- `stripe-checkout/index.ts` (open/close gate near `showOnlineEntryRefusal`): select the times
  and compare the show's local wall clock with the moments. `_shared/showTimeZone.ts` gains a
  wall-clock helper beside `calendarDateInTimeZone`. Deploy:
  `bash scripts/supabase.sh functions deploy stripe-checkout --workdir apps/myk9show --remote=sojmvhhwsjxmfistvzbe --yes --no-verify-jwt`.
- `generate-premium/index.ts`: select the times and pass them into `show`. Deploy:
  `bash scripts/supabase.sh functions deploy generate-premium --remote=sojmvhhwsjxmfistvzbe --yes --no-verify-jwt`.

Client (one shared helper, `features/_shared/entryWindowMoment.ts`, built on
`utils/calendarDate.ts`, returning the show-local `YYYY-MM-DDTHH:MM` of now, open and close):

- `utils/entryStatusUtils.ts` `getEntryStatus`: `not_yet_open` and `closed` use the moments;
  labels gain the time ("Entries open Dec 5 at 8:00 AM").
- `features/_shared/isDayOfShowEntry.ts`: the close branch becomes "after the closing moment";
  the start-date branch stays. Its header and the SQL in PR 1 change together; the header says so.
- `features/_shared/landing/entryOpenBoundary.ts` and `hooks/useEntryOpenBoundaryTick.ts`: the
  next boundary is the earliest of next local midnight, the opening moment and one minute after
  the closing moment.
- `components/cart/CartSummary.tsx` cart gate: today it uses the exhibitor's local day. Use the
  show's zone and the closing moment; the cart's show join gains the close time and the first
  trial's timezone.
- Public pages: `components/shows/ShowDetails/ShowPublicLanding.tsx` (its Enter gate and its
  payment note) and `features/_shared/landing/landingData.ts` print the times through the same
  helper. `features/_shared/hooks/useCountdown.ts` derives `closed` from the day today, and every
  styled landing page (`features/{headline,heritage,gazette,fieldGuide,poster}/landing/...`) reads
  it, so it moves to the closing moment too.
- Registration wizard: `pages/RegistrationWizardPage/entryCloseGuard.ts` and
  `useEntryCloseAvailability.ts` gate opening and closing on their own; both use the helper.
- Pay-by copy: `features/payments/entryCloseDeadline.ts` (rendered by
  `pages/exhibitor/AmountDueSection.tsx`) says "pay by" until the closing moment, with its time.
- Edit Show (`components/panels/edit/ShowEditBasicInfoTab.tsx`, `ShowEditForm.tsx`,
  `ShowEditPanel.helpers.ts`, `ShowEditPanel.types.ts`): drop `dateOnly` for the entry period,
  read both times back and save them. The MYK9-2565 bug class (a saved field reopening at its
  default) is guarded by `services/mappers/replicatedShowRowFields.ts` and its test; add both
  columns there, plus `services/replication/showRowMapping.ts`, `services/mappers/showMappers.ts`
  and the `Show` type. The queued write is built by `toSupabaseRow` in
  `services/replication/ReplicatedShowsTable.ts`; it must carry both columns, or the edit is
  dropped while the optimistic local row still shows it.
- Wizard create and edit: `buildCreateShowPayload.ts` sends `entry_open_time` /
  `entry_close_time` (`HH:MM` from the picked `Date`) beside the dates. The wizard's edit mode
  (`ShowCreationWizard/buildEditModeDraft.ts`, `showCreationWizardTransformers.ts`) reduces entry
  values to days today; it reads the times back and keeps them.
- Validation: `features/publishing/publishBlockers.ts` (`entryWindowPublishError`) and the
  wizard's entry-period validation compare moments, matching `show_publish_blockers_for`.
- Premium: `features/premium/premiumFacts.ts` builds `entry.opens` / `entry.closes` with the time
  and zone ("Monday, December 5, 2026, 8:00 AM Eastern"), so the style bodies change from one
  place. Midnight prints as "12:00 AM" for every show, backfilled or chosen: without a
  discriminator, 00:00 cannot tell the two apart, and a chosen midnight must not vanish. Three
  more places carry or format the dates on their own: `features/premium/premiumPublishSchema.ts`
  strips undeclared `show` fields, so it declares both times; `features/premium/pdf/covers/PosterCover.tsx`
  (`composeClosing`) and `features/premium/pdf/AtAGlancePanel.tsx` format the raw close date, so
  they read the facts instead.

## 4. Mail-in reserve release

`get_judge_day_capacity_live` (latest: `20261114201700_myk9_1929_requested_entries_hold_their_seat.sql`)
releases the mail-in reserve when `mail_in_release_date <= CURRENT_DATE`, which is UTC: in US
zones it releases in the evening of the day before. Use `(now() AT TIME ZONE tz)::date` with the
same first-trial timezone. It is a separate migration and a separate concern, so it ships as its
own PR (PR 6), not inside PR 1.

## 5. Interaction with MYK9-2644

MYK9-2644 merged (`aa81a239b`, #4675) as "no switch, no migration": PR #4663, which added a
day-of entries switch, was replaced. So there is no switch on main for the day-of rule to read.
The combination is today's two-branch rule with a moment in place of the close day: an entry is
day-of once the closing moment has passed or the show has started (show-local date at or after
the start date); otherwise it is a pre-entry. After the closing moment, exhibitors are refused
and only officials can add an entry.
A club that takes no day-of entries leaves the day-of fee blank and closes before the show. If a
switch is added later, it decides whether entries after the closing moment are taken at all; the
closing moment stays the day-of boundary.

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
   gate trigger and function. After merge: `supabase db push` (owner confirms), then verify
   grants on the applied database.
2. **`stripe-checkout` gate.** After merge: deploy the function (owner confirms).
3. **Client readers**: shared helper, `getEntryStatus`, `isDayOfShowEntry`, entry boundary
   tick, `useCountdown` and the styled landing pages, `ShowPublicLanding`, the registration
   wizard guard, `entryCloseDeadline`, cart gate. After merge: next Deploy myK9Show run.
4. **Premium**: `premiumFacts.ts`, `premiumPublishSchema.ts`, `PosterCover`, `AtAGlancePanel`
   and `generate-premium`. After merge: deploy `generate-premium` (owner confirms), next Deploy
   myK9Show run.
5. **Writers**: wizard create and edit mode, Edit Show, `ReplicatedShowsTable` write path,
   publish validation. Last, so no time is stored before every reader honors it. After merge:
   next Deploy myK9Show run.
6. **Mail-in release** migration. After merge: `supabase db push` (owner confirms).

## 8. Testing

- SQL behavioural tests (new `supabase/tests/entry_window_times_test.sql`, beside
  `submit_entries_day_of_show_flag_test.sql`; these run only in CI): a show opening at 8:00 in
  America/Chicago refuses an exhibitor entry at 7:59 and accepts one at 8:00 local; a 23:59 close
  accepts at 23:59:30 and refuses at 00:00 next day; a 17:00 close refuses at 17:01 and marks an
  official's entry at 17:01 as day-of; a show in America/Los_Angeles checked at a UTC time on the
  other side of midnight; DST: a 1:30 AM close on 2027-11-07 stays closed through the repeated
  hour, and a 2:30 AM close on 2027-03-14 resolves to the instant the helper also computes. Fee
  and stored `is_day_of_show` asserted together for: a backfilled show closing on its first trial
  day (an entry taken that morning, before the close, is day-of, as today), a show with no close date
  (start-date fallback), and a 17:00 close before the start date. A backfilled show (00:00 /
  23:59) otherwise behaves exactly as today. The publish gate accepts a same-day window with open
  before close, refuses the reverse at publish, and refuses a time-only update of an
  already-published show that moves close before open. PR 6 releases the reserve on the show's
  local day, not UTC's.
- Unit tests: the shared helper, including both DST transitions; `getEntryStatus` and
  `isDayOfShowEntry` at each boundary minute with an injected clock; `msUntilEntryDayBoundary`
  picking the opening moment; at 5:01 PM after a 5:00 PM close: the cart gate, `useCountdown` on
  a styled landing page (Enter gone), `ShowPublicLanding`'s payment note, the registration wizard
  guard and the `entryCloseDeadline` copy; `buildCreateShowPayload` sending the times; the wizard
  edit mode keeping a 5:00 PM close; Edit Show's queued `toSupabaseRow` payload carrying both
  columns, then reopening after a fresh sync (not the optimistic row) as 5:00 PM;
  `replicatedShowRowFields` covering both columns; the `stripe-checkout` gate with a Deno test.
- Premium: `allStylesMatrix.test.tsx` and `premiumFacts` tests assert the date, time and zone text
  in every style, including a chosen 12:00 AM opening; one test parses an edge response through
  `premiumPublishSchema` and renders the PDF, so a dropped field fails, and the Poster cover and
  at-a-glance panel show the closing time.
- One browser walk: create a show with entries opening tomorrow at 8:00 AM and closing at 5:00 PM,
  publish it, confirm the public page, entry status and premium show both times, then confirm
  Enter appears and disappears at the moments (clock injected in the browser).
