import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import {
  REFUND_DECISION_APP_UPDATED_MESSAGE,
  denyPullRefundDecision,
  isRefundDecisionRpcMissing,
} from '@/features/payments/denyPullRefundDecision';
import { getSuggestedPullRefundDecision } from '@/features/payments/pullReconciliation';
import { deskPaidUnrefundedChannel } from '@/features/waiting-for-you';
import { refreshApp } from '@/services/pwa/refreshApp';
import { isStripeRefundable } from './refundEligibility';

interface PullReconciliationActionsProps {
  entry: EntryManagementEntry;
  onOpenRefund: (entry: EntryManagementEntry) => void;
  onResolved: () => void;
}

export function PullReconciliationActions({
  entry,
  onOpenRefund,
  onResolved,
}: PullReconciliationActionsProps) {
  const [isDenying, setIsDenying] = useState(false);
  const [isAskingReason, setIsAskingReason] = useState(false);
  const [reason, setReason] = useState('');

  if ((entry.refundAmount ?? 0) > 0 || entry.refundedAt) {
    return <Badge variant="secondary">Refund issued</Badge>;
  }

  if (!isStripeRefundable(entry)) {
    // MYK9-2683: paid by check or cash, so nothing goes through Stripe. No link to the entry
    // form: its refund is form-wide and marks every desk-paid class on the form refunded, not
    // just this one. A per-class desk refund or no-refund record needs its own write path.
    const deskChannel = deskPaidUnrefundedChannel(entry);
    if (deskChannel) {
      return (
        <span className="text-sm text-muted-foreground">
          Paid by {deskChannel}, so there is no card refund to issue here
        </span>
      );
    }
    return <span className="text-sm text-muted-foreground">No online payment</span>;
  }

  // MYK9-2099: the saved decision was not read, so this refund may already be denied. Neither
  // control is offered until it loads; the list's notice says why.
  if (entry.refundDecisionUnknown) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" className="min-h-11" disabled>
          Issue refund
        </Button>
        <Button type="button" size="sm" variant="outline" className="min-h-11" disabled>
          Deny refund
        </Button>
        <span className="text-xs text-muted-foreground">Waiting for saved refund decisions</span>
      </div>
    );
  }

  // MYK9-632: the before/after-close default is a PULL heuristic. A withdrawal's
  // refund is the premium's rule, which this app does not hold, so it gets no
  // pre-selected answer — the secretary picks.
  const selected =
    entry.refundDecision ??
    (entry.rawEntryStatus === 'withdrawn'
      ? null
      : getSuggestedPullRefundDecision(entry.pullTiming ?? null));

  const denyRefund = async () => {
    setIsDenying(true);
    try {
      await denyPullRefundDecision(entry.id, reason);
      toast.success('Refund denied');
      onResolved();
    } catch (error) {
      if (isRefundDecisionRpcMissing(error)) {
        toast.error(REFUND_DECISION_APP_UPDATED_MESSAGE, {
          action: { label: 'Restart the app', onClick: () => void refreshApp() },
        });
        return;
      }
      toast.error("We couldn't save that refund decision. Try again.");
    } finally {
      setIsDenying(false);
    }
  };

  return (
    <div className="flex flex-wrap gap-2" onClick={event => event.stopPropagation()}>
      <Button
        type="button"
        size="sm"
        variant={selected === 'refund' ? 'default' : 'outline'}
        className="min-h-11"
        aria-pressed={selected === 'refund'}
        onClick={() => onOpenRefund(entry)}
      >
        Issue refund
      </Button>
      {entry.refundDecision === 'denied' ? (
        // MYK9-2249: a saved denial keeps its reason and email; saving another would do nothing.
        <Badge variant="secondary" className="min-h-11 px-3">
          Refund denied
        </Badge>
      ) : (
        <Button
          type="button"
          size="sm"
          variant={selected === 'denied' ? 'secondary' : 'outline'}
          className="min-h-11"
          aria-pressed={selected === 'denied'}
          aria-expanded={isAskingReason}
          disabled={isDenying}
          onClick={() => setIsAskingReason(open => !open)}
        >
          {isDenying ? 'Saving…' : 'Deny refund'}
        </Button>
      )}
      {isAskingReason && entry.refundDecision !== 'denied' && (
        // MYK9-2249: the reason is required; the owner and handler are emailed it.
        <div className="flex w-full flex-col gap-2">
          <label htmlFor={`deny-reason-${entry.id}`} className="text-sm font-medium">
            Why is there no refund?
          </label>
          <Textarea
            id={`deny-reason-${entry.id}`}
            value={reason}
            onChange={event => setReason(event.target.value)}
            maxLength={500}
            rows={3}
            disabled={isDenying}
            aria-describedby={`deny-reason-help-${entry.id}`}
          />
          <p id={`deny-reason-help-${entry.id}`} className="text-xs text-muted-foreground">
            The owner and handler get an email with this reason. Do not include card details.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              className="min-h-11"
              disabled={isDenying || reason.trim() === ''}
              onClick={() => void denyRefund()}
            >
              Save denial
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11"
              disabled={isDenying}
              onClick={() => setIsAskingReason(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
