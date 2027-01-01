/**
 * MYK9-2710: the Financial Report's money, per entry form.
 *
 * Desk money is recorded on the entry form, never on the entry, so the report's money comes
 * from one server read, `public.financial_report_forms(show_id)`, one row per form (and one
 * per entry with no form). This module turns those rows into what the report prints: a footer
 * under each form, the show summary and the payment method breakdown. It
 * adds and labels; it never decides money the server did not return.
 *
 * Owner decisions (2026-12-05, docs/plan-financial-report-ledger.md):
 *  1. Collected, Refunded, Outstanding and Net are a footer under each form, not per dog.
 *
 * Narrowed after Codex convergence on PR #4855 (owner, 2026-12-05): no trial rollup, and
 * desk money no ledger row gives a method for is one signed "Not recorded by method" figure.
 *  7. "Paid in Full: Online" is its own row; it records no amount, and none is invented.
 *
 * Units: the read returns cents; everything here returns dollars.
 */

/** One object of `financial_report_forms`'s `forms` list (see formMoneyRead.ts). */
export interface FinancialReportFormRowRaw {
  form_id: string | null;
  confirmation_number: string | null;
  payer_id: string | null;
  payer_name: string | null;
  payment_status: string | null;
  payment_method: string | null;
  entry_ids: string[] | null;
  owed_cents: number | string | null;
  desk_paid_cents: number | string | null;
  desk_refunded_cents: number | string | null;
  desk_cash_cents: number | string | null;
  desk_check_cents: number | string | null;
  desk_no_method_cents: number | string | null;
  card_collected_cents: number | string | null;
  card_refunded_cents: number | string | null;
  card_order_refunded_cents: number | string | null;
  card_held_cents: number | string | null;
  club_refunded_cents: number | string | null;
  marked_paid_online: boolean | null;
  outstanding_cents: number | string | null;
}

export interface FormMoneyRow {
  /** The entry form; null only on the row of Stripe refunds no form owns. */
  formId: string | null;
  confirmationNumber: string | null;
  payerId: string | null;
  payerName: string | null;
  paymentStatus: string | null;
  paymentMethod: string | null;
  entryIds: string[];
  owedCents: number;
  deskPaidCents: number;
  deskRefundedCents: number;
  deskCashCents: number;
  deskCheckCents: number;
  /**
   * Desk net no ledger row gives a method for, signed: paid before the ledger, a group
   * payment, or a refund recorded with no method. One figure; which it was is not guessed.
   */
  deskNoMethodCents: number;
  cardCollectedCents: number;
  cardRefundedCents: number;
  cardOrderRefundedCents: number;
  cardHeldCents: number;
  /**
   * MYK9-2303: what the club paid exhibitors back itself after the payout. In no other figure:
   * Stripe never moved it, and it is not the form's desk money.
   */
  clubRefundedCents: number;
  markedPaidOnline: boolean;
  outstandingCents: number;
}

/**
 * Amounts arrive as integers (or integer strings). Anything else, missing or null included,
 * is a broken read: it throws rather than print $0.
 */
function cents(value: unknown, column: string): number {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (!Number.isInteger(n)) {
    throw new Error(`financial_report_forms returned a non-integer ${column}: ${String(value)}`);
  }
  return n;
}

export function toFormMoneyRow(raw: FinancialReportFormRowRaw): FormMoneyRow {
  return {
    formId: raw.form_id,
    confirmationNumber: raw.confirmation_number,
    payerId: raw.payer_id,
    payerName: raw.payer_name,
    paymentStatus: raw.payment_status,
    paymentMethod: raw.payment_method,
    entryIds: raw.entry_ids ?? [],
    owedCents: cents(raw.owed_cents, 'owed_cents'),
    deskPaidCents: cents(raw.desk_paid_cents, 'desk_paid_cents'),
    deskRefundedCents: cents(raw.desk_refunded_cents, 'desk_refunded_cents'),
    deskCashCents: cents(raw.desk_cash_cents, 'desk_cash_cents'),
    deskCheckCents: cents(raw.desk_check_cents, 'desk_check_cents'),
    deskNoMethodCents: cents(raw.desk_no_method_cents, 'desk_no_method_cents'),
    cardCollectedCents: cents(raw.card_collected_cents, 'card_collected_cents'),
    cardRefundedCents: cents(raw.card_refunded_cents, 'card_refunded_cents'),
    cardOrderRefundedCents: cents(raw.card_order_refunded_cents, 'card_order_refunded_cents'),
    cardHeldCents: cents(raw.card_held_cents, 'card_held_cents'),
    clubRefundedCents: cents(raw.club_refunded_cents, 'club_refunded_cents'),
    markedPaidOnline: raw.marked_paid_online === true,
    outstandingCents: cents(raw.outstanding_cents, 'outstanding_cents'),
  };
}

export interface FormMoneyFooter {
  collected: number;
  refunded: number;
  /** MYK9-2303: paid back by the club itself. Apart from `refunded`, and taken out of `net`. */
  clubRefunded: number;
  net: number;
  outstanding: number;
}

/**
 * Money a Stripe order says was refunded beyond the entries' refund stamps: a refund made in
 * the Stripe dashboard. Shown apart, never added to an entry.
 */
function unmatchedStripeRefundCents(row: FormMoneyRow): number {
  return Math.max(0, row.cardOrderRefundedCents - row.cardRefundedCents);
}

/**
 * Collected is everything that came in (desk payments and card charges); Refunded is
 * everything that went back (desk refunds, Stripe refunds on entries, and Stripe refunds not
 * matched to an entry). What the club paid back itself after its payout is its own figure. Net is
 * what the club keeps, after both. A form whose desk money is negative on its
 * own (a refund recorded beyond the payments, which the server refuses) still nets correctly.
 */
export function formMoneyFooter(row: FormMoneyRow): FormMoneyFooter {
  const collectedCents = row.deskPaidCents + row.cardCollectedCents;
  const refundedCents =
    row.deskRefundedCents + row.cardRefundedCents + unmatchedStripeRefundCents(row);
  return {
    collected: collectedCents / 100,
    refunded: refundedCents / 100,
    clubRefunded: row.clubRefundedCents / 100,
    net: (collectedCents - refundedCents - row.clubRefundedCents) / 100,
    outstanding: row.outstandingCents / 100,
  };
}

export type FormMoneyMethodKey =
  | 'cash'
  | 'check'
  | 'online'
  | 'online_unmatched_refund'
  | 'club_refund'
  | 'no_method'
  | 'marked_paid_online';

export interface FormMoneyMethodBucket {
  key: FormMoneyMethodKey;
  label: string;
  /** Net dollars in this method. Null for "Marked paid online", which records no amount. */
  net: number | null;
  /** Forms contributing to this bucket. */
  forms: number;
}

/** MYK9-2303: the owner's words for money the club paid back itself after its payout. */
export const CLUB_REFUND_LABEL = 'Refunded by the club';

const METHOD_LABELS: Record<FormMoneyMethodKey, string> = {
  cash: 'Cash',
  check: 'Check',
  online: 'Online',
  online_unmatched_refund: 'Refunded in Stripe, not matched to an entry',
  club_refund: CLUB_REFUND_LABEL,
  no_method: 'Not recorded by method',
  marked_paid_online: 'Marked paid online (amount not recorded)',
};

const METHOD_ORDER: FormMoneyMethodKey[] = [
  'cash',
  'check',
  'online',
  'online_unmatched_refund',
  'club_refund',
  'no_method',
  'marked_paid_online',
];

/**
 * A row that is an entry form. The row of Stripe refunds no form owns is not: its money counts
 * in every total, but it is not a form.
 */
function isForm(row: FormMoneyRow): boolean {
  return row.formId !== null;
}

/** Each form's net per method, in cents. "Marked paid online" carries no amount. */
function methodCents(row: FormMoneyRow): Partial<Record<FormMoneyMethodKey, number>> {
  const out: Partial<Record<FormMoneyMethodKey, number>> = {};
  if (row.deskCashCents !== 0) out.cash = row.deskCashCents;
  if (row.deskCheckCents !== 0) out.check = row.deskCheckCents;
  const card = row.cardCollectedCents - row.cardRefundedCents;
  if (row.cardCollectedCents !== 0 || row.cardRefundedCents !== 0) out.online = card;
  const unmatched = unmatchedStripeRefundCents(row);
  if (unmatched > 0) out.online_unmatched_refund = -unmatched;
  if (row.clubRefundedCents !== 0) out.club_refund = -row.clubRefundedCents;
  if (row.deskNoMethodCents !== 0) out.no_method = row.deskNoMethodCents;
  return out;
}

export interface FormMethodPart {
  label: string;
  /** Net dollars; null for "Marked paid online", which records no amount. */
  net: number | null;
}

/**
 * One form's method detail, from the same buckets as the show's breakdown, so a form's lines
 * add up to its footer's net the way the breakdown adds up to the show's (Codex 4869 r1).
 */
export function formMethodDetail(row: FormMoneyRow): FormMethodPart[] {
  const cents = methodCents(row);
  return METHOD_ORDER.flatMap((key): FormMethodPart[] => {
    if (key === 'marked_paid_online') {
      return row.markedPaidOnline ? [{ label: METHOD_LABELS[key], net: null }] : [];
    }
    const value = cents[key];
    return value === undefined ? [] : [{ label: METHOD_LABELS[key], net: value / 100 }];
  });
}

/**
 * The Payment Method Breakdown. Every bucket's net sums to the show's net
 * (`buildFormMoneySummary(...).net`), except "Marked paid online", which has no amount.
 */
export function buildFormMoneyMethodBreakdown(rows: FormMoneyRow[]): FormMoneyMethodBucket[] {
  const totals = new Map<FormMoneyMethodKey, { cents: number; forms: number }>();
  for (const row of rows) {
    for (const [key, value] of Object.entries(methodCents(row)) as [FormMoneyMethodKey, number][]) {
      const bucket = totals.get(key) ?? { cents: 0, forms: 0 };
      bucket.cents += value;
      if (isForm(row)) bucket.forms += 1;
      totals.set(key, bucket);
    }
    if (row.markedPaidOnline) {
      const bucket = totals.get('marked_paid_online') ?? { cents: 0, forms: 0 };
      bucket.forms += 1;
      totals.set('marked_paid_online', bucket);
    }
  }
  return METHOD_ORDER.filter(key => totals.has(key)).map(key => {
    const bucket = totals.get(key)!;
    return {
      key,
      label: METHOD_LABELS[key],
      net: key === 'marked_paid_online' ? null : bucket.cents / 100,
      forms: bucket.forms,
    };
  });
}

export interface FormMoneySummary extends FormMoneyFooter {
  forms: number;
}

/** The show's totals: the sum of every form's footer. Outstanding is floored per form. */
export function buildFormMoneySummary(rows: FormMoneyRow[]): FormMoneySummary {
  let collected = 0;
  let refunded = 0;
  let clubRefunded = 0;
  let outstanding = 0;
  for (const row of rows) {
    collected += row.deskPaidCents + row.cardCollectedCents;
    refunded += row.deskRefundedCents + row.cardRefundedCents + unmatchedStripeRefundCents(row);
    clubRefunded += row.clubRefundedCents;
    outstanding += Math.max(0, row.outstandingCents);
  }
  return {
    forms: rows.filter(isForm).length,
    collected: collected / 100,
    refunded: refunded / 100,
    clubRefunded: clubRefunded / 100,
    net: (collected - refunded - clubRefunded) / 100,
    outstanding: outstanding / 100,
  };
}

/** The form row that holds an entry's money, keyed by entry id, for labelling a dog's line. */
export function indexFormMoneyByEntry(rows: FormMoneyRow[]): Map<string, FormMoneyRow> {
  const byEntry = new Map<string, FormMoneyRow>();
  for (const row of rows) {
    for (const entryId of row.entryIds) byEntry.set(entryId, row);
  }
  return byEntry;
}
