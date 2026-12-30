/**
 * The payout a reminder link names (MYK9-3745). One rule: its own status, read
 * fresh for this visit, decides what is shown. The ledger only supplies the card.
 * Until that read answers the card is withheld, and it stays withheld when the
 * payout needs nothing more, so no approval is offered from older data. A read
 * that fails withholds nothing: a waiting approval is never hidden.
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
  /** The card to mark: listed, and confirmed as still needing the admin. */
  shownId: string | null;
  /** A card to leave out: not yet checked, or finished. */
  withheldId: string | null;
  checking: boolean;
  /** A link with no marked card, to be explained. */
  noteId: string | null;
  payouts: ReminderPayouts;
  /** Why the noted payout needs nothing more; null while it does or may. */
  finishedReason: string | null;
  retry: () => void;
}

/** A held or approved payout stays listed and still belongs to the admin. */
function finishedReasonOf(payouts: ReminderPayouts, payoutId: string): string | null {
  if (!payouts) return null;
  const status = payouts.statuses.get(payoutId);
  return status === 'held' || status === 'approved' ? null : payoutNotWaitingReason(status);
}

export function useLinkedPayout(linkedId: string | null, ledger: LinkedLedger): LinkedPayout {
  const { rows, isLoading, isError, fetchStatus, onRetry } = ledger;
  const ids = useMemo(() => (linkedId ? [linkedId] : []), [linkedId]);
  const read = useReminderPayoutStatuses(ids, { thisVisitOnly: true });
  const finishedReason = linkedId ? finishedReasonOf(read.payouts, linkedId) : null;

  const listed =
    !isLoading &&
    !isError &&
    payoutsInApprovalQueue(rows ?? []).some(r => r.payout.id === linkedId);
  const stillWaiting = read.payouts !== null && finishedReason === null;

  // The ledger is reread only when it lacks a payout that still needs the admin.
  const behind = stillWaiting && !listed && !isLoading && !isError && fetchStatus !== 'paused';
  const [rereadId, setRereadId] = useState<string | null>(null);
  const startedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!linkedId || !behind || startedFor.current === linkedId) return;
    startedFor.current = linkedId;
    // A failed reread settles too; the ledger's own error state says so.
    void Promise.resolve(onRetry()).finally(() => setRereadId(linkedId));
  }, [linkedId, behind, onRetry]);

  const checking =
    linkedId !== null && (read.isLoading || isLoading || (behind && rereadId !== linkedId));
  const shownId = !checking && listed && stillWaiting ? linkedId : null;

  return {
    shownId,
    withheldId: read.isLoading || finishedReason !== null ? linkedId : null,
    checking,
    noteId: shownId ? null : linkedId,
    payouts: read.payouts,
    finishedReason,
    retry: read.retry,
  };
}
