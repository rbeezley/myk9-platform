import { useCallback, useMemo } from 'react';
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
import { mapEnrollmentStatusToEntryPaymentStatus } from './useEntryManagementActions';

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

/** Postgres code of the RPCs' own validation refusals (every RAISE they can reach). */
const RPC_REFUSAL_CODE = '22023';
/** Postgres insufficient_privilege: raised before either RPC writes anything. */
const NOT_AUTHORIZED_CODE = '42501';

const LEDGER_NOT_AUTHORIZED = 'You do not have permission to record payments for this entry.';
// Anything else, including a lost connection after the server saved it. A retry
// of the same payment from its dialog carries the same id and is recorded once
// (MYK9-1936); a refund carries no id, so the secretary still checks first.
const LEDGER_UNCONFIRMED =
  "We could not confirm this was saved. Check the entry's payments: if it is not there, try again.";

/**
 * The 22023 refusals the SQL writes for the person at the desk (a date or an
 * amount they typed), matched on the exact RAISE text in
 * `record_enrollment_payment`. The same code also carries technical refusals
 * (unsupported kind, enrollment not found, client_payment_id misuse, a method
 * the form never offers); those are not listed, so they never reach the screen.
 */
const FRIENDLY_REFUSALS: readonly RegExp[] = [
  /^received date .+ is after today \(.+\) on the show's calendar$/,
  /^a payment amount must be greater than zero$/,
  /^invalid payment amount \S+$/,
  /^invalid refund amount \S*$/,
  /^refund \S+ exceeds the \S+ still held \(\S+ paid, \S+ already refunded\)$/,
];

/**
 * MYK9-1936: a retry carried the payment's id with a changed received date or check
 * number, and the first save had landed. Nothing new is written, but the payment IS on
 * the form (as first typed), so this is not "not recorded".
 */
const CHANGED_RETRY_REFUSAL =
  /^client_payment_id \S+ was already saved with a different received date or reference$/;
const LEDGER_CHANGED_RETRY =
  "This payment may already be saved with the earlier date or check number. Check the entry's payments before saving again.";

// Every 22023 is raised before either RPC writes a row, so "not recorded" is
// true here; the cause is on our side, not something the secretary typed.
const LEDGER_REFUSED_TECHNICAL =
  'Payment not recorded. Something went wrong with this request. Restart the app and try again.';

/**
 * MYK9-2156: how a ledger write ended. `failed` is a refusal raised before the
 * RPC writes anything, so nothing was recorded; `unconfirmed` is anything else
 * (a lost connection, a timeout), where the server may have saved it and a
 * retry could record the payment twice.
 */
export type LedgerWriteOutcome = 'saved' | 'failed' | 'unconfirmed';

/**
 * MYK9-1824: what the secretary reads when a payment write fails. The RPCs'
 * refusals written for a person keep their reason (MYK9-677, MYK9-773: "says
 * why"); nothing else is shown raw, and the logger keeps the raw error.
 */
function ledgerFailure(err: unknown): {
  outcome: Exclude<LedgerWriteOutcome, 'saved'>;
  message: string;
} {
  const code =
    typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  if (
    code === RPC_REFUSAL_CODE &&
    err instanceof Error &&
    CHANGED_RETRY_REFUSAL.test(err.message)
  ) {
    // The dialog then asks to check the form's payments, never "Not saved".
    return { outcome: 'unconfirmed', message: LEDGER_CHANGED_RETRY };
  }
  if (code === RPC_REFUSAL_CODE && err instanceof Error) {
    return {
      outcome: 'failed',
      message: FRIENDLY_REFUSALS.some(pattern => pattern.test(err.message))
        ? `Payment not recorded: ${err.message}`
        : LEDGER_REFUSED_TECHNICAL,
    };
  }
  if (code === NOT_AUTHORIZED_CODE) return { outcome: 'failed', message: LEDGER_NOT_AUTHORIZED };
  return { outcome: 'unconfirmed', message: LEDGER_UNCONFIRMED };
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
}: {
  setEntries: React.Dispatch<React.SetStateAction<EntryManagementEntry[]>>;
  showTimeZone: string;
}): EnrollmentLedgerWithClassRefund {
  const queryClient = useQueryClient();
  const todayInShowZone = currentCalendarDate(new Date(), showTimeZone);

  const apply = useCallback(
    async (
      enrollmentId: string,
      write: () => Promise<RecordedEnrollmentPayment>,
      describeFailure: typeof ledgerFailure = ledgerFailure,
      classEntryId?: string
    ): Promise<LedgerWriteOutcome> => {
      try {
        const recorded = await write();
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
        return 'saved';
      } catch (err) {
        const failure = describeFailure(err);
        toast.error(failure.message);
        logger.error('Error recording enrollment payment:', 'secretary', {}, err as Error);
        return failure.outcome;
      }
    },
    [queryClient, setEntries]
  );

  const record = useCallback(
    (enrollmentId: string, action: EnrollmentLedgerAction) =>
      apply(enrollmentId, () => recordEnrollmentPayment(enrollmentId, action)),
    [apply]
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
