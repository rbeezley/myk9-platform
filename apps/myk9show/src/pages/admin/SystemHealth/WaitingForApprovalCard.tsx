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
import { useRefundRequests } from '@/features/admin-system-health/useRefundRequests';
import { refundQueueState } from '@/features/admin-system-health/refundRequestNames';
import { WAITING_FOR_YOU_HREF } from '../WaitingForYouBlock';
import { BoardCard, Eyebrow } from './HealthBoardPrimitives';

/**
 * Splits what needs the admin (pending, or failed: approve again or resolve)
 * from what is already approved and with Stripe (awaiting_stripe, whose only
 * action is Check status), so an approval in flight never reads as another
 * approval owed (Codex review on #4625).
 */
function countLine(state: ReturnType<typeof refundQueueState>): string {
  if (state.kind === 'loading') return 'Checking refunds waiting for you';
  if (state.kind === 'offline') return 'Can\u2019t check refunds while offline';
  if (state.kind === 'error') return 'Couldn\u2019t check refunds waiting for you';
  const withStripe = state.requests.filter(r => r.status === 'awaiting_stripe').length;
  const needYou = state.requests.length - withStripe;
  let line = `${needYou} ${needYou === 1 ? 'refund' : 'refunds'} waiting for you`;
  if (withStripe > 0) line += `, ${withStripe} approved and with Stripe`;
  return state.stale ? `${line}, at the last check` : line;
}

export function WaitingForApprovalCard() {
  const state = refundQueueState(useRefundRequests());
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
