import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getResultsStepHref } from '@/features/results-tab/resultsTabRoutes';
import { useShowDeskPaymentTally } from './useShowDeskPaymentTally';

/**
 * MYK9-2480: Show Desk says when cash or check payments for this show are saved on this device and
 * not confirmed, and links to the close-out list that shows each one with what to do. Like the
 * incident line beside it (MYK9-3285), it stays here because it is about this device and cannot
 * wait for a tab visit.
 */
export function ShowDeskUnsentPaymentsLine({ showId }: { showId: string }) {
  const tally = useShowDeskPaymentTally(showId);
  if (tally.status === 'loading') return null;
  let text: string;
  if (tally.status === 'unknown') {
    text = 'Payments saved on this device could not be read.';
  } else {
    const count = tally.waiting + tally.needsAction + tally.others;
    if (count === 0) return null;
    text =
      count === 1
        ? '1 payment saved on this device is not confirmed.'
        : `${count} payments saved on this device are not confirmed.`;
  }
  const needsAction = tally.status === 'ready' && tally.needsAction > 0;
  return (
    <p
      className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 text-sm"
      role="status"
      data-testid="show-desk-unsent-payments"
    >
      <AlertTriangle
        className={`h-4 w-4 shrink-0 ${needsAction ? 'text-destructive' : 'text-warning'}`}
        aria-hidden="true"
      />
      <span className="font-semibold">{text}</span>
      <Link
        to={getResultsStepHref(showId, 'close')}
        className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
      >
        See payments
      </Link>
    </p>
  );
}
