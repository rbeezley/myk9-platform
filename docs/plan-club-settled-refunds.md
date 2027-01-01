# Refunds the club settles itself, recorded on the entry (MYK9-2303)

> **Status:** Active

Money work with a migration. Split from MYK9-1953. Owner decision 2026-11-13: after the payout the club settles a refund with the exhibitor directly; the operator clawback is the exception. MYK9-2302 (merged) already says so in the refusal.

Owner answers (2026-11-20, on MYK9-2303): build it; label "Refunded by the club"; partial amounts and several records per entry, capped; the platform never recovers a club-settled amount; a mistake is fixed by a reversing record, never an edit; offered only after the payout.

Owner answer (2026-12-11, Option A): refuse the record whenever the checkout has any refund made outside the app. Nobody is asked to say which entry such a refund was for.

An earlier build (PRs 4276 and 4292) was closed because it compared Stripe's total with the entries' total, which cannot tell one $15 app refund from a $15 dashboard refund. This build asks where each refund came from instead.

## What exists today, and why

- **Per-entry card refund.** `RefundEntryDialog` (opened per entry from `EntryListCard` and `PullManagementTab`) calls `stripe-refund-entry` against the entry's money root (`moneyRootEntryId`). Once the show's payout is `completed` the server refuses with `payout_already_sent`, and the dialog says the club pays the exhibitor directly. This dialog already knows exactly which entry is meant, which a group's payment menu does not.
- **Group payment menu.** `EnrollmentCard`'s "Change" menu is the desk ledger (`show_payments`, cash/check, via `record_enrollment_payment`). A card checkout gets a form when its payment lands, so the menu can show on card groups, but it is one menu for several class entries and it reconciles the cash box. Not the place for this.
- **Card refund columns.** `entries.refund_amount`, `refund_notes`, `refunded_at` are written only as service role: `stripe-refund-entry` and `stripe-refund-show` (through `stamp_show_refund_entries`). The trigger `restrict_entry_refund_columns` rejects every other writer. Payout math (`payoutLedger.ts`) subtracts `refund_amount` from the club's share.
- **Payout state.** `show_payouts` holds at most one non-failed row per show; `pending`, `processing`, `completed`, `failed`. Only `completed` means the club received the money. Show secretaries and club admins can read it (`show_payouts_select`).
- **Readers.** The Financial Report (`financialReportTotals.ts`) shows `netRetained = collected - refunded`. The refund-to-decide rule (`paidOnlineUnrefundedRemoval` in `pullReconciliation.ts`) treats `refund_amount > 0`, `refunded_at` or a `denied` decision as decided. All of them read entry rows, most through the replicated entries cache.

Reusing `refund_amount` is wrong: it is service-role-only, it would shrink a payout that already went, and every reader would call it a Stripe refund.

## Shape

### Control: the per-entry refund dialog

No new page and no new menu item. `RefundEntryDialog` reads the show's non-failed payout row when it opens.

- **`completed`:** the dialog shows the club form instead of the card form (`ClubSettledRefundForm`, a sibling component). Title "Refunded by the club". First line: "The club has already been paid for this show, so no card refund is issued. Record only money the club already paid the exhibitor." Fields: amount (prefilled with the remaining balance, never above it), date paid (defaults to today on the show's calendar, never later), how (check, cash, other), reference (check number), note. Below the form, the entry's earlier club records, each with "This was a mistake…" which records the reversal after a confirm.
- **Not completed (none, `pending`, `processing`, `failed`):** the card form as today. A server `payout_already_sent` refusal (a payout that completed while the dialog was open) switches the dialog to the club form.
- **Offline:** the club form is online-only; it says "Needs a connection" and disables Save instead of queuing. Recording happens after the show and the payout, never ringside, and CLAUDE.md allows direct RPCs on explicitly online-only money paths.

Because the dialog is per entry and posts the money root, refunding one class never touches a sibling class in the same checkout.

### Data

**Ledger `public.club_settled_refunds`** (the record of truth):

| column           | notes                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| id               | uuid pk                                                                                                                                           |
| show_id          | FK shows, RESTRICT                                                                                                                                |
| entry_id         | FK entries, RESTRICT (the money root)                                                                                                             |
| amount           | numeric(10,2), `<> 0`. Positive: money the club paid back. Negative: a reversal                                                                   |
| reverses_id      | FK to this table, UNIQUE, NULL on a payment. A reversal carries the original's id and `amount = -original.amount`; UNIQUE stops a second reversal |
| paid_on          | date, NOT NULL on a payment, NULL on a reversal                                                                                                   |
| method           | `check` / `cash` / `other`, NOT NULL on a payment, NULL on a reversal                                                                             |
| reference, note  | text, optional                                                                                                                                    |
| recorded_by      | person id of the caller                                                                                                                           |
| client_refund_id | uuid UNIQUE, retry key                                                                                                                            |
| created_at       | timestamptz                                                                                                                                       |

CHECKs tie the shape together: a payment has `amount > 0`, `reverses_id IS NULL`, `paid_on` and `method`; a reversal has `amount < 0` and `reverses_id`. Rows are never updated or deleted.

**Cached total `entries.club_refunded_amount`** numeric(10,2) NOT NULL DEFAULT 0: the net of the entry's ledger rows, written in the same transaction as each ledger row. It exists so every reader that already loads entries (the replicated cache, reports, the refund-to-decide rule) gets the figure with no second read. A trigger rejects any value that is not the sum of the entry's ledger rows, whoever writes it, so only the two functions, which write the ledger row first, can move it. The card refund columns and `restrict_entry_refund_columns` are unchanged.

**Grants** (MYK9-93 recipe, as in `20261031163700_myk9_1601_entry_form_notes.sql`): `REVOKE ALL ON public.club_settled_refunds FROM PUBLIC, anon, authenticated;` then `GRANT SELECT TO authenticated` and read-only rights to `service_role`, which writes only through the two functions. RLS on, one SELECT policy: site admin, the show's secretary, or the show's club admin (the predicate `show_payouts_select` uses). No INSERT/UPDATE/DELETE grant or policy. The RPCs are `REVOKE ALL ... FROM PUBLIC, anon` and `GRANT EXECUTE ... TO authenticated`.

**Writer: `record_club_settled_refund(p_entry_id, p_amount, p_paid_on, p_method, p_reference, p_note, p_client_refund_id)`**, SECURITY DEFINER, `search_path = ''`:

1. Same `client_refund_id` already recorded for this entry: return that row (retry). For another entry: refuse.
2. Lock the entry row `FOR UPDATE`.
3. Authorize as the caller: `is_show_secretary(show)`, `is_club_admin(club)` for a show with a club, or `is_site_admin()`, the same three `stripe-refund-entry` uses.
4. The entry was paid by card: `payment_method = 'online'` and a `stripe_payment_intent_id`.
5. The show's payout is `completed`. Absent, `pending`, `processing` and `failed` are refused (`payout_not_completed`).
6. No refund made outside the app on the entry's checkout (see below): `refunded_outside_app`, or `card_refund_unreconciled` when an app refund never reached its entry.
7. Cap: `p_amount <= (entry_fee - coalesce(discount_amount, 0)) - coalesce(refund_amount, 0) - club_refunded_amount`. Stripe refunds from either path (`stripe-refund-entry` or `stamp_show_refund_entries`) are already in `refund_amount`. Over the cap: `amount_exceeds_balance`.
8. Insert the row, then update `club_refunded_amount`.

**Reverser: `reverse_club_settled_refund(p_refund_id, p_note, p_client_refund_id)`**: same retry, lock, authorization and payout steps; the original must be a payment (not a reversal) and not already reversed. Inserts the negative row and lowers the cached total. A reversal restores the available balance.

**Telling refunds apart.** Every Stripe refund lands in `stripe_order_refunds`, and the app marks its own:

| Refund                                                                  | `kind`       | `club_funded`         |
| ----------------------------------------------------------------------- | ------------ | --------------------- |
| Approved queued refund (`stripe-approve-refund`)                        | `make_whole` |                       |
| One entry or a whole show (`stripe-refund-entry`, `stripe-refund-show`) | `post_hoc`   | true (since MYK9-997) |
| Made outside the app, in the Stripe dashboard                           | `post_hoc`   | false                 |

A succeeded row of the last kind on the entry's payment refuses the record for every entry on that checkout. Failed and canceled refunds returned no money and are ignored. What it cannot see: a dashboard refund made after the club's record, or one whose webhook has not arrived yet.

Error codes are stable strings in `RAISE EXCEPTION ... USING ERRCODE = 'P0001'` with the code as the message, mapped to secretary language in the form.

### Counting

The **platform payout** is a historical fact and never moves: `payoutLedger.ts`, `stripe_orders`, `stripe_order_refunds` and the payout transfer are untouched. What changes is what the **club retained**.

- **Financial Report:** money is printed per entry form from `financial_report_forms`, which gains `club_refunded_cents` per form. "Refunded by the club" is its own figure in the form's footer, the summary and the method breakdown, shown only when there is one; Net is collected less refunded less refunded by the club. A dog's status reads "Paid · Refunded by the club $10.00", on paper and in the CSV.
- **Support's person summary** uses the same per-form arithmetic, and counts a club refund in what the person was refunded.
- **Entry list:** a "Refunded by the club $X" badge on the entry. The entry stays paid by card and never reads "Refunded" (the card word).
- **Close-out:** a "Refunded by the club: $X" line, outside the cash-box reconciliation and beside, not inside, the Stripe refund figure.
- **Club payments card:** `club_show_payout_figures` gains `club_refunded_cents`, shown after Paid. Collected, Refunded, owed and Paid do not move.
- **Views:** `view_authenticated_entry_results` (masked by `can_view_admin`, like `refund_amount`) and its `_replication` wrapper append `club_refunded_amount`, so the bulk sync carries it. The migration ships in the same PR as the readers: the deploy workflow refuses a commit whose migrations are not applied, so the app never asks for a column that is not there.
- **Refund to decide:** `club_refunded_amount > 0` resolves the removal's decision. A full reversal sets it back to 0 and the decision reopens on its own.

**Refusal wording.** With the club form in the same dialog, `payout_already_sent` no longer dead-ends; the message becomes the club form's first line.

## Alternatives weighed

- **Free-text note on the entry.** Feeds no report; fails the criterion that the books count it.
- **Reuse the desk refund (`show_payments`).** It reconciles the cash box; a club check would make the box look short.
- **Reuse `refund_amount`.** Rejected above.
- **Ledger only, no cached column.** Every reader would need a second online read, including the offline-first refund-to-decide count. The cached column is written only beside its ledger row, so they cannot drift.
- **Do nothing.** Was the launch fallback; the owner chose to build.

## Not included

- Recording a club refund for the whole show at once (the refund-all path). Per entry only.
- The exhibitor's My Entries view of a club refund.
- Changing the payout, the card refund columns or the clawback runbook.

## Testing

- **Behavioral SQL** (`supabase/tests/`): only the show's secretary, its club admin or a site admin may record; a non-card entry, and absent, pending, processing and failed payouts are refused; the cap counts a prior partial Stripe refund ($40 entry, $15 Stripe refund, $25 club max), earlier club rows, and a reversal restoring the balance; a second reversal of the same row is refused; the retry key writes once; a direct UPDATE of `club_refunded_amount` by an authenticated user is refused; a refund made outside the app refuses the whole checkout whether it is below, equal to or above the stamped total, and failed, canceled, make-whole and stamped app refunds do not; recording on one entry leaves its sibling in the same checkout untouched; `refund_amount` and `show_payouts` are unchanged after a write. ACL: `pg_class.relacl` shows anon with nothing and authenticated with SELECT only (no TRUNCATE).
- **Unit:** the form footer, summary and method breakdown ($40 collected, $10 club refund: net $30, collected and refunded unchanged); refund-to-decide resolves at > 0 and reopens at 0.
- **Component:** the dialog shows the club form only when the payout is `completed`; it states no card refund is issued; the cap and the remaining balance; reversal confirm; offline disables Save; the entry badge.
- Related tests, shuffled; grants verified on the applied database after `db push`.
