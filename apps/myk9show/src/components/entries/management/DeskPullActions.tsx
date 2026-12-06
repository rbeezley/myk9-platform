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
import { ClassDeskRefundDialog } from './ClassDeskRefundDialog';
import { useDeskRefundLedger } from './deskRefundLedgerContext';

export const DESK_PAID_NOTE = 'Paid at the desk, so there is no card refund to issue here';
export const REFUNDED_ON_FORM = 'Refunded on the entry form';
export const MOVED_UP_NOTE = 'Moved up, so its payment is on the class it moved from';
export const NOT_ON_FORM_YET =
  'This entry is not on an entry form yet. Try again once it has been sent.';
export const SECRETARY_RECORDS_REFUNDS =
  'Only the show secretary can record a refund. You can still record "No refund".';

// Codex 4877 r4: a desk decision needs a card, check or cash payment behind it. A class paid by
// a group payment or marked paid by the secretary has none, and the server refuses it (MYK9-2806:
// the one-class refund refuses it too).
const NO_DECISION_METHODS: ReadonlySet<string> = new Set([
  'group_payment',
  'secretary_paid',
  'waived',
]);

/** Why this desk row offers no refund action, or null when it may. */
function deskActionBlocker(entry: EntryManagementEntry): string | null {
  // Codex 4877 r4: a move-up's own row is unpaid; its money is on the class it moved from.
  if (entry.moneyRootEntryId && entry.moneyRootEntryId !== entry.id) return MOVED_UP_NOTE;
  if (entry.movedFromEntryId) return MOVED_UP_NOTE;
  if (NO_DECISION_METHODS.has((entry.paymentMethod ?? '').toLowerCase())) return DESK_PAID_NOTE;
  return null;
}

/**
 * MYK9-2736 / MYK9-2806: a Pulls row paid by check or cash. "Record refund" refunds this one
 * class at the desk from its form's check and cash money; "No refund" records the decision and
 * emails the owner and handler, like a card denial. After either, the row shows the decision
 * (owner decision 4). No Stripe call.
 *
 * The server decides: the row offers the actions when the entry's own columns say a paid,
 * unrefunded, non-card class (`isDeskPaidUnrefunded`), and the server refuses anything else by
 * name. A recorded refund lands on the page's entries from the server's answer (the page's
 * ledger), never from a reload of the device's copy, which may not have caught up yet.
 */
export function DeskPullActions({
  entry,
  onResolved,
}: {
  entry: EntryManagementEntry;
  onResolved: () => void;
}) {
  const [refunding, setRefunding] = useState(false);
  const [askingReason, setAskingReason] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const ledger = useDeskRefundLedger();

  // A class refunded on its own (MYK9-2806) says so; a form-wide refund is the form's. Either
  // wins over an earlier "No refund" (Codex 4877 r4: a form refund cascades `refunded`).
  if (entry.classRefunded === true) {
    return <Badge variant="secondary">Refund recorded</Badge>;
  }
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

  const blocker = deskActionBlocker(entry);
  if (blocker) {
    return <span className="text-sm text-muted-foreground">{blocker}</span>;
  }

  // MYK9-2099: the saved decision was not read, so "No refund" may already be recorded.
  const waiting = entry.refundDecisionUnknown === true;
  // An entry made at the desk gets its form when it syncs (MYK9-1930); until then there is no
  // form whose money a refund could come from. "No refund" moves no money, so it stays.
  const noForm = !entry.registrationId;
  const disabled = waiting || saving;
  // The money action follows the server's record-payment rule; "No refund" is a show official's.
  const canRecord = ledger?.canRecordPayments;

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
      {canRecord !== false && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11"
          disabled={disabled || noForm || !ledger || canRecord === undefined}
          onClick={() => setRefunding(true)}
        >
          Record refund
        </Button>
      )}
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
      {!waiting && noForm && (
        <span className="text-xs text-muted-foreground">{NOT_ON_FORM_YET}</span>
      )}
      {!disabled && canRecord === false && (
        <span className="text-xs text-muted-foreground">{SECRETARY_RECORDS_REFUNDS}</span>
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
      {refunding && ledger && (
        <ClassDeskRefundDialog
          entry={entry}
          open={refunding}
          onClose={() => setRefunding(false)}
          onRecord={refund => ledger.recordClassRefund(entry, refund)}
          onRecorded={() => setRefunding(false)}
        />
      )}
    </div>
  );
}
