import {
  classifyEntryRemoval,
  isExhibitorRemoval,
  refundDecisionUnknownRemoval,
  refundToDecideRemoval,
  type EntryRemovalKind,
  type RefundToDecideInput,
} from '@/features/payments/pullReconciliation';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { PaymentStatus } from '@/types/show-registration-types';
import { getEffectivePaymentStatus } from '@/utils/entryManagementUtils';
import { resolvePaymentChannel } from '@/features/payments/paymentChannel';
import type { WaitingList } from './types';

/** One paid entry that is no longer running, waiting for a person to decide its refund. */
export interface RefundToDecideRow<T> {
  entry: T;
  removal: EntryRemovalKind;
}

/**
 * The refunds to decide, plus how many removals could not be judged because the saved decisions
 * were not read. While `decisionsUnknown` is above zero, `count` is not the whole answer, so a
 * screen must say the decisions did not load rather than show `count` as fact (MYK9-2099).
 */
export interface RefundsToDecideList<T> extends WaitingList<RefundToDecideRow<T>> {
  decisionsUnknown: number;
}

/** The Entries page's camelCase entry, read as the refund question's database fields. */
export function entryRefundInput(entry: EntryManagementEntry): RefundToDecideInput {
  return {
    entry_status: entry.rawEntryStatus,
    withdrawal_reason_code: entry.withdrawalReasonCode,
    // The raw column; a row built without it falls back to the UI enum, whose paid-online is 'paid'.
    payment_status:
      entry.rawPaymentStatus !== undefined
        ? entry.rawPaymentStatus
        : entry.paymentStatus === PaymentStatus.PAID_ONLINE
          ? 'paid'
          : entry.paymentStatus,
    payment_method: entry.paymentMethod,
    refund_amount: entry.refundAmount,
    refunded_at: entry.refundedAt,
    refund_decision: entry.refundDecision,
    refund_decision_unknown: entry.refundDecisionUnknown,
  };
}

function collect<T>(
  entries: readonly T[],
  read: (entry: T) => RefundToDecideInput
): RefundsToDecideList<T> {
  const rows: RefundToDecideRow<T>[] = [];
  let decisionsUnknown = 0;
  for (const entry of entries) {
    const input = read(entry);
    const removal = refundToDecideRemoval(input);
    if (removal) rows.push({ entry, removal });
    else if (refundDecisionUnknownRemoval(input)) decisionsUnknown += 1;
  }
  return { count: rows.length, rows, decisionsUnknown };
}

/**
 * Removals with a refund still to decide: the Show Desk pill, the Pulls menu row and the Finish
 * the show list. The predicate is `refundToDecideRemoval`, the one `summarizeShowDayReconciliation`
 * (and so Finish the show) counts with, so the counts cannot differ. Money is never refunded here;
 * a person decides each row.
 */
export function findRefundsToDecide<T extends RefundToDecideInput>(
  entries: readonly T[]
): RefundsToDecideList<T> {
  return collect(entries, entry => entry);
}

/** `findRefundsToDecide` over the Entries page's entries (the Pulls menu count and the pill). */
export function findEntryRefundsToDecide(
  entries: readonly EntryManagementEntry[]
): RefundsToDecideList<EntryManagementEntry> {
  return collect(entries, entryRefundInput);
}

const PAID_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  PaymentStatus.PAID_ONLINE,
  PaymentStatus.PAID_BY_CHECK,
  PaymentStatus.PAID_BY_CASH,
]);

const DESK_SETTLED_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  PaymentStatus.PAID_BY_CHECK,
  PaymentStatus.PAID_BY_CASH,
]);

const FORM_REFUNDED_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  PaymentStatus.REFUNDED,
  PaymentStatus.PARTIAL_REFUND,
]);

/**
 * MYK9-2683: the entry was paid at the desk (check or cash), nothing has been refunded on it, and
 * no "No refund" is recorded. It is not a refund to decide (no card payment), but Pulls offers
 * "Record refund" and "No refund" for this one class (MYK9-2736).
 * A check or cash settlement says so itself; a generic `paid` (shown as `PAID_ONLINE`) falls back
 * to the method recorded at signup. Which of check or cash is not named: the signup method and the
 * settlement can differ, and the desk row needs only "not a card".
 */
export function isDeskPaidUnrefunded(entry: EntryManagementEntry): boolean {
  if ((entry.refundAmount ?? 0) > 0 || entry.refundedAt) return false;
  // MYK9-2736: "No refund" recorded on Pulls decides it.
  if (entry.refundDecision) return false;
  const status = getEffectivePaymentStatus(entry);
  if (!PAID_STATUSES.has(status)) return false;
  if (DESK_SETTLED_STATUSES.has(status)) return true;
  const channel = resolvePaymentChannel({
    paymentMethod: entry.paymentMethod,
    paymentStatus: status,
  });
  if (channel === 'check' || channel === 'cash') return true;
  // MYK9-2736: once one class on a desk-paid form is refunded the form reads Partial Refund, so a
  // sibling with no signup method no longer inherits "check". The server's card verdict still
  // says it is not card money, and the form still holds desk money, so it stays a desk row.
  return (
    entry.cardPaid === false &&
    (entry.enrollmentPaidAmount ?? 0) > 0 &&
    entry.enrollmentPaymentStatus != null &&
    FORM_REFUNDED_STATUSES.has(entry.enrollmentPaymentStatus)
  );
}

/**
 * A row of the Entries "Pulls" list (MYK9-2099): every pull and withdrawal an exhibitor left,
 * decided or not, and every other removal (a secretary removal, a no-show) while its refund is
 * still to decide, or its saved decision could not be read. So every row
 * `findEntryRefundsToDecide` counts is on the list, and so is every row it could not judge.
 *
 * MYK9-2683: and every removal paid at the desk with nothing refunded yet, whatever its kind, so a
 * check-paid dog removed by the secretary is on the list beside the card-paid ones. It is not
 * counted. Once its refund or "No refund" is recorded, a secretary removal or no-show leaves the
 * list; a pull or withdrawal stays, showing the decision (MYK9-2736, owner decision 4).
 */
export function isPullsListEntry(entry: EntryManagementEntry): boolean {
  const input = entryRefundInput(entry);
  const kind = classifyEntryRemoval({
    entryStatus: input.entry_status,
    withdrawalReasonCode: input.withdrawal_reason_code,
  });
  return (
    isExhibitorRemoval(kind) ||
    (kind !== null && isDeskPaidUnrefunded(entry)) ||
    refundToDecideRemoval(input) !== null ||
    refundDecisionUnknownRemoval(input) !== null
  );
}
