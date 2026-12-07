# Security review: MYK9-1960 (urgent money alerts page site admins' phones)

**Mode:** Diff Review (branch: `claude/project-thread-3kx0v4`)
**Date:** 2026-12-07
**Checklist version:** references/checklist.md @ 046b08942
**Categories run:** 2 (edge function auth), 5 (data exposure), 6 (payment), 7 (input validation)

## Scope

Edge code only, no migration: the dispute alert (`stripe-webhook/disputeAlert.ts`), the failed payout, reconciled-amount mismatch and reconciled-with-Stripe alerts (`cron-process-payouts`), and the nightly Stripe check (`cron-stripe-reconcile`) mark their alerts urgent with kinds already on MYK9-2402's allowlist. The daily payout-waiting reminder page was split out of this PR.

## Findings

None.

## What was checked

- **Who can raise a page.** `operator_alerts` grants on a local database built from every migration: postgres and service_role all, authenticated SELECT only (under `operator_alerts_select`, site admins), no anon. Only service-role edge code inserts alerts, so only it can mark one urgent. No schema change.
- **Who is paged.** Unchanged: page-operator resolves current site admins with an account (2402). No caller can name a recipient.
- **Lock-screen content.** The push carries only text rendered from the allowlisted `page_kind` and a show name the writer took from the database (the order's show for a dispute, the payout run's show). No amount, card, bank, exhibitor or Stripe id reaches the payload; those stay in the email and the alert detail. Unit tests pin the payload for each money kind.
- **Stripe.** No new Stripe call, no money movement. The dispute path adds one service-role read of `stripe_orders.show_id` by payment intent (unique); a failed read pages without the show. The webhook's signature check is unchanged.
- **Duplicates.** A re-delivered dispute, a repeated payout failure and a lasting mismatch hit the open row's dedupe key, store nothing and page nothing.
- **Input.** No new client input. No SQL changes.
