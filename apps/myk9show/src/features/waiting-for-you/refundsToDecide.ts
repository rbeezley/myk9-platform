import {
  classifyEntryRemoval,
  hasNoDeskDecision,
  isExhibitorRemoval,
  refundDecisionUnknownRemoval,
  refundToDecideRemoval,
  type EntryRemovalKind,
  type RefundToDecideInput,
} from '@/features/payments/pullReconciliation';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { PaymentStatus } from '@/types/show-registration-types';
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
    club_refunded_amount: entry.clubRefundedAmount,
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

/**
 * MYK9-2683 / MYK9-2736: a removed class paid at the desk that Pulls may refund or deny. The
 * server decides (`record_entry_desk_refund`); this mirrors its checks on the entry's OWN
 * columns, the ones the server reads, and never guesses from the signup method or the form's
 * status: the entry's own status is `paid`, nothing is refunded on it, it is not comped, no
 * "No refund" is recorded, and the server's card verdict (`entries.card_paid`) does not say card.
 * A sibling's refund turns the form Partial Refund but leaves this entry's own `paid` alone, so
 * the class keeps its desk actions. A class paid by a group payment, marked paid by the secretary
 * or waived has no desk money of its own and no action, so it is not listed (Codex 4933 r2).
 * Anything the device cannot see, the server refuses by name.
 * It is not a refund to decide (no card payment), so it is listed on Pulls but never counted.
 */
export function isDeskPaidUnrefunded(entry: EntryManagementEntry): boolean {
  if (entryRefundInput(entry).payment_status !== 'paid') return false;
  if ((entry.refundAmount ?? 0) > 0 || entry.refundedAt) return false;
  if (entry.comped === true) return false;
  if (entry.refundDecision) return false;
  if (hasNoDeskDecision(entry.paymentMethod)) return false;
  return entry.cardPaid !== true;
}

export interface RefundWaiting {
  reasonCode: string | null;
}

export interface RefundsWaiting {
  byEntryId: ReadonlyMap<string, RefundWaiting>;
  /** Pulls and withdrawals whose saved decision was not read, so they are not counted. */
  unknown: number;
}

/**
 * MYK9-3831: the Financial Report's refunds waiting for a decision. The Pulls list's own rule,
 * over its own rows: a pull or a coded withdrawal, paid by card or at the desk, with no refund
 * and no "No refund" recorded. A `withdrawn` row with no reason code stays out
 * (docs/INTENT.md), and so does a no-show.
 */
export function findExhibitorRefundsWaiting(
  entries: readonly EntryManagementEntry[]
): RefundsWaiting {
  const byEntryId = new Map<string, RefundWaiting>();
  let unknown = 0;
  for (const entry of entries) {
    const input = entryRefundInput(entry);
    const kind = classifyEntryRemoval({
      entryStatus: input.entry_status,
      withdrawalReasonCode: input.withdrawal_reason_code,
    });
    if (kind !== 'pulled' && kind !== 'withdrawn') continue;
    const deskPaid = isDeskPaidUnrefunded(entry);
    if (entry.refundDecisionUnknown) {
      if (deskPaid || refundDecisionUnknownRemoval(input)) unknown += 1;
    } else if (deskPaid || refundToDecideRemoval(input)) {
      byEntryId.set(entry.id, {
        reasonCode: kind === 'withdrawn' ? (entry.withdrawalReasonCode ?? null) : null,
      });
    }
  }
  return { byEntryId, unknown };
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
