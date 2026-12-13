import { useCallback, useEffect, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { currentCalendarDate } from '@/features/_shared/isDayOfShowEntry';
import type {
  EnrollmentLedgerAction,
  RecordedEnrollmentPayment,
} from '@/features/payments/showPaymentLedger';
import {
  markEnrollmentPaidOnline,
  recordEnrollmentPayment,
} from '@/services/database/show-payments';
import { logger } from '@/services/LoggingService';
import {
  classRefundedIdsOf,
  withClassRefundAttribution,
} from '@/features/payments/classRefundAttribution';
import { isRefundDecisionRpcMissing } from '@/features/payments/denyPullRefundDecision';
import {
  deskRefundErrorMessage,
  recordEntryDeskRefund,
  type DeskRefundMethod,
} from '@/features/payments/recordEntryDeskRefund';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import type { PaymentStatus } from '@/types/show-registration-types';
import {
  getEntryPaidAmount,
  hasEntryLevelRefund,
  mapPaymentStatus,
} from '@/utils/entryManagementUtils';
import {
  readBoundSession,
  readStoredSessionUserId,
  type BoundSession,
} from '@/features/payments/deskPayments/liveSessionUser';
import {
  forgetDeskPayment,
  keepDeskPayment,
} from '@/features/payments/deskPayments/deskPaymentStore';
import {
  onDeskPaymentRecorded,
  withDeskSendTimeout,
} from '@/features/payments/deskPayments/sendDeskPayment';
import {
  DESK_PAYMENT_KEPT,
  DESK_PAYMENT_KEPT_UNCONFIRMED,
  DESK_PAYMENT_NOT_KEPT,
  DESK_PAYMENT_UNCONFIRMED_NOT_KEPT,
  LEDGER_UNCONFIRMED_NO_ACCOUNT,
} from '@/features/payments/deskPayments/deskPaymentCopy';
import {
  isChangedRetryRefusal,
  ledgerFailure,
  NOT_AUTHORIZED_CODE,
  RPC_REFUSAL_CODE,
  type LedgerWriteOutcome,
} from '@/features/payments/ledgerFailure';
import { mapEnrollmentStatusToEntryPaymentStatus } from './useEntryManagementActions';

export type { LedgerWriteOutcome } from '@/features/payments/ledgerFailure';

function toNumberOrNull(value: number | string | null): number | null {
  if (value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The enrollment's rows as `record_enrollment_payment` (or, MYK9-773,
 * `mark_enrollment_paid_online`) left them, from the server's answer: the RPC
 * decides the status (a partial that covers the balance is paid), the running
 * paid total and (MYK9-773) each entry's own status, so the client never
 * guesses any of them. Only a server that predates the per-entry
 * answer falls back to the local rule.
 */
export function applyRecordedEnrollmentPayment(
  entry: EntryManagementEntry,
  recorded: RecordedEnrollmentPayment
): EntryManagementEntry {
  const status = recorded.payment_status as PaymentStatus;
  const serverEntryStatus = recorded.entries?.find(e => e.id === entry.id)?.payment_status;
  const paymentStatus =
    serverEntryStatus != null
      ? mapPaymentStatus(serverEntryStatus)
      : hasEntryLevelRefund(entry)
        ? entry.paymentStatus
        : mapEnrollmentStatusToEntryPaymentStatus(status);
  return {
    ...entry,
    // The raw column follows the server too: Pulls' desk actions read it (MYK9-2736).
    ...(serverEntryStatus != null ? { rawPaymentStatus: serverEntryStatus } : {}),
    enrollmentPaymentStatus: status,
    paymentStatus,
    paidAmount: getEntryPaidAmount({ ...entry, paymentStatus, enrollmentPaymentStatus: status }),
    enrollmentPaymentReference: recorded.payment_reference,
    enrollmentPaidAmount: toNumberOrNull(recorded.paid_amount),
    enrollmentRefundAmount: toNumberOrNull(recorded.refund_amount),
    enrollmentRefundNotes: recorded.refund_notes,
    enrollmentRefundedAt: recorded.refunded_at,
    // MYK9-2806: what the form owes and the card money it holds, as the server left them.
    ...(recorded.total_amount !== undefined
      ? { enrollmentTotalAmount: toNumberOrNull(recorded.total_amount) }
      : {}),
    ...(recorded.card_covered_cents !== undefined
      ? { enrollmentCardCoveredCents: toNumberOrNull(recorded.card_covered_cents) }
      : {}),
  };
}

/**
 * MYK9-2736: a one-class refund's failure, worded by the server's refusal (its hint, 42501, or a
 * server without the function). Each of those is raised before anything is written; anything
 * else may have been saved, and a retry is refused if it was (the class is no longer paid).
 */
function classRefundFailure(err: unknown): ReturnType<typeof ledgerFailure> {
  const code =
    typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  const refused =
    code === RPC_REFUSAL_CODE ||
    code === NOT_AUTHORIZED_CODE ||
    code === '40001' ||
    isRefundDecisionRpcMissing(err);
  return { outcome: refused ? 'failed' : 'unconfirmed', message: deskRefundErrorMessage(err) };
}

/** A cash or check payment whose amount she typed (Partial Payment). */
type TypedPaymentAction = Extract<EnrollmentLedgerAction, { kind: 'payment' }> & { amount: number };

export interface EnrollmentLedgerControls {
  /** Records one cash/check payment, refund or "Payment Due" reset (MYK9-2156: says how it ended). */
  record: (enrollmentId: string, action: EnrollmentLedgerAction) => Promise<LedgerWriteOutcome>;
  /** "Paid in Full: Online" (MYK9-773): no ledger row, the same server cascade. */
  markPaidOnline: (enrollmentId: string) => Promise<boolean>;
  /** Today on the show's calendar: what a received-date input starts at. */
  todayInShowZone: string;
}

/** The page's ledger, with the one write only Pulls uses (MYK9-2806). */
export interface EnrollmentLedgerWithClassRefund extends EnrollmentLedgerControls {
  /**
   * Pulls "Record refund" for ONE desk-paid class. The server's answer is applied to the form's
   * entries at once, as for a form payment, so the class never looks unrefunded.
   */
  recordClassRefund: (
    entry: Pick<EntryManagementEntry, 'id' | 'registrationId'>,
    refund: { amount: number; method: DeskRefundMethod; note: string }
  ) => Promise<LedgerWriteOutcome>;
}

/**
 * MYK9-677: Entry Management's enrollment money actions. Cash and check go
 * through the payments ledger (`record_enrollment_payment`). Online ("Paid in
 * Full: Online") is not the desk's money, so it writes no ledger row, but
 * (MYK9-773) it runs on the server too (`mark_enrollment_paid_online`), which
 * applies the same entries cascade: an entry the enrollment refunded follows,
 * an entry's own refund never does.
 *
 * Not optimistic: the server computes the new status and paid total, and a
 * refused payment (wrong show, future date) must not flash as recorded.
 */
export function useEnrollmentLedgerActions({
  setEntries,
  showTimeZone,
  showId,
}: {
  setEntries: React.Dispatch<React.SetStateAction<EntryManagementEntry[]>>;
  showTimeZone: string;
  /** The show the page is on: stamped on a payment kept on this device (MYK9-2479). */
  showId?: string | null | undefined;
}): EnrollmentLedgerWithClassRefund {
  const queryClient = useQueryClient();
  const todayInShowZone = currentCalendarDate(new Date(), showTimeZone);

  const applyRecorded = useCallback(
    (enrollmentId: string, recorded: RecordedEnrollmentPayment, classEntryId?: string) => {
      setEntries(prev =>
        withClassRefundAttribution(
          prev.map(entry =>
            entry.registrationId === enrollmentId
              ? applyRecordedEnrollmentPayment(entry, recorded)
              : entry
          ),
          // MYK9-2806: the class this write refunded is named by its ledger row; the marks
          // already on the page stay, and any class "Payment Due" reopened loses its mark.
          classRefundedIdsOf(prev, classEntryId)
        )
      );
      void queryClient.invalidateQueries({ queryKey: ['show-payments'] });
    },
    [queryClient, setEntries]
  );

  // MYK9-2479: a payment kept on this device and sent later lands on the open page too.
  useEffect(
    () =>
      onDeskPaymentRecorded(event => {
        if (event.recorded) applyRecorded(event.enrollmentId, event.recorded);
      }),
    [applyRecorded]
  );

  const apply = useCallback(
    async (
      enrollmentId: string,
      write: () => Promise<RecordedEnrollmentPayment>,
      describeFailure: typeof ledgerFailure = ledgerFailure,
      classEntryId?: string
    ): Promise<LedgerWriteOutcome> => {
      try {
        applyRecorded(enrollmentId, await write(), classEntryId);
        return 'saved';
      } catch (err) {
        const failure = describeFailure(err);
        toast.error(failure.message);
        logger.error('Error recording enrollment payment:', 'secretary', {}, err as Error);
        return failure.outcome;
      }
    },
    [applyRecorded]
  );

  /**
   * MYK9-2479 (owner decision 2026-12-13): a cash or check payment with its amount typed is
   * sent at once, and kept on this device under its own id when the server cannot be reached
   * (offline, or no answer in 10 seconds). It then sends on its own, as this account, through
   * this same write. A refusal is never kept: nothing was recorded, and the dialog says why.
   */
  const recordTypedPayment = useCallback(
    async (enrollmentId: string, action: TypedPaymentAction): Promise<LedgerWriteOutcome> => {
      const keep = (attempted: boolean, ownerId: string | null): LedgerWriteOutcome => {
        if (!ownerId) {
          toast.error(
            attempted ? DESK_PAYMENT_UNCONFIRMED_NOT_KEPT : LEDGER_UNCONFIRMED_NO_ACCOUNT
          );
          return attempted ? 'unconfirmed' : 'failed';
        }
        try {
          keepDeskPayment({
            clientPaymentId: action.clientPaymentId,
            ownerId,
            enrollmentId,
            showId: showId ?? null,
            method: action.method,
            amount: action.amount,
            receivedOn: action.receivedOn,
            reference: action.reference?.trim() || null,
            attempted,
          });
        } catch {
          // The dialog stays open with this payment's id, so a retry cannot record it twice.
          toast.error(attempted ? DESK_PAYMENT_UNCONFIRMED_NOT_KEPT : DESK_PAYMENT_NOT_KEPT);
          return attempted ? 'unconfirmed' : 'failed';
        }
        toast.info(attempted ? DESK_PAYMENT_KEPT_UNCONFIRMED : DESK_PAYMENT_KEPT);
        return 'kept';
      };
      // Nothing is sent: stamped with the account stored on this device, the one a later
      // send must be made as.
      if (navigator.onLine === false) return keep(false, readStoredSessionUserId());
      // The session this payment is sent as, with a client bound to its token: the account
      // stamped on a kept copy is exactly the account that sent it (Codex round 3 on #5207).
      let bound: BoundSession | null = null;
      try {
        bound = await withDeskSendTimeout(readBoundSession());
      } catch {
        bound = null;
      }
      if (!bound) return keep(false, readStoredSessionUserId());
      try {
        const recorded = await withDeskSendTimeout(
          recordEnrollmentPayment(enrollmentId, action, bound.client)
        );
        // The same id may also be kept from an earlier try in another tab: it is recorded now.
        forgetDeskPayment(action.clientPaymentId);
        applyRecorded(enrollmentId, recorded);
        return 'saved';
      } catch (err) {
        const failure = ledgerFailure(err);
        logger.error('Error recording enrollment payment:', 'secretary', {}, err as Error);
        if (failure.outcome === 'failed' || isChangedRetryRefusal(err)) {
          toast.error(failure.message);
          return failure.outcome;
        }
        return keep(true, bound.userId);
      }
    },
    [applyRecorded, showId]
  );

  const record = useCallback(
    (enrollmentId: string, action: EnrollmentLedgerAction) =>
      action.kind === 'payment' && action.amount !== null
        ? recordTypedPayment(enrollmentId, { ...action, amount: action.amount })
        : apply(enrollmentId, () => recordEnrollmentPayment(enrollmentId, action)),
    [apply, recordTypedPayment]
  );

  const markPaidOnline = useCallback(
    async (enrollmentId: string) =>
      (await apply(enrollmentId, () => markEnrollmentPaidOnline(enrollmentId))) === 'saved',
    [apply]
  );

  const recordClassRefund = useCallback<EnrollmentLedgerWithClassRefund['recordClassRefund']>(
    (entry, refund) =>
      apply(
        entry.registrationId,
        () => recordEntryDeskRefund({ entryId: entry.id, ...refund }),
        classRefundFailure,
        entry.id
      ),
    [apply]
  );

  return useMemo(
    () => ({ record, markPaidOnline, recordClassRefund, todayInShowZone }),
    [record, markPaidOnline, recordClassRefund, todayInShowZone]
  );
}
