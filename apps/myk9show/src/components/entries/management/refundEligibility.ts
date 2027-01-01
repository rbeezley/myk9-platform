import type { EntryManagementEntry } from '@/types/entry-management-types';
import { dollarsToCents } from '@/features/financial/entryAccounting';
import { remainingBalanceCents } from './clubSettledRefundMoney';
import { PaymentStatus } from '@/types/show-registration-types';

/**
 * Minimal shape required by RefundEntryDialog — a subset of EntryManagementEntry.
 *
 * `moneyRootEntryId` is what the refund is ISSUED against (MYK9-639). On a
 * moved-up dog the run and the money are different rows: the destination is
 * created money-neutral and the Stripe intent stays on the source, so posting
 * `id` here would send `stripe-refund-entry` a row with no intent and earn a
 * 422 — while this dialog, reading the ROOTED figures off the same row, showed a
 * plausible full-refund amount. The mapper stamps it on every row; equal to
 * `id` for everything that was never moved.
 */
export type RefundableEntry = Pick<
  EntryManagementEntry,
  | 'id'
  | 'totalFee'
  | 'dogName'
  | 'moneyRootEntryId'
  | 'paymentMethod'
  | 'paymentStatus'
  | 'refundedAt'
> &
  // MYK9-1976: the show, so the dialog can print the club's policy text beside the amount.
  Partial<
    Pick<EntryManagementEntry, 'showId' | 'refundAmount' | 'clubRefundedAmount' | 'discountAmount'>
  >;

/** An entry qualifies for the Stripe refund flow exactly when it was paid
 * online and hasn't been refunded yet. Server-side validation remains
 * authoritative; this only decides whether to offer the dialog.
 *
 * Lives in its own module (not RefundEntryDialog.tsx) so the component file
 * exports only components — satisfies react-refresh/only-export-components. */
export function isStripeRefundable(
  entry: Pick<EntryManagementEntry, 'paymentMethod' | 'refundedAt' | 'paymentStatus'>
): boolean {
  return (
    entry.paymentMethod === 'online' &&
    entry.paymentStatus === PaymentStatus.PAID_ONLINE &&
    !entry.refundedAt
  );
}

/** MYK9-2303: whether the entry menu offers the refund dialog. A card-paid entry stays
 * reachable after a card refund stamped it while the club still owes a balance (so its first
 * club payment can be recorded) or has a record to reverse. A fully refunded entry with no
 * club record is not offered. Deliberately NOT folded into `isStripeRefundable`, which the
 * withdraw outcome, bulk menu and pull reconciliation read as "a card refund is owed". */
export function offersRefundDialog(
  entry: Pick<EntryManagementEntry, 'paymentMethod' | 'refundedAt' | 'paymentStatus' | 'totalFee'> &
    Partial<
      Pick<
        EntryManagementEntry,
        'clubRefundedAmount' | 'refundAmount' | 'discountAmount' | 'stripePaymentIntentId'
      >
    >
): boolean {
  if (isStripeRefundable(entry)) return true;
  if (entry.paymentMethod !== 'online') return false;
  if ((entry.clubRefundedAmount ?? 0) > 0) return true;
  // Any card refund, partial ones included, stamps the entry `refunded`. So does a desk refund of
  // an online signup settled by check, which has no Stripe payment and nothing to record here.
  return (
    entry.paymentStatus === PaymentStatus.REFUNDED &&
    Boolean(entry.stripePaymentIntentId) &&
    remainingBalanceCents(
      entry.totalFee,
      entry.discountAmount,
      entry.refundAmount,
      dollarsToCents(entry.clubRefundedAmount ?? 0)
    ) > 0
  );
}
