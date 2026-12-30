/**
 * MYK9-677: the payments ledger (`public.show_payments`,
 * migration 20260925181937). One row per cash/check payment received,
 * refunded or reversed on a show; the Show Closeout money card sums it.
 *
 * Online (Stripe) money is never in it: the card reconciles a cash box.
 */

export type LedgerMethod = 'cash' | 'check';
export type LedgerKind = 'payment' | 'refund' | 'reversal';

/** The columns the closeout card reads. */
export interface ShowPaymentLedgerRow {
  id: string;
  enrollment_id: string | null;
  entry_id: string | null;
  kind: LedgerKind;
  /** numeric(10,2): PostgREST may hand it over as a string. */
  amount: number | string;
  method: LedgerMethod;
  /** A Postgres `date` on the show's calendar, `YYYY-MM-DD`. */
  received_on: string;
}

/**
 * One call to `record_enrollment_payment`. Amounts are dollars.
 *
 * - `payment`: THIS payment (a partial adds to what was paid); `amount: null`
 *   pays whatever is still due ("Paid in Full"). `clientPaymentId` is the
 *   payment's own id (MYK9-1936): the server records one id once, so a retry
 *   of a save whose answer was lost does not record the payment twice.
 * - `refund`: money handed back. `method: null` means it went back some other
 *   way (Stripe, other), which the enrollment records and the ledger does not.
 *   `clientPaymentId` is the refund's own id (MYK9-3772), with the same rule as a
 *   payment's: a resend of a refund whose answer was lost is recorded once.
 * - `reversal`: "Payment Due", nothing was received after all.
 */
export type EnrollmentLedgerAction =
  | {
      kind: 'payment';
      method: LedgerMethod;
      amount: number | null;
      receivedOn: string;
      reference?: string | null | undefined;
      clientPaymentId: string;
    }
  | {
      kind: 'refund';
      method: LedgerMethod | null;
      amount: number;
      receivedOn: string;
      notes: string | null;
      clientPaymentId: string;
    }
  | { kind: 'reversal' };

/** A payment as the secretary typed it, before it is given its own id. */
export type LedgerPaymentDetails = Omit<
  Extract<EnrollmentLedgerAction, { kind: 'payment' }>,
  'clientPaymentId'
>;

/** A refund as the secretary typed it, before it is given its own id (MYK9-3772). */
export type LedgerRefundDetails = Omit<
  Extract<EnrollmentLedgerAction, { kind: 'refund' }>,
  'clientPaymentId'
>;

/** The enrollment as `record_enrollment_payment` left it. */
export interface RecordedEnrollmentPayment {
  id: string;
  payment_status: string;
  paid_amount: number | string;
  payment_reference: string | null;
  refund_amount: number | string | null;
  refund_notes: string | null;
  refunded_at: string | null;
  /**
   * MYK9-2806: the form's `total_amount` (integer CENTS) after the write. A class refund takes
   * its fee out of what the form owes (MYK9-1961), so the screen's balance follows the server.
   * Absent from a server that predates it.
   */
  total_amount?: number | string | null;
  /** MYK9-2806: the form's `card_covered_cents` after the write; absent from an older server. */
  card_covered_cents?: number | string | null;
  /**
   * MYK9-773 (migration 20260926024300): every entry of the enrollment as the
   * cascade left it. The server decides which refunded entries follow a
   * payment or reset (those the enrollment refunded, never an entry's own
   * refund); absent from a server that predates it.
   */
  entries?: RecordedEntryPaymentStatus[];
}

/** One entry's `payment_status` in a `record_enrollment_payment` answer. */
export interface RecordedEntryPaymentStatus {
  id: string;
  payment_status: string;
}

/** The RPC's named arguments for one action. */
export function ledgerActionRpcArgs(
  enrollmentId: string,
  action: EnrollmentLedgerAction
): Record<string, unknown> {
  switch (action.kind) {
    case 'payment':
      return {
        p_enrollment_id: enrollmentId,
        p_kind: 'payment',
        p_amount: action.amount,
        p_method: action.method,
        p_received_on: action.receivedOn,
        p_reference: action.reference?.trim() || null,
        p_client_payment_id: action.clientPaymentId,
      };
    case 'refund':
      return {
        p_enrollment_id: enrollmentId,
        p_kind: 'refund',
        p_amount: action.amount,
        p_method: action.method,
        p_received_on: action.receivedOn,
        p_note: action.notes,
        p_client_payment_id: action.clientPaymentId,
      };
    case 'reversal':
      return { p_enrollment_id: enrollmentId, p_kind: 'reversal' };
  }
}

export function ledgerAmount(row: Pick<ShowPaymentLedgerRow, 'amount'>): number {
  const value = typeof row.amount === 'string' ? Number(row.amount) : row.amount;
  return Number.isFinite(value) ? value : 0;
}
