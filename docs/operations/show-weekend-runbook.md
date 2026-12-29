# Show-weekend runbook (operator)

For entries opening (Fri 2027-01-22) and the March show weekend. Owner decisions of 2026-12-19
([MYK9-3240](https://linear.app/myk9-platform/issue/MYK9-3240)). Times are Central. Laura's half:
[`show-weekend-secretary-sheet.md`](show-weekend-secretary-sheet.md).

## Who watches

Richard, alone. Laura **phones or texts** him for anything urgent, not `/admin/support`. A P0 gets a
response within **5 minutes**.

- **Jan 22:** watch from 15 minutes before opening through the first 2 to 4 hours, then check periodically.
- **March:** from the morning until results are done, each show day.

## Before

- [ ] Deploy and merge freeze: [shared rules, "Show freezes"](../agents/shared-rules.md).
- [ ] Resize up (Thursday evening): [go-live runbook, "Compute size"](go-live-runbook.md#compute-size-resize-and-step-down).
- [ ] `/admin/health`: **Send a test alert to my phone**, then **Run now**. Check auth email delivery
      ([`supabase-auth-email.md`](supabase-auth-email.md)).
- [ ] Set up by Jan 22 (not yet confirmed): the two Sentry alerts and the uptime monitor in
      ["Alerts to turn on"](#alerts-to-turn-on).

## Alerts to turn on

Once, in Sentry (the app's own project). No new account. Labels can differ slightly by plan.

1. **Uptime.** Open [sentry.io/monitors](https://sentry.io/monitors/). Sentry may already have made an
   uptime monitor for the site; if so, edit it. Otherwise **Create Monitor → Uptime**. URL
   `https://myk9show.com`, interval **1 minute**, failure tolerance **3**. The free plan has one uptime
   monitor, and one is enough: show pages are served by the same file as the home page.
2. **Downtime email.** **Alerts → Create Alert**, source the uptime monitor, action: email you. Sentry
   sends nothing for downtime without this.
3. **New errors.** **Alerts → Create Alert**, **All issues in a project**, environment production,
   **WHEN** a new issue is created, **THEN** email you. This covers every route, including entry,
   checkout and sign-in.
4. **Error spike.** **Monitors → Create Monitor → Metric**, number of errors, 5 minute interval,
   threshold **above 5**, connected to an email alert. If your plan does not offer it, keep 3.

This only shows that the website answers. `/admin/health` watches the database.

## Watch

Open four tabs: `/admin/dashboard` with `/admin/health`; Stripe (Payments, and Webhooks: `stripe-webhook`
returning 200); Supabase Reports and Edge Function logs (`stripe-checkout`, `stripe-webhook`; look for
`PGRST003` or `57014`); Sentry Issues sorted by Last Seen.

Every 10 minutes during the opening rush, run both (read-only). No rows is good.

```sql
-- Paid online, but an entry is missing. Check for a refund or withdrawal first.
-- A webhook that never arrived shows in Stripe, not here.
select o.id, o.paid_at, o.amount_cents, o.refunded_cents
from public.stripe_orders o
where o.order_type = 'entry' and o.status = 'succeeded' and o.created_at > now() - interval '1 day'
  and (coalesce(cardinality(o.entry_ids), 0) = 0
    or exists (select 1 from unnest(o.entry_ids) x(id)
               left join public.entries e on e.id = x.id and e.deleted_at is null
               where e.id is null));

-- Classes over their entry limit (a secretary override also shows; judge-day limits do not).
with c as (
  select c.id, c.max_entries from public.classes c
  join public.trials t on t.id = c.trial_id
  where t.date >= current_date and c.deleted_at is null and c.max_entries > 0
)
select a.class_id, a.entry_count, c.max_entries
from c join public.class_entry_availability((select array_agg(id) from c), null, false) a
  on a.class_id = c.id
where a.entry_count > c.max_entries;
```

## What counts as an incident (P0)

- **Entries opening:** several exhibitors cannot sign in or submit; Stripe checkout failing; a paid
  entry missing; a double charge; a class over-booked.
- **Show weekend:** scores not saving; the secretary locked out of Show Desk; entries missing from a
  ring or run order.

## First three steps

Full method: the [`incident-triage`](../../.claude/skills/incident-triage/SKILL.md) skill. Inside a
freeze, only an emergency rollback or flag flip ships ([rollback](go-live-runbook.md#rollback-appendix)).

**Scores not saving**

1. Ask what the device says. **"Not sent yet"** means the score is safe on that device: keep the app
   open, find signal, and do **not** sign out or clear browser data.
2. One device or all? If all, check `/admin/health`, Supabase Reports and logs, and whether a deploy or
   migration just landed.
3. Ring blocked more than 5 to 10 minutes: move to paper (proposed, below).

**Sign-in failing**

1. One person or many? Check [status.supabase.com](https://status.supabase.com). Tell anyone already
   signed in not to sign out.
2. Many: check Supabase Auth logs, Sentry and the latest deploy. One: follow
   [Cannot sign in](../support/investigation-cookbook.md#cannot-sign-in).
3. Judge or steward: give them their passcode (**Show tools → Access codes**). Secretary locked out
   during the show: run on paper while you fix it.

**Payments failing**

1. Stripe: are charges failing, or succeeding with the webhook failing? Resend failed webhook events.
2. Read the `stripe-checkout` and `stripe-webhook` logs. For a paid entry that is missing, follow
   [the cookbook](../support/investigation-cookbook.md#payment-processed-entry-missing). Never insert
   entries by hand, and refunds need your approval.
3. Checkout broken for everyone: close entries in the show's settings, tell Laura, then use the
   [rollback appendix](go-live-runbook.md#rollback-appendix).

## Paper fallback (PROPOSED: Laura has not agreed yet)

If software blocks a ring for more than 5 to 10 minutes, the ring switches to paper. It never waits.
What to print is on [Laura's sheet](show-weekend-secretary-sheet.md); how the packet works and how
results are typed back in is in [`emergency-trial-packet.md`](emergency-trial-packet.md). Before typing
paper scores, reconnect the scoring devices and let them send, so nothing is entered twice.

No-internet venue: [the night-before list](../user-guides/secretary-guide.md#the-night-before-a-show-with-no-internet)
and the [device walk](../reference/offline-show-day-walk.md) (not yet done). Includes saving a copy of
unsent work.

## Open

- Laura's agreement to the paper fallback, and whether the March venue has Wi-Fi or cell service.

## After

Step the compute back down to **Small**: Sunday evening, Jan 24, after entries open; Monday evening after
March results are released ([go-live runbook](go-live-runbook.md#compute-size-resize-and-step-down)).

Write what happened in `docs/qa/findings.md` and file follow-ups.
