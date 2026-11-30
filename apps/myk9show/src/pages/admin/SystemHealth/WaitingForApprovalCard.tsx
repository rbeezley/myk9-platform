/**
 * System health's pointer to the "Waiting for you" block on /admin/payouts
 * (MYK9-2538). The refund section moved there; this card keeps the count, from
 * the same refund-queue query (same key, no second fetch), as a link to it.
 *
 * INTENT: rendered in the board's loading, error and loaded states, for the
 * reason the refund section was: a failed health read must never hide money.
 * An unread queue says it could not be checked, never "0 waiting".
 *
 * It counts refunds only: payouts were never on this page, and counting them
 * would mean a lifetime ledger scan here. The block lists both.
 */
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useOnlineStatus } from '@/lib/networkUtils';
import { useRefundRequests } from '@/features/admin-system-health/useRefundRequests';
import { refundQueueState } from '@/features/admin-system-health/refundRequestNames';
import { WAITING_FOR_YOU_HREF } from '@/features/admin-system-health/waitingForYouLink';
import { BoardCard, Eyebrow } from './HealthBoardPrimitives';

/**
 * Counts every OPEN refund request: pending, failed, and approved but not yet
 * confirmed by Stripe. Not split by state, because an approval left open by an
 * ambiguous Stripe answer may not exist at Stripe and needs Check status; the
 * block says per row what each one needs (Codex review on #4625).
 */
function countLine(state: ReturnType<typeof refundQueueState>): string {
  if (state.kind === 'loading') return 'Checking open refund requests';
  if (state.kind === 'offline') return 'Can\u2019t check refunds while offline';
  if (state.kind === 'error') return 'Couldn\u2019t check open refund requests';
  const n = state.requests.length;
  const line = `${n} open refund ${n === 1 ? 'request' : 'requests'}`;
  return state.stale ? `${line} at the last check` : line;
}

export function WaitingForApprovalCard() {
  const state = refundQueueState(useRefundRequests(), useOnlineStatus());
  return (
    <BoardCard>
      <Eyebrow>Waiting for you</Eyebrow>
      <Link
        to={WAITING_FOR_YOU_HREF}
        className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline underline-offset-4"
      >
        {countLine(state)}
        <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
      </Link>
    </BoardCard>
  );
}
