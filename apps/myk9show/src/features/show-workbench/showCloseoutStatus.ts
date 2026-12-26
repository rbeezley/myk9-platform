import type { ChipColor } from '@/components/base/Chip';
import {
  describeEntryRemovals,
  type EntryRemovalCounts,
} from '@/features/payments/pullReconciliation';

export interface CloseoutStatus {
  label: string;
  color: ChipColor;
}

export type IncidentState =
  { state: 'loading' } | { state: 'error' } | { state: 'ready'; reportableCount: number };

export interface CloseoutStatusInput {
  reconNeedsReview: boolean;
  removals: EntryRemovalCounts;
  refundReviewCount: number;
  /** Entries waiting for the secretary's review (`entry_status` pending or paid, MYK9-2752). */
  waitingReviewCount?: number | undefined;
  /**
   * Dogs flagged pulled at the show, not confirmed at the Check-in desk (MYK9-2145). `null` = the
   * flags could not be checked (MYK9-2180); `undefined` = not read yet.
   */
  flaggedPullDogCount?: number | null | undefined;
  /**
   * Entry forms that still owe money (MYK9-2552). `null` = payments could not be checked;
   * `undefined` = not read yet, or the caller does not look.
   */
  paymentDueFormCount?: number | null | undefined;
  /**
   * Lines the close card below lists as still open (`buildCloseoutReadiness().concerns`). The chip
   * never says "Ready to close" over them (MYK9-1945).
   */
  openLineCount?: number | undefined;
  /**
   * Cash and check payments saved on this device and not confirmed by the server (MYK9-2480).
   * `null` = the device could not be read; `undefined` = not read yet.
   */
  deskPaymentsOnDevice?: number | null | undefined;
  hasEntries: boolean;
  incidents: IncidentState;
}

// Roll both closeout halves into one header chip: amber whenever something is
// unresolved (paid pulls / refund review on the reconciliation side, reportable
// incidents, or an incident load failure we can't confirm past), stone when both
// halves are clean. Pure so the chip wording is unit-tested without a DOM.
export function summarizeCloseoutStatus(input: CloseoutStatusInput): CloseoutStatus {
  const segments: string[] = [];
  // MYK9-2752: entries awaiting the secretary's review, the number Show Desk and the Finish list say.
  if ((input.waitingReviewCount ?? 0) > 0) {
    segments.push(`${input.waitingReviewCount} waiting for review`);
  }
  if (input.reconNeedsReview) {
    // "refund review" so it is never read as the entry review above.
    segments.push(
      `${describeEntryRemovals(input.removals) || '0 removed'} · ${input.refundReviewCount} refund review`
    );
  }
  if (input.flaggedPullDogCount === null) {
    segments.push('pull flags not checked');
  } else if ((input.flaggedPullDogCount ?? 0) > 0) {
    segments.push(`${input.flaggedPullDogCount} flagged pulled`);
  }
  if (input.paymentDueFormCount === null) {
    segments.push('payments not checked');
  } else if ((input.paymentDueFormCount ?? 0) > 0) {
    segments.push(
      `${input.paymentDueFormCount} ${input.paymentDueFormCount === 1 ? 'form owes' : 'forms owe'} money`
    );
  }
  if (input.deskPaymentsOnDevice === null) {
    segments.push('saved payments not checked');
  } else if ((input.deskPaymentsOnDevice ?? 0) > 0) {
    segments.push(
      `${input.deskPaymentsOnDevice} ${input.deskPaymentsOnDevice === 1 ? 'payment' : 'payments'} not confirmed`
    );
  }
  if (input.incidents.state === 'ready' && input.incidents.reportableCount > 0) {
    segments.push(`${input.incidents.reportableCount} reportable`);
  }
  if (segments.length > 0) {
    return { label: segments.join(' · '), color: 'amber' };
  }
  if (input.incidents.state === 'error') {
    return { label: 'Check incidents', color: 'amber' };
  }
  const openLines = input.openLineCount ?? 0;
  if (openLines > 0) {
    return {
      label: `${openLines} ${openLines === 1 ? 'thing' : 'things'} to check below`,
      color: 'amber',
    };
  }
  if (input.incidents.state === 'loading') {
    return { label: 'Checking incidents', color: 'stone' };
  }
  if (!input.hasEntries) {
    return { label: 'Nothing to reconcile', color: 'stone' };
  }
  return { label: 'Ready to close', color: 'stone' };
}
