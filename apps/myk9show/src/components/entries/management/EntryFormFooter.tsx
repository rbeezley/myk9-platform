import { cn } from '@/lib/utils';
import { formatFeeDollars } from '@/features/_shared/juniorFeeLimit';
import { AMOUNT_NOT_AVAILABLE } from './enrollmentPayment';

interface EntryFormFooterProps {
  totalDollars: number;
  paidDollars: number;
  remainingDollars: number;
  /**
   * MYK9-1968: the form's payment record is not loaded (offline, or the read failed), so the
   * figures are not the form's. Say so rather than quote a total built from entry fees.
   */
  amountUnknown?: boolean | undefined;
}

/** The form's money total. Display only: the figures come from the payment controls. */
export function EntryFormFooter({
  totalDollars,
  paidDollars,
  remainingDollars,
  amountUnknown = false,
}: EntryFormFooterProps) {
  if (amountUnknown) {
    return (
      <footer className="flex flex-wrap justify-between gap-2 border-t px-5 py-3.5 text-sm text-muted-foreground">
        <span>Payment record not loaded</span>
        <span className="font-semibold text-warning">{AMOUNT_NOT_AVAILABLE}</span>
      </footer>
    );
  }
  const due = remainingDollars > 0;
  // MYK9-3905: a form that owes nothing and was paid nothing (a run-out wait-list offer, a Free
  // entry) was never "Paid in full"; the dashboard card says "nothing due" for it too.
  return (
    <footer className="flex flex-wrap justify-between gap-2 border-t px-5 py-3.5 text-sm text-muted-foreground">
      <span>
        {/* MYK9-3189 (S1): the same figures and words as the checklist, list and dashboard. */}
        Total {formatFeeDollars(totalDollars)} · {formatFeeDollars(paidDollars)} paid
      </span>
      <span className={cn('font-semibold', due ? 'text-destructive' : 'text-success')}>
        {due
          ? `${formatFeeDollars(remainingDollars)} still due`
          : paidDollars > 0
            ? 'Paid in full'
            : 'Nothing due'}
      </span>
    </footer>
  );
}
