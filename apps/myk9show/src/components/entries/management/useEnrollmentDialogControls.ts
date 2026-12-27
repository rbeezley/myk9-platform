import { useMemo, useState } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  DESK_HOLD_MESSAGE,
  type DeskLedgerHold,
} from '@/features/payments/deskPayments/deskPaymentDevice';
import { useDeskPaymentsOnDevice } from '@/features/payments/deskPayments/useDeskPaymentsOnDevice';
import { useShowStore } from '@/store/showStore';
import { PaymentStatus } from '@/types/show-registration-types';
import { useCanRecordDeskPayment } from '@/components/shows/RegistrationWorkflow/PaymentStep/useCanRecordDeskPayment';
import type { EnrollmentLedgerControls } from '@/hooks/useEnrollmentLedgerActions';
import type { EnrollmentGroup } from '@/utils/enrollmentGrouping';
import {
  EMPTY_FULL_PAYMENT_DIALOG,
  EMPTY_LEDGER_CONFIRM,
  EMPTY_PARTIAL_DIALOG,
  enrollmentRemainingDollars,
  formMoneyUnknown,
  formTotalDollars,
  netReceivedDollars,
  paidInFullDollars,
  receivedDollars,
  resolvePartialPayment,
  type FullPaymentDialog,
  type LedgerConfirmState,
  type PartialDialog,
} from './enrollmentPayment';
import { useLedgerDialogSave } from './useLedgerDialogSave';
import { usePaymentAttemptId } from './usePaymentAttemptId';

/**
 * The form-level dialogs (full payment, partial payment, the paid-online and
 * payment-due confirm, email) and the money
 * figures they read, held in ONE place so the entry form's checklist, its header
 * menu and the Payment section open the very same dialog instances and call the
 * same ledger handlers (MYK9-1600). The dialogs themselves render in
 * `EnrollmentCard`; this hook only owns their state and confirm handlers.
 */
export function useEnrollmentDialogControls(
  group: EnrollmentGroup,
  paymentLedger: EnrollmentLedgerControls
) {
  const [fullDialog, setFullDialog] = useState<FullPaymentDialog>(EMPTY_FULL_PAYMENT_DIALOG);
  const [partialDialog, setPartialDialog] = useState<PartialDialog>(EMPTY_PARTIAL_DIALOG);
  const [ledgerConfirm, setLedgerConfirm] = useState<LedgerConfirmState>(EMPTY_LEDGER_CONFIRM);
  const [emailOpen, setEmailOpen] = useState(false);
  const [emailMessage, setEmailMessage] = useState('');
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const fullSave = useLedgerDialogSave();
  const partialSave = useLedgerDialogSave();
  // MYK9-1936: each dialog's payment keeps its own id across a retry of the same payment.
  const fullAttempt = usePaymentAttemptId();
  const partialAttempt = usePaymentAttemptId();

  const enrollmentId = group.enrollmentId ?? '';
  // MYK9-2481: the form's entries. A payment saved on one of them before it had a form belongs
  // to this form too. A moved-up entry keeps its money on the entry it moved from (its money
  // root), which the form no longer lists, so that id counts as well.
  const entryIds = useMemo(
    () => [
      ...new Set(
        group.entries.flatMap(entry =>
          entry.moneyRootEntryId ? [entry.id, entry.moneyRootEntryId] : [entry.id]
        )
      ),
    ],
    [group.entries]
  );
  // MYK9-1930 / MYK9-2481: an owed desk entry not uploaded yet has no entry form. Its payment is
  // saved on this device, named by the entry, and sent after the entry.
  const awaitingFormOnDevice =
    !enrollmentId &&
    group.paymentStatus === PaymentStatus.PENDING &&
    group.entries.some(entry => entry.savedOnDeviceOnly === true);
  // MYK9-2791: who may RECORD money on this show, the server's is_show_operator (a site admin or
  // a club-wide secretary of the show's club). A club admin without that grant still reads the
  // ledger, but is offered no payment action: every save would be refused. Fails closed while
  // the show's club is unknown.
  const showId = group.entries[0]?.showId;
  const showClubId = useShowStore(state => state.shows.find(show => show.id === showId)?.clubId);
  const canRecordPayment = useCanRecordDeskPayment(showClubId);
  const totalDollars = formTotalDollars(group);
  // Money received, desk and card (MYK9-1637): what "Paid in Full" charges the rest of.
  const paidDollars = receivedDollars(group);
  // What the desk may hand back: desk money only (card money is refunded through Stripe).
  const refundableDollars = netReceivedDollars(group);
  const remainingDollars = enrollmentRemainingDollars(group);
  // What "Paid in Full" records: the due, never below zero (a payment reopens nothing).
  const fullPaymentDollars = paidInFullDollars(group);
  // MYK9-1968: the form's money cannot be traced (its enrollment row did not load, or a
  // move-up's money root is missing), so the figures above are not the form's: every surface
  // reading these controls says the amount is not available instead of quoting them.
  const amountUnknown = formMoneyUnknown(group);
  // MYK9-2481: a late entry not saved yet joins a form myK9Show picks when it saves, which may
  // already hold other entries and money, so the payment dialog quotes no balance for it.
  const partialAmountUnknown = amountUnknown || awaitingFormOnDevice;
  const today = paymentLedger.todayInShowZone;
  // MYK9-2479: this form's cash and check payments saved on this device and not confirmed yet.
  const deskDevice = useDeskPaymentsOnDevice(enrollmentId || undefined, entryIds);
  const partialDeskNote = awaitingFormOnDevice
    ? // MYK9-2481: the entry form is made when the entry is saved, and may already hold other
      // entries and money, so no balance is projected from this one entry.
      'This entry is not saved to myK9Show yet, so its entry form balance is not known. The payment is added to that form after the entry is saved.'
    : deskDevice.status === 'unknown'
      ? 'Payments saved on this device could not be read, so the balance shown may not include them.'
      : deskDevice.mine.length + deskDevice.othersCount > 0
        ? 'A payment for this form is saved on this device and not confirmed yet. The balance shown does not include it.'
        : null;

  // MYK9-2479: Paid in Full and Payment Due change the whole form, so they do not open while this
  // device holds an unconfirmed payment for it, from the form's last device read. The ledger reads
  // the device again, under the form's lock, when the change is confirmed.
  const openHold: DeskLedgerHold =
    deskDevice.status === 'unknown'
      ? 'unknown'
      : deskDevice.othersCount > 0
        ? 'other-account'
        : deskDevice.mine.length > 0
          ? 'own'
          : null;
  const whenNotHeld = (open: () => void) => {
    if (openHold) toast.error(DESK_HOLD_MESSAGE[openHold]);
    else open();
  };

  // MYK9-1841: "Paid in Full: Online" and "Payment Due" change what the whole
  // form owes, so both ask once first, like every other item in the menu. Both
  // menus (the Payment section's and the checklist's) call these openers.
  const askMarkPaidOnline = () =>
    whenNotHeld(() => setLedgerConfirm({ open: true, kind: 'paid-online' }));
  const askMarkPaymentDue = () =>
    whenNotHeld(() => setLedgerConfirm({ open: true, kind: 'payment-due' }));
  const closeLedgerConfirm = () => setLedgerConfirm(current => ({ ...current, open: false }));

  const confirmLedgerChange = () => {
    if (enrollmentId) {
      if (ledgerConfirm.kind === 'paid-online') {
        // Online money is not the desk's (no ledger row), but the server runs the
        // same entries cascade as a desk payment (MYK9-773).
        void paymentLedger.markPaidOnline(enrollmentId, entryIds);
      } else {
        void paymentLedger.record(enrollmentId, { kind: 'reversal' }, entryIds);
      }
    }
    closeLedgerConfirm();
  };

  const openTypedPayment = (method: PartialDialog['method']) => {
    partialSave.reset();
    partialAttempt.clear();
    setPartialDialog({
      open: true,
      amountPaid: '',
      method,
      checkNumber: '',
      receivedOn: today,
    });
  };
  // Takes no argument: it is passed straight to onClick.
  const openPartialPayment = () => openTypedPayment(null);

  // MYK9-677: cash and check money goes through the payments ledger, one row
  // per payment with the day it was received.
  // MYK9-2479: Paid in Full sends no amount (the server fills in the due), so it is never saved
  // on the device. MYK9-3640: offline, the typed-amount dialog opens instead, with the method the
  // secretary pressed already chosen.
  const openFullPayment = (method: FullPaymentDialog['method']) => {
    if (!onlineManager.isOnline() || navigator.onLine === false) {
      toast.info('You are offline. Type the amount you received.');
      openTypedPayment(method);
      return;
    }
    whenNotHeld(() => {
      fullSave.reset();
      fullAttempt.clear();
      setFullDialog({ open: true, method, checkNumber: '', receivedOn: today });
    });
  };

  // MYK9-3189 (S3): no default method; only one the secretary has already pressed is carried in.
  // MYK9-2156: each dialog closes only once its write succeeds; a failed write
  // keeps it open with what was typed (useLedgerDialogSave).
  const confirmFullPayment = () => {
    if (!enrollmentId || !fullDialog.receivedOn) return;
    const action = fullAttempt.withId(enrollmentId, {
      kind: 'payment',
      method: fullDialog.method,
      amount: null,
      receivedOn: fullDialog.receivedOn,
      reference: fullDialog.method === 'check' ? fullDialog.checkNumber : null,
    });
    void fullSave.save(
      () => paymentLedger.record(enrollmentId, action, entryIds),
      () => {
        fullAttempt.clear();
        setFullDialog(EMPTY_FULL_PAYMENT_DIALOG);
      }
    );
  };

  const confirmPartialPayment = () => {
    const result = resolvePartialPayment(
      partialDialog.amountPaid,
      partialDialog.method,
      partialDialog.checkNumber,
      partialDialog.receivedOn
    );
    if (!result || (!enrollmentId && !awaitingFormOnDevice)) return;
    // MYK9-2479: a payment saved on the device meets the server's date check only when it sends.
    if (result.receivedOn > today) return;
    const action = partialAttempt.withId(enrollmentId || `entry:${entryIds[0] ?? ''}`, result);
    void partialSave.save(
      () => paymentLedger.record(enrollmentId, action, entryIds),
      () => {
        partialAttempt.clear();
        setPartialDialog(EMPTY_PARTIAL_DIALOG);
      }
    );
  };

  return {
    enrollmentId,
    awaitingFormOnDevice,
    canRecordPayment,
    totalDollars,
    paidDollars,
    refundableDollars,
    remainingDollars,
    fullPaymentDollars,
    amountUnknown,
    partialAmountUnknown,
    today,
    fullDialog,
    setFullDialog,
    fullSaveStatus: fullSave.status,
    partialDialog,
    setPartialDialog,
    partialSaveStatus: partialSave.status,
    partialDeskNote,
    deskDevice,
    askMarkPaidOnline,
    askMarkPaymentDue,
    ledgerConfirm,
    closeLedgerConfirm,
    confirmLedgerChange,
    openFullPayment,
    openPartialPayment,
    confirmFullPayment,
    confirmPartialPayment,
    email: {
      open: emailOpen,
      setOpen: setEmailOpen,
      message: emailMessage,
      setMessage: setEmailMessage,
      isSending: isSendingEmail,
      setIsSending: setIsSendingEmail,
      openDialog: () => {
        setEmailMessage('');
        setEmailOpen(true);
      },
    },
  };
}

export type EnrollmentDialogControls = ReturnType<typeof useEnrollmentDialogControls>;
