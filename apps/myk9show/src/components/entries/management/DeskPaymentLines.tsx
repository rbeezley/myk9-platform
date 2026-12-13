import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import type { DeskPaymentRecord } from '@/features/payments/deskPayments/deskPaymentStore';
import { describeDeskPayment } from '@/features/payments/deskPayments/describeDeskPayment';
import { forgetDeskPayment } from '@/features/payments/deskPayments/deskPaymentStore';
import { sendDeskPayment } from '@/features/payments/deskPayments/sendDeskPayment';
import { useFormDeskPayments } from '@/features/payments/deskPayments/useDeskPayments';
import {
  NOT_SIGNED_IN_AS_OWNER,
  OTHER_ACCOUNT_WAITING,
  STILL_UNREACHABLE,
} from '@/features/payments/deskPayments/deskPaymentCopy';

const DeskPaymentLine: React.FC<{ record: DeskPaymentRecord }> = ({ record }) => {
  const [sending, setSending] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const label = describeDeskPayment(record);

  const sendNow = async () => {
    setSending(true);
    let outcome: Awaited<ReturnType<typeof sendDeskPayment>> = 'unreachable';
    try {
      outcome = await sendDeskPayment(record);
    } finally {
      setSending(false);
    }
    if (outcome === 'recorded') toast.success(`${label} is recorded.`);
    else if (outcome === 'unreachable') toast.info(STILL_UNREACHABLE);
    else if (outcome === 'not-owner') toast.error(NOT_SIGNED_IN_AS_OWNER);
  };

  if (record.refusal !== null) {
    return (
      <li className="space-y-1" data-testid="desk-payment-refused">
        <p className="text-xs text-destructive">
          {label} was saved on this device and not recorded. {record.refusal} It will not send.
        </p>
        {confirmRemove ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">
              Remove it from this device? If the money is still owed, record it again.
            </span>
            <Button
              size="sm"
              variant="destructive"
              className="min-h-11"
              onClick={() => forgetDeskPayment(record.clientPaymentId)}
            >
              Yes, remove
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="min-h-11"
              onClick={() => setConfirmRemove(false)}
            >
              Keep
            </Button>
          </div>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="min-h-11"
            onClick={() => setConfirmRemove(true)}
          >
            Remove
          </Button>
        )}
      </li>
    );
  }

  return (
    <li className="flex flex-wrap items-center gap-2" data-testid="desk-payment-waiting">
      <span className="text-xs text-warning">
        {/* One wording for every kept payment: once any send has begun it may have landed, so
            no line says it is not recorded (Codex rounds 1 and 2 on #5207). */}
        {`${label} is saved on this device and may not be in the balance yet. It sends on its own with the same payment id, so it can never be counted twice. Do not record it again.`}
        {record.accountRefused &&
          ' The last try was refused for this account. Sign in again with this same account; if it can no longer record payments for this show, ask the club to restore its access. Only this account can send it.'}
      </span>
      <Button
        size="sm"
        variant="outline"
        className="min-h-11"
        disabled={sending}
        onClick={() => void sendNow()}
      >
        {sending ? 'Sending…' : 'Send now'}
      </Button>
    </li>
  );
};

/**
 * MYK9-2479: the form's payments kept on this device, under its balance and never inside it.
 * The balance stays the server's figure; each line says the money is not in it yet.
 */
export const DeskPaymentLines: React.FC<{ enrollmentId: string }> = ({ enrollmentId }) => {
  const { own, othersWaiting } = useFormDeskPayments(enrollmentId);
  if (own.length === 0 && othersWaiting === 0) return null;
  return (
    <div className="mt-2 space-y-2" data-testid="desk-payment-lines">
      {own.length > 0 && (
        <ul className="space-y-2">
          {own.map(record => (
            <DeskPaymentLine key={record.clientPaymentId} record={record} />
          ))}
        </ul>
      )}
      {othersWaiting > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="desk-payment-other-account">
          {OTHER_ACCOUNT_WAITING(othersWaiting)}
        </p>
      )}
    </div>
  );
};

export default DeskPaymentLines;
