import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import {
  REFUND_DECISION_APP_UPDATED_MESSAGE,
  denyPullRefundDecision,
  isRefundDecisionRpcMissing,
} from '@/features/payments/denyPullRefundDecision';
import { getSuggestedPullRefundDecision } from '@/features/payments/pullReconciliation';
import { refreshApp } from '@/services/pwa/refreshApp';
import { ClubRefundBadge } from './ClubRefundBadge';
import { isStripeRefundable, offersRefundDialog } from './refundEligibility';
import { RefundReasonForm } from './RefundReasonForm';
import { DeskPullActions } from './DeskPullActions';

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

  const cardRefunded = (entry.refundAmount ?? 0) > 0 || Boolean(entry.refundedAt);

  // MYK9-2303: a card refund or the club's own payment answered this, so there is nothing left to
  // deny. While a balance or a club record remains, the button opens the same dialog, which after
  // the payout records what the club pays back and lists its records.
  if ((cardRefunded && offersRefundDialog(entry)) || (entry.clubRefundedAmount ?? 0) > 0) {
    return (
      <div className="flex flex-wrap items-center gap-2" onClick={event => event.stopPropagation()}>
        {cardRefunded && <Badge variant="secondary">Refund issued</Badge>}
        <ClubRefundBadge entry={entry} />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11"
          onClick={() => onOpenRefund(entry)}
        >
          Club refund records
        </Button>
      </div>
    );
  }

  if (cardRefunded) {
    return <Badge variant="secondary">Refund issued</Badge>;
  }

  // MYK9-2683 / 2736: paid by check or cash, so nothing goes through Stripe. The desk row
  // records a refund or "No refund" for this one class (never the form-wide refund).
  // MYK9-2806 (Codex 4933 r2): the signup method says how the exhibitor meant to pay, not how the
  // class was paid. A card signup the secretary settled by check has no card payment to refund,
  // so the Stripe controls need the server's card verdict (`entries.card_paid`) as well.
  if (!isStripeRefundable(entry) || entry.cardPaid !== true) {
    return <DeskPullActions entry={entry} onResolved={onResolved} />;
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
        <RefundReasonForm
          entryId={entry.id}
          reason={reason}
          onReasonChange={setReason}
          saving={isDenying}
          saveLabel="Save denial"
          onSave={() => void denyRefund()}
          onCancel={() => setIsAskingReason(false)}
        />
      )}
    </div>
  );
}
