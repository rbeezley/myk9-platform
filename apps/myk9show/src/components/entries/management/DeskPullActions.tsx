import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { isDeskPaidUnrefunded } from '@/features/waiting-for-you';
import { getEffectivePaymentStatus } from '@/utils/entryManagementUtils';
import { PaymentStatus } from '@/types/show-registration-types';
import {
  REFUND_DECISION_APP_UPDATED_MESSAGE,
  denyPullRefundDecision,
  isRefundDecisionRpcMissing,
} from '@/features/payments/denyPullRefundDecision';
import { refreshApp } from '@/services/pwa/refreshApp';
import { RefundReasonForm } from './RefundReasonForm';

export const DESK_PAID_NOTE = 'Paid at the desk, so there is no card refund to issue here';
export const REFUNDED_ON_FORM = 'Refunded on the entry form';
export const MOVED_UP_NOTE = 'Moved up, so its payment is on the class it moved from';

// Codex 4877 r4: "No refund" needs a card, check or cash payment behind it. A class paid by a
// group payment or marked paid by the secretary has none, and the server refuses it.
const NO_DECISION_METHODS: ReadonlySet<string> = new Set([
  'group_payment',
  'secretary_paid',
  'waived',
]);

/** Why this desk row offers no "No refund", or null when it may. */
function noRefundBlocker(entry: EntryManagementEntry): string | null {
  // Codex 4877 r4: a move-up's own row is unpaid; its money is on the class it moved from.
  if (entry.moneyRootEntryId && entry.moneyRootEntryId !== entry.id) return MOVED_UP_NOTE;
  if (NO_DECISION_METHODS.has((entry.paymentMethod ?? '').toLowerCase())) return DESK_PAID_NOTE;
  return null;
}

/**
 * MYK9-2736: a Pulls row paid by check or cash. "No refund" records the decision and its reason
 * and emails the owner and handler, like a card denial; it moves no money. After it, the row
 * shows the decision (owner decision 4). There is no money action here: the entry form's refund
 * is form-wide, and a refund for one class is planned separately (owner, 2026-12-05).
 */
export function DeskPullActions({
  entry,
  onResolved,
}: {
  entry: EntryManagementEntry;
  onResolved: () => void;
}) {
  const [askingReason, setAskingReason] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  // Codex 4877 r4: a form refund after a "No refund" cascades `refunded` to the class but sets
  // no entry refund amount, so the refund must win over the earlier denial.
  const effective = getEffectivePaymentStatus(entry);
  if (effective === PaymentStatus.REFUNDED || effective === PaymentStatus.PARTIAL_REFUND) {
    return <span className="text-sm text-muted-foreground">{REFUNDED_ON_FORM}</span>;
  }
  if (entry.refundDecision === 'denied') {
    return <Badge variant="secondary">No refund</Badge>;
  }
  if (!isDeskPaidUnrefunded(entry)) {
    return <span className="text-sm text-muted-foreground">No online payment</span>;
  }

  const blocker = noRefundBlocker(entry);
  if (blocker) {
    return <span className="text-sm text-muted-foreground">{blocker}</span>;
  }

  // MYK9-2099: the saved decision was not read, so "No refund" may already be recorded.
  const waiting = entry.refundDecisionUnknown === true;
  const disabled = waiting || saving;

  const saveNoRefund = async () => {
    setSaving(true);
    try {
      await denyPullRefundDecision(entry.id, reason);
      toast.success('No refund recorded');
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
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2" onClick={event => event.stopPropagation()}>
      <span className="text-sm text-muted-foreground">{DESK_PAID_NOTE}</span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="min-h-11"
        disabled={disabled}
        aria-expanded={askingReason}
        onClick={() => setAskingReason(open => !open)}
      >
        {saving ? 'Saving…' : 'No refund'}
      </Button>
      {waiting && (
        <span className="text-xs text-muted-foreground">Waiting for saved refund decisions</span>
      )}
      {askingReason && !disabled && (
        <RefundReasonForm
          entryId={entry.id}
          reason={reason}
          onReasonChange={setReason}
          saving={saving}
          saveLabel="Save"
          onSave={() => void saveNoRefund()}
          onCancel={() => setAskingReason(false)}
        />
      )}
    </div>
  );
}
