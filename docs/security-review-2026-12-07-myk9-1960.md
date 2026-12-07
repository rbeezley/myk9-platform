# Security review: MYK9-1960 (urgent money alerts page site admins' phones)

**Mode:** Diff Review (branch: `claude/project-thread-3kx0v4`)
**Date:** 2026-12-07
**Checklist version:** references/checklist.md @ 046b08942
**Categories run:** 1 (RLS), 2 (edge function auth), 3 (RBAC and privilege), 5 (data exposure), 6 (payment), 7 (input validation)

## Scope

Migration `20261207031900_myk9_1960_money_alert_pages.sql` (the `page_kind` allowlist gains `payout_waiting`; `private.operator_page_is_due` skips the 30-minute reminder for it; `public.operator_alerts_payout_approval_reminder` re-arms and queues the page when an urgent daily reminder refreshes the open alert). Edge code: the dispute alert (`stripe-webhook/disputeAlert.ts`), the failed payout and reconciled-amount mismatch alerts (`cron-process-payouts`), the daily approval reminder, the nightly Stripe check (`cron-stripe-reconcile`), and page-operator's lock-screen text.

## Findings

None.

## What was checked

- **Who can raise a page.** `operator_alerts` grants on the applied local database: postgres and service_role all, authenticated SELECT only (under `operator_alerts_select`, site admins), no anon. Only service-role edge code inserts alerts, so only it can mark one urgent or trigger the re-arm. No new table, policy or grant.
- **Function privileges.** `operator_alerts_payout_approval_reminder()`: postgres and service_role only (`pg_proc.proacl`), unchanged; it stays `SECURITY DEFINER` with `search_path = ''`. `private.operator_page_is_due`: postgres only, unchanged. The re-arm calls the existing `private.enqueue_operator_page`, which reads the Vault secrets and posts with the push webhook secret, as the 2402 insert trigger does; its failure is caught and the row stays pending for the sweep.
- **Who is paged.** Unchanged: page-operator resolves current site admins with an account (2402). No caller can name a recipient.
- **Lock-screen content.** The push carries only text rendered from the allowlisted `page_kind` and a show name the writer took from the database (the payout's show, the order's show for a dispute, the payout run's show). No amount, card, bank, exhibitor or Stripe id reaches the payload; those stay in the email and the alert detail. Unit tests pin the payload for each money kind.
- **Stripe.** No new Stripe call, no money movement. The dispute path adds one service-role read of `stripe_orders.show_id` by payment intent (unique); a failed read pages without the show. The webhook's signature check is unchanged.
- **Duplicates.** A re-delivered dispute, a repeated payout failure and a lasting mismatch hit the open row's dedupe key, store nothing and page nothing. The daily reminder pages once a day because the payout run stamps `approval_reminded_at` before raising it (20-hour interval), and the re-arm happens only while the payout is still `awaiting_approval`.
- **Input.** No new client input. SQL is static; the trigger compares the dedupe-key suffix to a UUID pattern before casting it, as before.
