/**
 * The payout a reminder link names (MYK9-3745). One rule: it is presented only
 * from data read after the link arrived. The ledger is reread first; only then
 * is it either the listed card or a payout read on its own and explained.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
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
  onRetry: () => unknown;
}

export interface LinkedPayout {
  /** The card to mark: listed in a ledger reread since the link arrived. */
  shownId: string | null;
  /** The reread or the payout's own read has not answered yet. */
  checking: boolean;
  /** A link whose payout is not listed, or could not be checked. */
  noteId: string | null;
  payouts: ReminderPayouts;
  /** Why the noted payout needs nothing more; null while it does or may. */
  finishedReason: string | null;
}

/** A held or approved payout stays listed, so missing from the list answers nothing. */
function finishedReasonOf(payouts: ReminderPayouts, payoutId: string): string | null {
  if (!payouts) return null;
  const status = payouts.statuses.get(payoutId);
  return status === 'held' || status === 'approved' ? null : payoutNotWaitingReason(status);
}

export function useLinkedPayout(linkedId: string | null, ledger: LinkedLedger): LinkedPayout {
  const { rows, isLoading, isError, fetchStatus, onRetry } = ledger;
  const offline = fetchStatus === 'paused';

  const [rereadId, setRereadId] = useState<string | null>(null);
  const startedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!linkedId || isLoading || offline || startedFor.current === linkedId) return;
    startedFor.current = linkedId;
    // A failed reread settles too; the ledger's own error state says so.
    void Promise.resolve(onRetry()).finally(() => setRereadId(linkedId));
  }, [linkedId, isLoading, offline, onRetry]);

  const settled = linkedId !== null && (offline || isError || rereadId === linkedId);
  const listed =
    settled &&
    !isError &&
    payoutsInApprovalQueue(rows ?? []).some(row => row.payout.id === linkedId);
  const noteId = settled && !listed ? linkedId : null;

  const ids = useMemo(() => (noteId ? [noteId] : []), [noteId]);
  const read = useReminderPayoutStatuses(ids);

  return {
    shownId: listed ? linkedId : null,
    checking: linkedId !== null && (!settled || (noteId !== null && read.isLoading)),
    noteId,
    payouts: read.payouts,
    finishedReason: noteId ? finishedReasonOf(read.payouts, noteId) : null,
  };
}
