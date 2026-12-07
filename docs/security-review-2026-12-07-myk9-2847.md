# Security review: MYK9-2847 (daily payout-waiting reminder pages site admins' phones)

**Mode:** Diff Review (branch: `claude/project-thread-d4xkyb`)
**Date:** 2026-12-07
**Categories run:** 1 (RLS and grants), 2 (edge function auth), 5 (data exposure), 6 (payment), 7 (input validation)

## Scope

Migration `20261207051300_myk9_2847_payout_waiting_page.sql` (page_kind allowlist, the
"still open" rule, one unique index, the new `public.page_payout_waiting(uuid)` and the
re-created `show_payouts_approval_reminder()` trigger function), the payout run's reminder
pass (`cron-process-payouts/approvalReminders.ts`, `approvalReminderStore.ts`) and
page-operator's lock-screen text.

## Findings

None.

## What was checked

- **Who can raise a page.** `page_payout_waiting` is `SECURITY DEFINER`, `search_path = ''`,
  EXECUTE revoked from PUBLIC, anon and authenticated, granted to service_role only. The
  behavioral test checks `has_function_privilege` for all three roles on a database built
  from every migration. No table, column or policy is added; `operator_alerts` grants are
  unchanged (authenticated SELECT for site admins only, no anon).
- **Who is paged.** Unchanged: page-operator resolves current site admins with an account
  (MYK9-2402). The caller passes only a payout id; the function reads the show from the
  payout row and pages nobody when the payout is not `awaiting_approval`.
- **Lock-screen content.** Rendered from the allowlisted `page_kind` and the verified show
  name only: "A payout is waiting for your approval for <show>". No amount, bank or Stripe
  id reaches the push; the board row's detail holds only the payout and show ids. Unit test
  pins the payload and its link (`/admin/payouts`, a same-origin path).
- **Money.** No money moves and no payout state changes. The function takes a
  `FOR NO KEY UPDATE` lock on the payout row (the MYK9-2182 lock order: payout, then
  alerts) and writes only `operator_alerts`. The re-created status trigger adds one UPDATE
  resolving page rows; its existing body is copied from the latest definition (2182).
- **Abuse and floods.** At most one page row per payout per 20 hours, checked under the
  payout row's lock and counting resolved rows too, so a re-run, a board resolve or a retry
  cannot page twice in a day. A unique index on the page key (open or resolved) is the
  backstop.
- **Input.** The payout id is a uuid parameter; a NULL or unknown id answers `not_waiting`.
  The `LIKE` prefix is built from a uuid, which holds no wildcard characters.
