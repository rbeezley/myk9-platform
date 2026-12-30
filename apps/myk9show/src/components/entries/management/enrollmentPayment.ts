import { PaymentStatus } from '@/types/show-registration-types';
import type {
  EnrollmentLedgerAction,
  LedgerMethod,
  LedgerPaymentDetails,
} from '@/features/payments/showPaymentLedger';
import type { EnrollmentGroup } from '@/utils/enrollmentGrouping';
import { formatFeeDollars } from '@/features/_shared/juniorFeeLimit';

/**
 * Shared types, constants, and pure resolution helpers for the manual
 * payment / refund flows on an EnrollmentCard. Extracted from
 * EnrollmentCard.tsx (which was over the 500-line limit) so the dialog
 * components and the card can share one source of truth.
 */

/** "Paid in Full" by cash or check: pays whatever is still due. */
export type FullPaymentDialog = {
  open: boolean;
  method: LedgerMethod;
  checkNumber: string;
  /** `YYYY-MM-DD` on the show's calendar; a check banked earlier keeps its day. */
  receivedOn: string;
};
export type PartialDialog = {
  open: boolean;
  amountPaid: string;
  /** MYK9-3189: null until the secretary says how the money arrived; there is no default. */
  method: LedgerMethod | null;
  checkNumber: string;
  receivedOn: string;
};
export type RefundDialog = {
  open: boolean;
  amount: string;
  method: 'check_mailed' | 'cash_returned' | 'other';
  notes: string;
  isPartial: boolean;
};

export const EMPTY_FULL_PAYMENT_DIALOG: FullPaymentDialog = {
  open: false,
  method: 'cash',
  checkNumber: '',
  receivedOn: '',
};
export const EMPTY_PARTIAL_DIALOG: PartialDialog = {
  open: false,
  amountPaid: '',
  method: null,
  checkNumber: '',
  receivedOn: '',
};
export const EMPTY_REFUND_DIALOG: RefundDialog = {
  open: false,
  amount: '',
  method: 'check_mailed',
  notes: '',
  isPartial: false,
};

/** The two one-click payment menu items that ask first (MYK9-1841). */
export type LedgerConfirmKind = 'paid-online' | 'payment-due';

export type LedgerConfirmState = {
  open: boolean;
  /** Kept while the dialog closes so its wording does not flip during the fade. */
  kind: LedgerConfirmKind;
};

export const EMPTY_LEDGER_CONFIRM: LedgerConfirmState = { open: false, kind: 'paid-online' };

/**
 * MYK9-3189 (S4): how desk money that ALREADY went back left the club. Recording one moves no
 * money. There is no card option: this cap and this refund are the desk's money only, so card money
 * goes back through the entry's own "Refund payment" action (Codex, PR 5395: a card refund recorded
 * here lowered the desk money while the card money still counted). `noteLabel` is what the refund's notes start with: it
 * keeps the original wording, because stored notes are read by that prefix (the MYK9-677 ledger
 * backfill matched 'Cash Returned%' / 'Check Mailed%').
 */
export const REFUND_METHODS: { value: RefundDialog['method']; label: string; noteLabel: string }[] =
  [
    { value: 'check_mailed', label: 'Check mailed', noteLabel: 'Check Mailed' },
    { value: 'cash_returned', label: 'Cash handed back', noteLabel: 'Cash Returned' },
    { value: 'other', label: 'Other', noteLabel: 'Other' },
  ];

export const PAID_STATUSES = new Set([
  PaymentStatus.PAID_BY_CASH,
  PaymentStatus.PAID_BY_CHECK,
  PaymentStatus.PAID_ONLINE,
]);

/**
 * Resolve a partial-payment form into a ledger payment, or `null` when the
 * entered amount is not a positive number or no received date is set.
 *
 * MYK9-677: the amount is THIS payment. The server adds it to what was already
 * paid and marks the enrollment paid (by this method) once the total is
 * covered; before the ledger it overwrote the paid total, so a second partial
 * erased the first.
 */
export function resolvePartialPayment(
  amountPaid: string,
  method: LedgerMethod | null,
  checkNumber: string,
  receivedOn: string
): LedgerPaymentDetails | null {
  const amount = parseFloat(amountPaid);
  if (isNaN(amount) || amount <= 0 || !receivedOn || method === null) return null;
  return {
    kind: 'payment',
    method,
    amount: Math.round(amount * 100) / 100,
    receivedOn,
    reference: method === 'check' ? checkNumber.trim() || null : null,
  };
}

/** What the partial-payment dialog says the balance will be after this payment. */
export function balanceAfterPayment(
  totalDollars: number,
  paidDollars: number,
  paymentDollars: number
): number {
  return Math.max(0, totalDollars - paidDollars - paymentDollars);
}

/**
 * MYK9-3189 (S8): why a typed refund cannot be recorded, or null when it can (or nothing usable
 * is typed yet). A desk refund is capped at the desk money the form holds; above it the dialog
 * says the limit and keeps the amount, instead of a button that silently does nothing.
 */
export function refundOverLimitMessage(
  amountStr: string,
  refundableDollars: number
): string | null {
  const amount = parseFloat(amountStr);
  if (isNaN(amount) || amount <= 0) return null;
  if (Math.round(amount * 100) <= Math.round(refundableDollars * 100)) return null;
  return refundableDollars > 0
    ? `You can record up to ${formatFeeDollars(refundableDollars)} returned at the desk.`
    : 'This form holds no money paid at the desk, so there is nothing to record as returned.';
}

/** The refund method a desk refund leaves the cash box by, or `null` for none. */
const REFUND_LEDGER_METHOD: Record<RefundDialog['method'], LedgerMethod | null> = {
  cash_returned: 'cash',
  check_mailed: 'check',
  other: null,
};

/**
 * Resolve a refund form into a ledger refund, or `null` when the entered
 * amount is not positive or exceeds the amount paid. Notes are prefixed with
 * the human-readable method label. Cash returned and check mailed are desk
 * money and get a negative ledger row; Stripe and other do not (the server
 * still records the refund on the enrollment).
 */
export function resolveRefund(
  amountStr: string,
  paidDollars: number,
  method: RefundDialog['method'],
  notes: string,
  receivedOn: string
): Extract<EnrollmentLedgerAction, { kind: 'refund' }> | null {
  const amount = parseFloat(amountStr);
  if (isNaN(amount) || amount <= 0) return null;
  if (Math.round(amount * 100) > Math.round(paidDollars * 100)) return null;

  const methodLabel = REFUND_METHODS.find(m => m.value === method)?.noteLabel ?? method;
  const combined = [methodLabel, notes.trim()].filter(Boolean).join(': ');
  return {
    kind: 'refund',
    method: REFUND_LEDGER_METHOD[method],
    amount,
    receivedOn,
    notes: combined || null,
  };
}

/**
 * MYK9-677: desk money held on an enrollment, `paid_amount - refund_amount`: the
 * cap `record_enrollment_payment` puts on a desk refund (card money is not in it). Read from the
 * enrollment's own refund column, not the group's display fallback (which sums
 * entry-level Stripe refunds when the enrollment has none), so the dialog's cap
 * and balance match what the server will accept.
 */
export function netReceivedDollars(
  group: Pick<EnrollmentGroup, 'paidAmount' | 'enrollmentId' | 'entries'>
): number {
  if (!group.enrollmentId) return group.paidAmount;
  const refunded =
    group.entries.find(entry => entry.enrollmentRefundAmount != null)?.enrollmentRefundAmount ?? 0;
  return Math.max(0, group.paidAmount - refunded);
}

/**
 * MYK9-1637: money received on an enrollment, desk and card: `netReceivedDollars`
 * plus the card money its Stripe orders hold. The balance due and "Paid in Full"
 * read this; a desk refund is capped by `netReceivedDollars` alone, because card
 * money goes back only through Stripe.
 */
export function receivedDollars(
  group: Pick<EnrollmentGroup, 'paidAmount' | 'cardCoveredAmount' | 'enrollmentId' | 'entries'>
): number {
  return netReceivedDollars(group) + group.cardCoveredAmount;
}

type FormMoneyGroup = Pick<
  EnrollmentGroup,
  | 'totalAmount'
  | 'totalAmountUnit'
  | 'paidAmount'
  | 'cardCoveredAmount'
  | 'enrollmentId'
  | 'entries'
>;

/** What the entry form and the Check-in desk say when a form's money cannot be traced. */
export const AMOUNT_NOT_AVAILABLE = 'Amount not available';

/**
 * MYK9-1930: a desk entry saved on this device only has no entry form yet (the server gives
 * it one when it syncs), so its payment cannot be recorded until then.
 */
export const SAVED_ON_DEVICE_PAYMENT_NOTE =
  "Saved on this device. You can record the payment once you're back online.";

/**
 * MYK9-2481: the same card for someone who may record money. A cash or check payment typed here
 * is saved on this device and sent after the entry, onto the form the server gives it.
 */
export const SAVED_ON_DEVICE_RECORD_NOTE =
  'Entry saved on this device. A payment recorded now is sent after the entry.';

/**
 * The form has an enrollment row, but the row did not load (MYK9-1968). The enrollments read
 * is online-only and comes back empty offline or on an error, so the group fell back to summing
 * entry fees, which ignores desk money and reads a part-paid form as fully due.
 */
export function enrollmentRowMissing(
  group: Pick<EnrollmentGroup, 'enrollmentId' | 'totalAmountUnit'>
): boolean {
  return group.enrollmentId != null && group.totalAmountUnit === 'dollars';
}

/**
 * True when no money figure may be shown for the form (MYK9-1968, the Check-in desk's rule from
 * MYK9-1937): its enrollment row did not load, or a move-up's money root is not in the read.
 * Every surface that quotes the form's total, paid or due says "Amount not available" instead.
 */
export function formMoneyUnknown(
  group: Pick<EnrollmentGroup, 'enrollmentId' | 'totalAmountUnit' | 'entries'>
): boolean {
  return (
    enrollmentRowMissing(group) || group.entries.some(entry => entry.moneyRootUnresolved === true)
  );
}

/** What the form owes, in dollars (the server's figure when it has an enrollment row). */
export function formTotalDollars(group: Pick<EnrollmentGroup, 'totalAmount' | 'totalAmountUnit'>) {
  return group.totalAmountUnit === 'cents' ? group.totalAmount / 100 : group.totalAmount;
}

/**
 * The form's "due": what it owes less the money received, desk and card. Negative
 * when the money received is more than the form owes; callers clamp for display.
 * MYK9-1961: a refunded or Free entry's fee is not in what the form owes
 * (`entryCountsTowardFormTotal`), so a refunded or comped form reads nothing due.
 */
export function enrollmentRemainingDollars(group: FormMoneyGroup): number {
  return formTotalDollars(group) - receivedDollars(group);
}

/**
 * What "Paid in Full" charges: the form's due, never below zero. The server's figure
 * (`record_enrollment_payment` with no amount), so the dialog quotes what is recorded.
 * MYK9-1961 (owner, 2026-11-13): a payment covers only what it is for and never reopens a
 * refunded entry, so a refunded fee is never charged again; money the form still holds
 * covers a later add-on, so a covered form quotes $0.
 */
export function paidInFullDollars(group: FormMoneyGroup): number {
  return Math.max(0, enrollmentRemainingDollars(group));
}

/**
 * MYK9-2724: the form's own money covers what it owes, so nothing is due however its entries are
 * stamped. The server cascade stamps every entry on a part-paid form `pending`
 * (`cascade_enrollment_entry_payment_status`), so entry statuses over-count: a $60 form holding
 * $30 reads two entries pending when one form owes $30 once.
 *
 * Only a form whose enrollment row loaded can say so (`totalAmountUnit` is `'cents'`); without
 * one the entry statuses are all there is, and this is false.
 */
export function formMoneyCovered(group: FormMoneyGroup): boolean {
  if (group.enrollmentId == null || group.totalAmountUnit !== 'cents') return false;
  return Math.round(enrollmentRemainingDollars(group) * 100) <= 0;
}

/**
 * MYK9-3189 (S1): the one way every secretary surface states a form's balance, so the dashboard
 * card, the Entry Forms list and the open form never disagree: "$180 paid, $90 still due".
 */
export function balanceLine(paidDollars: number, dueDollars: number): string {
  return `${formatFeeDollars(paidDollars)} paid, ${formatFeeDollars(dueDollars)} still due`;
}

/**
 * The form's balance line, `AMOUNT_NOT_AVAILABLE` when its money record has not loaded, or null
 * when nothing is still due (each surface then says paid or covered in its own words).
 */
export function formBalanceLine(group: FormMoneyGroup): string | null {
  if (formMoneyUnknown(group)) return AMOUNT_NOT_AVAILABLE;
  const due = enrollmentRemainingDollars(group);
  if (Math.round(due * 100) <= 0) return null;
  return balanceLine(receivedDollars(group), due);
}

/**
 * MYK9-3800: the parts of a form paid two ways, card money online AND desk money (cash or check
 * the secretary recorded), e.g. $60 online and $30 at the desk. Its status and stored method name
 * only one of the two, so a surface that names a single method for the whole amount misstates
 * where the money came from. Null when the money came one way, or the payment record did not load.
 */
export function formPaidParts(
  group: FormMoneyGroup
): { onlineDollars: number; deskDollars: number } | null {
  if (formMoneyUnknown(group) || group.enrollmentId == null || group.totalAmountUnit !== 'cents') {
    return null;
  }
  const onlineDollars = group.cardCoveredAmount;
  const deskDollars = netReceivedDollars(group);
  if (Math.round(onlineDollars * 100) <= 0 || Math.round(deskDollars * 100) <= 0) return null;
  return { onlineDollars, deskDollars };
}
