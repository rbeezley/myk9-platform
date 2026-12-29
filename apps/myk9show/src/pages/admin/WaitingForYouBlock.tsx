/**
 * "Waiting for you" (MYK9-2538): every refund and every payout waiting for the
 * site admin's approval, in one block at the top of /admin/payouts (owner
 * decision 2026-11-27, "On Payouts, at the top"). Dashboard and System health
 * link here with `#waiting-for-you`.
 *
 * INTENT: money waiting for a yes is never hidden by an unrelated failure, and
 * never declared absent without proof. The refund queue and the payout ledger
 * are separate reads: either one failing is said aloud in its own place while
 * the other still lists its rows, and "Nothing is waiting for your approval."
 * shows only when BOTH were read and both are empty.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, WifiOff } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { LedgerRow } from '@/features/payments/payoutLedger';
import { payoutsInApprovalQueue } from '@/features/payments/payoutApproval';
import { useOnlineStatus } from '@/lib/networkUtils';
import { useRefundRequests } from '@/features/admin-system-health/useRefundRequests';
import {
  refundQueueKnownEmpty,
  refundQueueState,
} from '@/features/admin-system-health/refundRequestNames';
import {
  WAITING_FOR_YOU_HREF,
  WAITING_FOR_YOU_ID,
} from '@/features/admin-system-health/waitingForYouLink';
import { PayoutApprovalSection } from './PayoutApprovalSection';
import { RefundRequestsSection } from './RefundRequestsSection';
import { LinkedPayoutNote } from './LinkedPayoutNote';
import {
  PAYOUT_PARAM,
  payoutNotWaitingReason,
  type ReminderPayouts,
} from '@/features/admin-system-health/payoutReminder';
import { useReminderPayoutStatuses } from '@/features/admin-system-health/useReminderPayouts';

export { WAITING_FOR_YOU_HREF, WAITING_FOR_YOU_ID };
export const NOTHING_WAITING = 'Nothing is waiting for your approval.';

export interface WaitingLedgerState {
  /** Undefined until the ledger is read; a paused or failed first read stays undefined. */
  rows: LedgerRow[] | undefined;
  isLoading: boolean;
  isError: boolean;
  /** 'paused': a refetch that could not run (offline); cached rows are a last check, not now. */
  fetchStatus?: string;
  onRetry: () => void;
}

function PayoutPart({
  ledger,
  linkedPayoutId,
}: {
  ledger: WaitingLedgerState;
  linkedPayoutId: string | null;
}) {
  if (ledger.isLoading) {
    return (
      <div role="status" aria-label="Loading payouts waiting for approval">
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  // A failed refetch keeps the last rows beside isError; the queue is evidence
  // for an approval, so a failed read shows the failure, not the cached rows.
  if (ledger.isError || !ledger.rows) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
        <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
        <span className="min-w-0">
          Couldn&rsquo;t read the payouts waiting for approval. Payouts may be waiting.
        </span>
        <Button className="min-h-11" onClick={ledger.onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  if (ledger.fetchStatus === 'paused') {
    // Offline over a cached ledger: the rows are a last check, not now. Say so,
    // and never let an empty cached queue read as "nothing is waiting".
    const waiting = payoutsInApprovalQueue(ledger.rows).length > 0;
    return (
      <div className="space-y-3">
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          {waiting
            ? 'Offline. Showing the payouts from the last check; they may be out of date.'
            : 'Offline. No payout was waiting at the last check; that may be out of date.'}
        </p>
        {waiting && <PayoutApprovalSection rows={ledger.rows} linkedPayoutId={linkedPayoutId} />}
      </div>
    );
  }
  return <PayoutApprovalSection rows={ledger.rows} linkedPayoutId={linkedPayoutId} />;
}

/**
 * Why a payout that is not listed needs nothing more; null while it does or may.
 * A held or approved payout stays listed, so missing from the list answers nothing.
 */
function finishedReasonOf(payouts: ReminderPayouts, payoutId: string): string | null {
  if (!payouts) return null;
  const status = payouts.statuses.get(payoutId);
  return status === 'held' || status === 'approved' ? null : payoutNotWaitingReason(status);
}

export function WaitingForYouBlock({ ledger }: { ledger: WaitingLedgerState }) {
  const refundQuery = useRefundRequests();
  // Connectivity, not only fetchStatus: a finished read stays idle after the
  // connection drops, until the next fetch is tried (Codex review on #4625).
  const online = useOnlineStatus();
  const ledgerView = online ? ledger : { ...ledger, fetchStatus: 'paused' };
  const ref = useRef<HTMLElement>(null);
  const { hash } = useLocation();
  const [searchParams] = useSearchParams();
  const linkedPayoutId = searchParams.get(PAYOUT_PARAM);
  const queue = payoutsInApprovalQueue(ledger.rows ?? []);
  // The list renders the ledger's queue unless the read is loading or failed.
  const linkedShown =
    linkedPayoutId !== null &&
    !ledger.isLoading &&
    !ledger.isError &&
    queue.some(row => row.payout.id === linkedPayoutId);

  // A linked payout the list does not show is read on its own.
  const unlistedId = linkedShown || ledger.isLoading ? null : linkedPayoutId;
  const unlistedIds = useMemo(() => (unlistedId ? [unlistedId] : []), [unlistedId]);
  const unlisted = useReminderPayoutStatuses(unlistedIds);
  const finishedReason = unlistedId ? finishedReasonOf(unlisted.payouts, unlistedId) : null;

  // The list can be minutes old: when the payout still needs a decision, reread it once.
  const rereadFor = useRef<string | null>(null);
  const listIsBehind = unlistedId !== null && unlisted.payouts !== null && !finishedReason;
  const { onRetry } = ledger;
  useEffect(() => {
    if (!listIsBehind || rereadFor.current === unlistedId) return;
    rereadFor.current = unlistedId;
    onRetry();
  }, [listIsBehind, unlistedId, onRetry]);

  // A link from System health or the dashboard lands on the block, not the page
  // top. A linked payout that is listed scrolls to its own card instead.
  useEffect(() => {
    if (hash === `#${WAITING_FOR_YOU_ID}` && !linkedShown) {
      ref.current?.scrollIntoView({ block: 'start' });
    }
  }, [hash, linkedShown]);

  const payoutsKnownEmpty =
    !ledger.isLoading &&
    !ledger.isError &&
    ledgerView.fetchStatus !== 'paused' &&
    ledger.rows !== undefined &&
    queue.length === 0;
  // Never all clear beside a linked payout not yet known to be finished.
  const allClear =
    payoutsKnownEmpty &&
    refundQueueKnownEmpty(refundQueueState(refundQuery, online)) &&
    (unlistedId === null || finishedReason !== null);

  return (
    <section
      id={WAITING_FOR_YOU_ID}
      ref={ref}
      aria-labelledby="waiting-for-you-heading"
      className="scroll-mt-20 space-y-4"
    >
      <h2 id="waiting-for-you-heading" className="text-xl font-semibold">
        Waiting for you
      </h2>
      {unlistedId && !unlisted.isLoading && (
        <LinkedPayoutNote
          payoutId={unlistedId}
          payouts={unlisted.payouts}
          finishedReason={finishedReason}
        />
      )}
      <Card>
        <CardContent className="space-y-3 pt-6">
          {allClear ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
              {NOTHING_WAITING}
            </p>
          ) : (
            <>
              <RefundRequestsSection />
              <PayoutPart ledger={ledgerView} linkedPayoutId={linkedPayoutId} />
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
