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
read in UTC), so the many day-only readers (`entryCloseDeadline.ts`, `useCountdown.ts`, browse
filters, exports) keep working. Add two columns:

- `shows.entry_open_time time NOT NULL DEFAULT '00:00'`
- `shows.entry_close_time time NOT NULL DEFAULT '23:59'`

The moment is the wall-clock time on that day in the show's timezone (the first trial's
`timezone`, the rule `submit_show_entries` already uses). Compared as local time:
`(now() AT TIME ZONE tz) < open_day + open_time` (not yet open) and
`(now() AT TIME ZONE tz) >= close_day + close_time + interval '1 minute'` (closed; "closes at
11:59 PM" accepts through 11:59:59). `AT TIME ZONE` handles DST, and a later change to a trial's
timezone moves the moment with it, which an absolute instant would not.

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
  the open and close guards and `v_is_day_of_show` read the two times. Rebuild from the latest
  definition at the time of writing.
- `create_show_with_children`: read `entry_open_time` / `entry_close_time` from `p_show`.
- `private.show_publish_blockers_for`: `entry_dates_out_of_order` compares the moments, so a same-day
  window with open before close passes.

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
- `features/_shared/isDayOfShowEntry.ts`: day-of starts after the closing moment. Its header and
  the SQL in PR 1 change together; the header says so.
- `features/_shared/landing/entryOpenBoundary.ts` and `hooks/useEntryOpenBoundaryTick.ts`: the
  next boundary is the earliest of next local midnight, the opening moment and one minute after
  the closing moment.
- `components/cart/CartSummary.tsx` cart gate: today it uses the exhibitor's local day. Use the
  show's zone and the closing moment; the cart's show join gains the close time and the first
  trial's timezone.
- Public page: `components/shows/ShowDetails/ShowPublicLanding.tsx` and
  `features/_shared/landing/landingData.ts` print the times through the same helper.
- Edit Show (`components/panels/edit/ShowEditBasicInfoTab.tsx`, `ShowEditForm.tsx`,
  `ShowEditPanel.helpers.ts`, `ShowEditPanel.types.ts`): drop `dateOnly` for the entry period,
  read both times back and save them. The MYK9-2565 bug class (a saved field reopening at its
  default) is guarded by `services/mappers/replicatedShowRowFields.ts` and its test; add both
  columns there, plus `services/replication/showRowMapping.ts`, `services/mappers/showMappers.ts`
  and the `Show` type.
- Wizard: `buildCreateShowPayload.ts` sends `entry_open_time` / `entry_close_time` (`HH:MM`
  from the picked `Date`) beside the dates.
- Premium: `features/premium/premiumFacts.ts` builds `entry.opens` / `entry.closes` with the time
  and zone ("Monday, December 5, 2026, 8:00 AM Eastern"), so every style (Standard, Gazette,
  Poster, Field Guide bodies and covers) changes from one place. An open time of 00:00 (only a
  backfilled show has one) prints the date alone rather than "12:00 AM".

## 4. Mail-in reserve release

`get_judge_day_capacity_live` (latest: `20261114201700_myk9_1929_requested_entries_hold_their_seat.sql`)
releases the mail-in reserve when `mail_in_release_date <= CURRENT_DATE`, which is UTC: in US
zones it releases in the evening of the day before. Use `(now() AT TIME ZONE tz)::date` with the
same first-trial timezone. It is a separate migration and a separate concern, so it ships as its
own PR (PR 6), not inside PR 1.

## 5. Interaction with MYK9-2644

MYK9-2644 merged (`aa81a239b`, #4675) as "no switch, no migration": PR #4663, which added a
day-of entries switch, was replaced. So there is no switch on main for the day-of rule to read.
The combination is: the closing moment is the only boundary. Before it, an entry is a pre-entry;
after it, exhibitors are refused and only officials can add an entry, which is a day-of entry.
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

1. **Migration** (alone, never batched): columns, grants, defaults, `submit_show_entries`,
   `create_show_with_children`, `show_publish_blockers_for`. After merge: `supabase db push`
   (owner confirms), then verify grants on the applied database.
2. **`stripe-checkout` gate.** After merge: deploy the function (owner confirms).
3. **Client readers**: shared helper, `getEntryStatus`, `isDayOfShowEntry`, entry boundary
   tick, cart gate, public page. After merge: next Deploy myK9Show run.
4. **Premium**: `premiumFacts.ts` and `generate-premium`. After merge: deploy `generate-premium`
   (owner confirms), next Deploy myK9Show run.
5. **Writers**: wizard payload and Edit Show read-back. Last, so no time is stored before every
   reader honors it. After merge: next Deploy myK9Show run.
6. **Mail-in release** migration. After merge: `supabase db push` (owner confirms).

## 8. Testing

- SQL behavioural tests (new `supabase/tests/entry_window_times_test.sql`, beside
  `submit_entries_day_of_show_flag_test.sql`; these run only in CI): a show opening at 8:00 in
  America/Chicago refuses an exhibitor entry at 7:59 and accepts one at 8:00 local; a 23:59 close
  accepts at 23:59:30 and refuses at 00:00 next day; a 17:00 close refuses at 17:01 and marks an
  official's entry at 17:01 as day-of; a show in America/Los_Angeles checked at a UTC time on the
  other side of midnight; a close on a DST change day (2027-03-14 and 2027-11-07 in a US zone);
  a backfilled show (00:00 / 23:59) behaves exactly as today; the publish gate accepts a same-day
  window with open before close and refuses the reverse; PR 6 releases the reserve on the show's
  local day, not UTC's.
- Unit tests: the shared helper; `getEntryStatus` and `isDayOfShowEntry` at each boundary minute
  with an injected clock; `msUntilEntryDayBoundary` picking the opening moment; the cart gate;
  `buildCreateShowPayload` sending the times; Edit Show reopening a saved 5:00 PM close as 5:00 PM;
  `replicatedShowRowFields` covering both columns; the `stripe-checkout` gate with a Deno test.
- Premium: `allStylesMatrix.test.tsx` and `premiumFacts` tests assert the date, time and zone text
  in every style, and a backfilled show prints no misleading "12:00 AM" open time.
- One browser walk: create a show with entries opening tomorrow at 8:00 AM and closing at 5:00 PM,
  publish it, confirm the public page, entry status and premium show both times, then confirm
  Enter appears and disappears at the moments (clock injected in the browser).
