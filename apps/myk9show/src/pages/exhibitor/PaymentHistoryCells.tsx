/**
 * Per-row status and action cells for My Payments' history, shared by the
 * desktop table row and the phone row so the two layouts never drift on how a
 * status looks or what a row can do. Split out of ExhibitorPaymentsPage to keep
 * that file under the project's 500-line limit.
 */

import { Link } from 'react-router-dom';
import { Receipt as ReceiptIcon, CreditCard, Check } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { buildFinishPaymentHref } from '@/features/payments/finishPaymentHref';
import { buildEntryReceiptHref } from '@/features/payments/entryReceiptHref';
import {
  isRefundedPaymentStatus,
  isRetryablePaymentStatus,
  isSettlingPaymentStatus,
  paymentStatusLabel,
  type PaymentDisplayRow,
} from '@/features/payments/moneyPresentation';

/**
 * Status chips drawn from the design system's chip pairs rather than the
 * generic Badge variants. `variant="secondary"` was invisible in dark mode:
 * `--secondary` and `--card` are both #1e1c19 and the variant sets
 * `border-transparent`, so the Refunded chip rendered as bare text on the
 * card and the status column lost its color vocabulary exactly where an
 * exhibitor needs to tell "money came back" from "money still moving".
 */
const REFUNDED_CHIP =
  'border-transparent bg-[color:var(--chip-stone-bg)] text-[color:var(--chip-stone-fg)] hover:bg-[color:var(--chip-stone-bg)]';
const SETTLING_CHIP =
  'border-transparent bg-[color:var(--chip-amber-bg)] text-[color:var(--chip-amber-fg)] hover:bg-[color:var(--chip-amber-bg)]';

export function PaymentStatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  // Settled money is the normal case, so it is the quiet one (MYK9-2992): a
  // small check and the word, no filled chip. A filled brand-color "Paid"
  // pill on every row competed with the one action on the page, Finish
  // payment. The states that need a look (refunded, processing, failed)
  // keep their colored chips.
  if (s === 'succeeded' || s === 'paid')
    return (
      <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
        {paymentStatusLabel(status)}
      </span>
    );
  if (isRefundedPaymentStatus(s))
    return <Badge className={REFUNDED_CHIP}>{paymentStatusLabel(status)}</Badge>;
  if (s === 'failed' || s === 'cancelled' || s === 'canceled')
    return <Badge variant="destructive">{paymentStatusLabel(status)}</Badge>;
  if (isSettlingPaymentStatus(s))
    return <Badge className={SETTLING_CHIP}>{paymentStatusLabel(status)}</Badge>;
  return <Badge variant="outline">{paymentStatusLabel(status)}</Badge>;
}

/**
 * The row's action affordance — retry link, receipt link, or a dash. Shared
 * between the desktop table cell and the mobile card summary so the two
 * layouts never drift on what a row can do.
 */
export function PaymentActionContent({ row }: { row: PaymentDisplayRow }) {
  if (isRetryablePaymentStatus(row.status) && row.showId && row.entryIds.length > 0) {
    // Failed/cancelled: deep-link straight to the cart-recovery flow,
    // scoped to this order's show + entries, so the exhibitor can retry the
    // exact payment rather than rebuilding it from scratch under My Shows.
    return (
      <Link
        to={buildFinishPaymentHref(row.showId, row.entryIds)}
        className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary underline underline-offset-4"
      >
        <CreditCard className="h-4 w-4 shrink-0" aria-hidden="true" />
        Finish payment
      </Link>
    );
  }

  // Checked before the receipt branch: an in-flight order usually DOES have
  // linked entries, so testing for entries first would offer a receipt for
  // money that has not settled and produced one yet.
  if (isSettlingPaymentStatus(row.status)) {
    // Money that has left the exhibitor's account but has not settled has no
    // receipt to show and nothing to retry — say what is happening rather
    // than falling through to "No receipt available", which reads as a dead
    // end on an order that is still moving.
    return (
      <span className="inline-flex min-h-11 items-center text-sm text-muted-foreground">
        Processing, check back shortly
      </span>
    );
  }

  if (row.entryIds.length > 0 && !isRefundedPaymentStatus(row.status)) {
    // Settled orders: My Shows receives the source order id plus its entry
    // rows, then fetches that order independently of this list's year bounds.
    // The label is a bare "Receipt" again because it is finally honest: the
    // link no longer dumps the exhibitor into every entry they have ever made
    // to hunt for the right one. The accessible name still names the show, so
    // the column's links stay distinguishable when tabbing through them.
    return (
      <Link
        to={buildEntryReceiptHref(row.showId, row.entryIds, row.orderId)}
        aria-label={`Receipt for ${row.showName ?? 'this payment'} in My Shows`}
        className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary underline underline-offset-4"
      >
        <ReceiptIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
        Receipt
      </Link>
    );
  }

  // No retry and no receipt (refunded, or an order with no linked entries) —
  // say so explicitly rather than a bare dash, which an assistive-tech user
  // hovering "Receipt: -" can't distinguish from a truncated reference
  // number. Match the link's min height so rows stay vertically even.
  return (
    <span className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground">
      {isRefundedPaymentStatus(row.status) ? (
        'No receipt (refunded)'
      ) : row.entryIds.length === 0 ? (
        <>
          <span>Historical receipt unavailable</span>
          <a
            href={`mailto:support@myk9show.com?subject=Payment%20receipt%20help%20(${encodeURIComponent(row.orderId)})`}
            className="text-primary underline underline-offset-4"
          >
            Contact support
          </a>
        </>
      ) : (
        'No receipt available'
      )}
    </span>
  );
}
