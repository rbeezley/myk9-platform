/**
 * The payout a reminder link names (MYK9-3745). The ledger is the only source of
 * cards and is read again on every visit. A payout that read does not list is
 * read on its own, to say why. No card is ever hidden on account of a link.
 */
import { useMemo } from 'react';
import type { LedgerRow } from '@/features/payments/payoutLedger';
import { payoutsInApprovalQueue } from '@/features/payments/payoutApproval';
import {
  payoutNotWaitingReason,
  type ReminderPayouts,
} from '@/features/admin-system-health/payoutReminder';
import { useReminderPayoutStatuses } from '@/features/admin-system-health/useReminderPayouts';

interface LinkedLedger {
  rows: LedgerRow[] | undefined;
  isLoading: boolean;
  isError: boolean;
  fetchStatus?: string;
  /** False while the rows are only what an earlier visit cached. */
  isFetchedAfterMount?: boolean;
}

export interface LinkedPayout {
  /** The card to mark. */
  shownId: string | null;
  checking: boolean;
  /** A link with no marked card, to be explained. */
  noteId: string | null;
  payouts: ReminderPayouts;
  /** Why the noted payout needs nothing more; null while it does or may. */
  finishedReason: string | null;
  retryStatus: () => void;
}

/** A held or approved payout stays listed, so missing from the list answers nothing. */
function finishedReasonOf(payouts: ReminderPayouts, payoutId: string): string | null {
  if (!payouts) return null;
  const status = payouts.statuses.get(payoutId);
  return status === 'held' || status === 'approved' ? null : payoutNotWaitingReason(status);
}

export function useLinkedPayout(linkedId: string | null, ledger: LinkedLedger): LinkedPayout {
  const { rows, isLoading, isError, fetchStatus, isFetchedAfterMount } = ledger;
  const read = !isLoading && (isFetchedAfterMount !== false || isError || fetchStatus === 'paused');
  const listed =
    read && !isError && payoutsInApprovalQueue(rows ?? []).some(r => r.payout.id === linkedId);
  const unlistedId = linkedId && read && !listed ? linkedId : null;

  const ids = useMemo(() => (unlistedId ? [unlistedId] : []), [unlistedId]);
  const status = useReminderPayoutStatuses(ids, { thisVisitOnly: true });

  return {
    shownId: listed ? linkedId : null,
    checking: linkedId !== null && (!read || status.isLoading),
    noteId: listed ? null : linkedId,
    payouts: status.payouts,
    finishedReason: unlistedId ? finishedReasonOf(status.payouts, unlistedId) : null,
    retryStatus: status.retry,
  };
}
