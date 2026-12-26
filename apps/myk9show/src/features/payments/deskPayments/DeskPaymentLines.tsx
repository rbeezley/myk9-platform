import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ledgerFailure } from '@/features/payments/ledgerFailure';
import { mutationManager } from '@/services/replication/sharedMutationManager';
import { announceDeskPaymentsChanged, type DevicePayment } from './deskPaymentDevice';
import { describeDeskPayment } from './describeDeskPayment';
import {
  checkRefusedPayment,
  refusalText,
  removeSavedPayment,
  type RefusalCheck,
} from './sendDeskPayment';
import type { ConfirmedDeskPayment, DeskPaymentsOnDevice } from './useDeskPaymentsOnDevice';

const NOT_ALLOWED = ' This account is not allowed to record payments for this show.';

/** What she reads for a refused payment: the server's reason, worded as the dialog words it. */
function refusedReason(payment: Pick<DevicePayment, 'error'>): string {
  const error = Object.assign(new Error(refusalText(payment.error)), { code: '22023' });
  return ledgerFailure(error).message;
}

export const SavedLine: React.FC<{
  payment: DevicePayment;
  /** The ledger's answer for a refused payment; undefined while it is being asked. */
  refusalCheck: RefusalCheck | undefined;
  onRecheck: () => void;
  /** MYK9-2480: on a show-wide list, whose form it is (before the payment's words). */
  heading?: string | undefined;
  /** MYK9-2480: on a show-wide list, the way to the form (after the line). */
  children?: React.ReactNode;
}> = ({ payment, refusalCheck, onRecheck, heading, children }) => {
  const [busy, setBusy] = useState(false);
  const lead = heading ? <span className="font-medium">{heading}: </span> : null;
  const [confirmRemove, setConfirmRemove] = useState(false);

  const tryAgain = async () => {
    setBusy(true);
    try {
      await mutationManager.retryFailedMutation(payment.mutationId);
      announceDeskPaymentsChanged();
    } catch {
      toast.error('Could not try again. Check the connection and try once more.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      // Asked again at the click: only a payment the ledger does not hold is removed.
      const check = await checkRefusedPayment(payment);
      if (check === 'recorded') {
        toast.success('This payment was recorded after all. The balance will update.');
      } else if (check === 'not-recorded') {
        await removeSavedPayment(payment.mutationId);
      } else {
        toast.error('Could not check the ledger, so the payment was kept. Try again online.');
        onRecheck();
      }
    } catch {
      toast.error('Could not remove the payment. Try again.');
    } finally {
      setBusy(false);
      setConfirmRemove(false);
    }
  };

  if (payment.state === 'waiting' && payment.entryNotSaved) {
    // MYK9-2481: the late entry it was saved on stopped first. The entry's own notice offers Try
    // again or Discard; this payment follows whichever happens.
    return (
      <li data-testid="desk-payment-entry-not-saved">
        {lead}
        {describeDeskPayment(payment)} Not confirmed yet: the late entry it belongs to was not
        saved. It sends after the entry is saved. Do not record it again.
        {children}
      </li>
    );
  }
  if (payment.state === 'waiting') {
    return (
      <li data-testid="desk-payment-waiting">
        {lead}
        {describeDeskPayment(payment)} Not confirmed yet. It sends on its own. Do not record it
        again.
        {children}
      </li>
    );
  }
  if (payment.state === 'stopped') {
    return (
      <li data-testid="desk-payment-stopped" className="space-y-1">
        <p>
          {lead}
          {describeDeskPayment(payment)} Payment not confirmed. Automatic retries stopped. Do not
          record it again.
          {payment.errorCode === '42501' ? NOT_ALLOWED : ''}
        </p>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void tryAgain()}>
          Try again
        </Button>
        {children}
      </li>
    );
  }
  if (refusalCheck !== 'not-recorded') {
    // Refused, but the ledger has not said it was never recorded: nothing is offered for removal.
    const unknown = refusalCheck === 'unknown';
    return (
      <li data-testid="desk-payment-refusal-checking" className="space-y-1">
        <p>
          {lead}
          {describeDeskPayment(payment)} Payment not confirmed.{' '}
          {unknown
            ? 'Could not check whether it was recorded.'
            : 'Checking whether it was recorded.'}{' '}
          Do not record it again.
        </p>
        {unknown && (
          <Button size="sm" variant="outline" onClick={onRecheck}>
            Check again
          </Button>
        )}
        {children}
      </li>
    );
  }
  return (
    <li data-testid="desk-payment-refused" className="space-y-1 text-destructive">
      <p>
        {lead}
        {describeDeskPayment(payment)} {refusedReason(payment)}
      </p>
      {confirmRemove ? (
        <div className="flex gap-2">
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void remove()}>
            Remove it from this device
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setConfirmRemove(false)}
          >
            Keep it
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmRemove(true)}>
          Remove
        </Button>
      )}
      {children}
    </li>
  );
};

const cents = (dollars: number) => Math.round(dollars * 100);

/**
 * A confirmed payment's line stays until the form's balance has reloaded with it: the paid figure
 * moved from what it was while the payment waited on the device. Hide covers a payment whose
 * earlier answer was lost, which the balance already held.
 */
const ConfirmedLine: React.FC<{
  payment: ConfirmedDeskPayment;
  paidDollars: number | null;
  paidWhileWaiting: number | null | undefined;
  onDone: () => void;
}> = ({ payment, paidDollars, paidWhileWaiting, onDone }) => {
  useEffect(() => {
    if (payment.check !== 'found' || paidDollars === null || paidWhileWaiting == null) return;
    if (cents(paidDollars) !== cents(paidWhileWaiting)) onDone();
  }, [paidDollars, paidWhileWaiting, payment.check, onDone]);

  if (payment.check === 'unknown') {
    return (
      <li data-testid="desk-payment-unverified">
        {describeDeskPayment(payment)} No longer saved on this device. Check the form&apos;s
        payments before recording it again.
      </li>
    );
  }
  return (
    <li data-testid="desk-payment-confirmed" className="flex flex-wrap items-center gap-2">
      <span>
        {describeDeskPayment(payment)}{' '}
        {paidDollars === null
          ? 'Confirmed. The balance could not be loaded. Restart the app to see it.'
          : 'Confirmed. Updating the balance.'}
      </span>
      <Button size="sm" variant="ghost" onClick={onDone}>
        Hide
      </Button>
    </li>
  );
};

/**
 * MYK9-2479: the form's saved payments, under its balance and never inside it. The total, paid
 * and due above stay the server's figures.
 */
export const DeskPaymentLines: React.FC<{
  device: DeskPaymentsOnDevice;
  /** The form's paid figure from the server, or null when its money did not load. */
  paidDollars: number | null;
}> = ({ device, paidDollars }) => {
  const { status, mine, othersCount, confirmed, dismissConfirmed, refusalChecks, recheckRefusal } =
    device;
  // The form's paid figure while each payment still waited: the line clears once it moves.
  const [paidWhileWaiting, setPaidWhileWaiting] = useState<Record<string, number | null>>({});
  const stale = mine.filter(p => paidWhileWaiting[p.clientPaymentId] !== paidDollars);
  if (stale.length > 0) {
    setPaidWhileWaiting(current => ({
      ...current,
      ...Object.fromEntries(stale.map(p => [p.clientPaymentId, paidDollars])),
    }));
  }
  if (status === 'loading') return null;
  if (status === 'unknown') {
    return (
      <p className="text-sm text-warning" data-testid="desk-payments-unreadable">
        Payments saved on this device could not be read.
      </p>
    );
  }
  if (mine.length === 0 && othersCount === 0 && confirmed.length === 0) return null;
  return (
    <ul className="space-y-2 text-sm" data-testid="desk-payment-lines">
      {mine.map(payment => (
        <SavedLine
          key={payment.mutationId}
          payment={payment}
          refusalCheck={refusalChecks[payment.mutationId]}
          onRecheck={() => recheckRefusal(payment)}
        />
      ))}
      {confirmed.map(payment => (
        <ConfirmedLine
          key={payment.clientPaymentId}
          payment={payment}
          paidDollars={paidDollars}
          paidWhileWaiting={paidWhileWaiting[payment.clientPaymentId]}
          onDone={() => dismissConfirmed(payment.clientPaymentId)}
        />
      ))}
      {othersCount > 0 && (
        <li data-testid="desk-payment-others">
          {othersCount === 1
            ? '1 payment saved on this device by another account is not confirmed yet.'
            : `${othersCount} payments saved on this device by another account are not confirmed yet.`}
        </li>
      )}
    </ul>
  );
};
