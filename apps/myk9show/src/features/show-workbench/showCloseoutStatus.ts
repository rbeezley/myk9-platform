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
  hasEntries: boolean;
  incidents: IncidentState;
}

// Roll both closeout halves into one header chip: amber whenever something is
// unresolved (paid pulls / refund review on the reconciliation side, reportable
// incidents, or an incident load failure we can't confirm past), stone when both
// halves are clean. Pure so the chip wording is unit-tested without a DOM.
export function summarizeCloseoutStatus(input: CloseoutStatusInput): CloseoutStatus {
  const segments: string[] = [];
  if (input.reconNeedsReview) {
    segments.push(
      `${describeEntryRemovals(input.removals) || '0 removed'} · ${input.refundReviewCount} review`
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
  if (input.incidents.state === 'ready' && input.incidents.reportableCount > 0) {
    segments.push(`${input.incidents.reportableCount} reportable`);
  }
  if (segments.length > 0) {
    return { label: segments.join(' · '), color: 'amber' };
  }
  if (input.incidents.state === 'error') {
    return { label: 'Check incidents', color: 'amber' };
  }
  if (input.incidents.state === 'loading') {
    return { label: 'Checking incidents', color: 'stone' };
  }
  if (!input.hasEntries) {
    return { label: 'Nothing to reconcile', color: 'stone' };
  }
  return { label: 'Ready to close', color: 'stone' };
}
