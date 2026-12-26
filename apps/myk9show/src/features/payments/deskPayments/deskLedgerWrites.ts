/**
 * MYK9-2479: the ledger hook's two entry points into saved desk payments. A typed payment is
 * recorded through the queue; every form-wide change (Paid in Full, Payment Due) runs under the
 * same per-form lock and waits while this device holds an unconfirmed payment for the form.
 */
import { toast } from 'sonner';
import { ledgerFailure, type LedgerWriteOutcome } from '@/features/payments/ledgerFailure';
import { mutationManager } from '@/services/replication/sharedMutationManager';
import {
  DESK_HOLD_MESSAGE,
  deviceAccount,
  readDeskLedgerHold,
  withDeskLedgerLock,
  type TypedDeskPayment,
} from './deskPaymentDevice';
import { recordDeskPayment } from './sendDeskPayment';

export const DESK_PAYMENT_KEPT =
  'Saved on this device. Not confirmed yet: it sends on its own. Do not record it again.';
export const DESK_PAYMENT_STOPPED =
  'Saved on this device, but not confirmed, and automatic retries stopped. The entry form shows what to do. Do not record it again.';
export const DESK_PAYMENT_ACCOUNT_CHANGED =
  "This device's sign-in changed. Nothing was recorded. Sign in again, then record the payment.";
export const DESK_PAYMENT_NOT_SAVED =
  'This payment could not be saved on this device. Nothing was recorded. Try again.';

export async function recordTypedDeskPayment(input: {
  enrollmentId: string;
  showId: string | undefined;
  payment: TypedDeskPayment;
  /** The server recorded it: reload the form's money from the server. */
  onConfirmed: () => void;
}): Promise<LedgerWriteOutcome> {
  // Captured once, when Save was pressed, from the saved sign-in: never looked up again.
  const ownerId = deviceAccount();
  if (!ownerId) {
    toast.error(DESK_PAYMENT_ACCOUNT_CHANGED);
    return 'failed';
  }
  const outcome = await withDeskLedgerLock(input.enrollmentId, () =>
    recordDeskPayment({ ...input, ownerId })
  );
  switch (outcome.kind) {
    case 'saved':
      input.onConfirmed();
      return 'saved';
    case 'kept':
      mutationManager.requestUpload();
      toast.info(DESK_PAYMENT_KEPT);
      return 'kept';
    case 'stopped':
      // Closes the dialog like `kept`: the form's line carries it, with Try again or the reason.
      toast.warning(DESK_PAYMENT_STOPPED);
      return 'kept';
    case 'refused': {
      const failure = ledgerFailure(outcome.error);
      toast.error(failure.message);
      return failure.outcome;
    }
    case 'account-changed':
      toast.error(DESK_PAYMENT_ACCOUNT_CHANGED);
      return 'failed';
    case 'not-saved':
      toast.error(DESK_PAYMENT_NOT_SAVED);
      return 'failed';
  }
}

/**
 * Runs a form-wide ledger change only when nothing on this device holds it, reading the device
 * inside the form's lock and keeping the lock until the change has its answer.
 */
export async function withDeskLedgerHold(
  enrollmentId: string,
  write: () => Promise<LedgerWriteOutcome>
): Promise<LedgerWriteOutcome> {
  return withDeskLedgerLock(enrollmentId, async () => {
    const hold = await readDeskLedgerHold(enrollmentId);
    if (hold) {
      toast.error(DESK_HOLD_MESSAGE[hold]);
      return 'failed';
    }
    return write();
  });
}
