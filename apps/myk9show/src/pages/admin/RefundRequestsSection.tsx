// Refunds awaiting approval, in the "Waiting for you" block at the top of
// /admin/payouts (MYK9-2538, owner decision 2026-11-27: "On Payouts, at the
// top"). Moved from /admin/health, where it sat beside the alerts that announce
// it (MYK9-876); System health keeps a count that links here.
//
// INTENT: refunds are never automatic. A person reads what is owed and why,
// then makes one explicit, confirmed approval per refund; there is no bulk
// approve, because each row is a separate movement of the platform's money.
// A charge honored another way is retired with "Resolve without refund"
// (note required), never left pending for someone to approve later.

import { useState } from 'react';
import { AlertTriangle, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/common/SkeletonLoaders';
import { ResolveWithoutRefundButton } from './ResolveWithoutRefundButton';
import {
  useApproveRefundRequest,
  useRefundRequests,
} from '@/features/admin-system-health/useRefundRequests';
import { useOnlineStatus } from '@/lib/networkUtils';
import { useRefundRequestNames } from '@/features/admin-system-health/useRefundRequestNames';
import {
  approvalSuccessMessage,
  approveActionLabel,
  canResolveWithoutRefund,
  failedRowCopy,
  formatRefundAmount,
  type RefundRequest,
} from '@/features/admin-system-health/refundRequestsPresentation';
import {
  refundFollowUpText,
  refundQueueState,
  refundReasonText,
  resolveRefundRowNames,
  type RefundRowNames,
} from '@/features/admin-system-health/refundRequestNames';

function RefundRequestRow({ request, names }: { request: RefundRequest; names: RefundRowNames }) {
  const { mutateAsync, isPending } = useApproveRefundRequest(request.status);
  const [isOpen, setIsOpen] = useState(false);
  const amount = formatRefundAmount(request.amountCents);
  const failure = request.status === 'failed' ? failedRowCopy(request.lastFailure) : null;
  const followUp = refundFollowUpText(request);
  const resolveIsPrimary = failure?.primaryAction === 'resolve';

  async function approve() {
    try {
      const outcome = await mutateAsync(request.id);
      toast.success(approvalSuccessMessage(outcome, amount));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Refund approval failed.');
    }
  }

  return (
    <li className="space-y-2 rounded-xl border border-border p-4" data-testid="waiting-refund">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 font-medium">
          {names.club}, {names.show}
        </p>
        <Badge variant="outline">Refund</Badge>
      </div>
      {/* The entries' exhibitor is not evidence of who paid: someone can pay a
          payment link for another exhibitor, and Stripe refunds the one card
          that paid (Codex review on #4625). */}
      <p className="text-sm">
        <span className="font-semibold tabular-nums">{amount}</span> back to the original payment
        method
      </p>
      <p className="text-sm">
        <span className="text-muted-foreground">{names.exhibitorLabel}: </span>
        {names.exhibitor}
      </p>
      <p className="text-sm">{refundReasonText(request)}</p>
      {followUp && <p className="text-sm font-medium">{followUp}</p>}
      {/* awaiting_stripe includes an approval whose Stripe call answered
          ambiguously, so the refund may not exist: never "with Stripe". */}
      {request.status === 'awaiting_stripe' && (
        <p className="text-sm text-muted-foreground">
          Approved. Stripe has not confirmed the refund yet; use Check status.
        </p>
      )}
      {failure && (
        <p className="break-words text-sm text-destructive [overflow-wrap:anywhere]">
          {failure.message}
        </p>
      )}
      <p className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">
        Stripe payment <span className="font-mono">{request.paymentIntentId}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {canResolveWithoutRefund(request.status) && (
          <ResolveWithoutRefundButton
            requestId={request.id}
            amount={amount}
            primary={resolveIsPrimary}
          />
        )}
        {/* Approving again would be refused the same way (e.g. the charge was
            already refunded at Stripe): Resolve is the only action. */}
        {!resolveIsPrimary && (
          <AlertDialog open={isOpen} onOpenChange={setIsOpen}>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="min-h-11" disabled={isPending}>
                {approveActionLabel(request.status)}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Refund {amount}?</AlertDialogTitle>
                <AlertDialogDescription>
                  Stripe returns {amount} to the original payment method of{' '}
                  {request.paymentIntentId}. The money comes from the platform balance and cannot be
                  taken back.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => void approve()} disabled={isPending}>
                  Refund {amount}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </li>
  );
}

/**
 * The refund part of the "Waiting for you" block. A queue read and found empty
 * renders nothing: the block owns the one "Nothing is waiting" line, and says it
 * only when the payouts are known empty too. Every other state is said aloud.
 */
export function RefundRequestsSection() {
  const query = useRefundRequests();
  const state = refundQueueState(query, useOnlineStatus());
  const requests = state.kind === 'ready' ? state.requests : undefined;
  const { data: names } = useRefundRequestNames(requests);

  if (state.kind === 'offline') {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <WifiOff className="h-4 w-4" aria-hidden="true" />
        Can&rsquo;t check refunds while offline. The queue will load when you&rsquo;re back online.
      </p>
    );
  }
  if (state.kind === 'error') {
    return (
      <Alert variant="destructive" className="bg-destructive/10">
        <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        <AlertTitle>Couldn&rsquo;t load refunds</AlertTitle>
        <AlertDescription>
          <p>The refund queue read failed. Confirm you have site-admin access and try again.</p>
          <Button variant="outline" className="mt-2" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (state.kind === 'loading') {
    return (
      <div role="status" aria-label="Loading refunds awaiting approval">
        <Skeleton className="h-12 rounded-md" />
      </div>
    );
  }
  if (state.requests.length === 0 && state.stale === null) return null;

  return (
    <div className="space-y-3">
      {state.stale && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <WifiOff className="h-4 w-4" aria-hidden="true" />
          {state.stale === 'offline' ? 'Offline.' : 'Couldn\u2019t refresh refunds.'}{' '}
          {state.requests.length > 0
            ? 'Showing the last queue we loaded; it may be out of date.'
            : 'No refund was waiting at the last check; that may be out of date.'}
        </p>
      )}
      {state.requests.length > 0 && (
        <ul className="space-y-3" aria-label="Refunds waiting for approval">
          {state.requests.map(request => (
            <RefundRequestRow
              key={request.id}
              request={request}
              names={resolveRefundRowNames(request, names)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
