import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { PaymentStatus } from '@/types/show-registration-types';
import { getEffectivePaymentStatus } from '@/utils/entryManagementUtils';
import { isDeskPaidUnrefunded } from '@/features/waiting-for-you';
import {
  REFUND_DECISION_APP_UPDATED_MESSAGE,
  denyPullRefundDecision,
  isRefundDecisionRpcMissing,
} from '@/features/payments/denyPullRefundDecision';
import { refreshApp } from '@/services/pwa/refreshApp';
import { RefundReasonForm } from './RefundReasonForm';
import { ClassDeskRefundDialog } from './ClassDeskRefundDialog';
import { useDeskRefundLedger } from './deskRefundLedgerContext';

export const NOT_ON_FORM_YET =
  'This entry is not on an entry form yet. Try again once it has synced.';

export const SECRETARY_RECORDS_REFUNDS =
  'Only the show secretary can record a refund. You can still record "No refund".';

export const MOVED_UP_REFUND_NOTE =
  'This run moved up from another class, and its money stays with that class. Record its refund on the entry form.';

/**
 * MYK9-2736: a Pulls row paid by check or cash. "Record refund" refunds this one class at the
 * desk; "No refund" records the decision and emails the owner and handler, like a card denial.
 * After either, the row shows the decision (owner decision 4). No Stripe call.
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

  const status = getEffectivePaymentStatus(entry);
  if (status === PaymentStatus.REFUNDED || status === PaymentStatus.PARTIAL_REFUND) {
    return <Badge variant="secondary">Refund recorded</Badge>;
  }
  if (entry.refundDecision === 'denied') {
    return <Badge variant="secondary">No refund</Badge>;
  }
  if (!isDeskPaidUnrefunded(entry)) {
    return <span className="text-sm text-muted-foreground">No online payment</span>;
  }

  // MYK9-2099: the saved decision was not read, so "No refund" may already be recorded.
  const waiting = entry.refundDecisionUnknown === true;
  // An entry made at the desk gets its form when it syncs (MYK9-1930); until then there is no
  // form whose money a refund could come from.
  const noForm = !entry.registrationId;
  // A move-up destination holds no money of its own (MYK9-639); the server refuses it too.
  const movedUp = Boolean(entry.movedFromEntryId);
  const disabled = waiting || noForm || movedUp || saving;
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
          disabled={disabled || !ledger || canRecord === undefined}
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
      {!waiting && !noForm && movedUp && (
        <span className="text-xs text-muted-foreground">{MOVED_UP_REFUND_NOTE}</span>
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
