import { useMemo } from 'react';
import { formatPaymentCents, type PaymentDisplayRow } from '@/features/payments/moneyPresentation';
import { summarizePaymentLedgerTotals } from '@/features/payments/paymentsSummary';

/**
 * At-a-glance net total from the same visible rows in the history, so refunds
 * cannot disappear from the header math.
 *
 * Deliberately quiet (MYK9-2992). This used to be a bordered card of three
 * large figures, the net one in the brand accent, and on a phone it stacked
 * into three big rows that read like a second "Amount due" and pushed the first
 * receipt off the screen. Settled history is reference material, so the totals
 * are now two short lines of body text: the net figure first, then the paid and
 * refunded figures behind it. Every figure the card showed is still here.
 */
export function PaymentsSummary({
  rows,
  yearLabel,
}: {
  rows: PaymentDisplayRow[];
  /** Selected calendar year, or null for all time. Scopes the count sentence. */
  yearLabel: string | null;
}) {
  const totals = useMemo(() => summarizePaymentLedgerTotals(rows), [rows]);
  if (totals.length === 0) return null;

  return (
    <div className="space-y-2">
      {totals.map(t => {
        // The scope rides on the count sentence: an unlabelled total under a
        // year filter is a money claim about a period the exhibitor never named.
        const counts = `${t.paymentCount} ${t.paymentCount === 1 ? 'payment' : 'payments'}${
          t.refundCount > 0
            ? `, ${t.refundCount} ${t.refundCount === 1 ? 'refund' : 'refunds'}`
            : ''
        }${yearLabel ? ` in ${yearLabel}` : ''}`;
        return (
          <div key={t.currency} className="text-sm leading-6 text-muted-foreground tabular-nums">
            <dl className="flex gap-1">
              <dt>Net paid</dt>
              <dd className="font-semibold text-foreground">
                {formatPaymentCents(t.netPaidCents, t.currency)}
              </dd>
            </dl>
            {/* Paid and refunded figures appear only when a refund makes them
                differ from the net. With no refunds, gross equals net, and a
                "-$0.00 refunded" line (Intl formats -0 that way) would be noise
                on a money surface. */}
            <p>
              {t.refundCents > 0 ? (
                <>
                  {formatPaymentCents(t.grossPaidCents, t.currency)} paid,{' '}
                  {formatPaymentCents(t.refundCents, t.currency)} refunded{' · '}
                </>
              ) : null}
              {counts}
            </p>
          </div>
        );
      })}
    </div>
  );
}
