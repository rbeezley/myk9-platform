/**
 * MYK9-2710: the Financial Report's money, per entry form.
 *
 * Desk money is recorded on the entry form, never on the entry, so the report's money comes
 * from one server read, `public.financial_report_forms(show_id)`, one row per form (and one
 * per entry with no form). This module turns those rows into what the report prints: a footer
 * under each form, the show summary, the payment method breakdown and the trial rollup. It
 * adds and labels; it never decides money the server did not return.
 *
 * Owner decisions (2026-12-05, docs/plan-financial-report-ledger.md):
 *  1. Collected, Refunded, Outstanding and Net are a footer under each form, not per dog.
 *  2. A form whose entries span trials is counted once, whole, in its own trial row.
 *  7. "Paid in Full: Online" is its own row; it records no amount, and none is invented.
 *
 * Units: the read returns cents; everything here returns dollars.
 */

/** One object of `financial_report_forms`'s `forms` list (see formMoneyRead.ts). */
export interface FinancialReportFormRowRaw {
  form_id: string | null;
  entry_id: string | null;
  confirmation_number: string | null;
  payer_id: string | null;
  payer_name: string | null;
  payment_status: string | null;
  payment_method: string | null;
  trial_ids: string[] | null;
  entry_ids: string[] | null;
  owed_cents: number | string | null;
  desk_paid_cents: number | string | null;
  desk_refunded_cents: number | string | null;
  desk_cash_cents: number | string | null;
  desk_check_cents: number | string | null;
  desk_unsplit_paid_cents: number | string | null;
  desk_unsplit_refunded_cents: number | string | null;
  card_collected_cents: number | string | null;
  card_refunded_cents: number | string | null;
  card_order_refunded_cents: number | string | null;
  card_held_cents: number | string | null;
  marked_paid_online: boolean | null;
  outstanding_cents: number | string | null;
}

export interface FormMoneyRow {
  /** The entry form, or null for an entry with no form (then `entryId` is set). */
  formId: string | null;
  entryId: string | null;
  confirmationNumber: string | null;
  payerId: string | null;
  payerName: string | null;
  paymentStatus: string | null;
  paymentMethod: string | null;
  trialIds: string[];
  entryIds: string[];
  owedCents: number;
  deskPaidCents: number;
  deskRefundedCents: number;
  deskCashCents: number;
  deskCheckCents: number;
  /** Desk receipts with no ledger row, so no method (paid before the ledger, group payment). */
  deskUnsplitPaidCents: number;
  /** Desk refunds with no ledger row: refunded another way. Positive. */
  deskUnsplitRefundedCents: number;
  cardCollectedCents: number;
  cardRefundedCents: number;
  cardOrderRefundedCents: number;
  cardHeldCents: number;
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
    entryId: raw.entry_id,
    confirmationNumber: raw.confirmation_number,
    payerId: raw.payer_id,
    payerName: raw.payer_name,
    paymentStatus: raw.payment_status,
    paymentMethod: raw.payment_method,
    trialIds: raw.trial_ids ?? [],
    entryIds: raw.entry_ids ?? [],
    owedCents: cents(raw.owed_cents, 'owed_cents'),
    deskPaidCents: cents(raw.desk_paid_cents, 'desk_paid_cents'),
    deskRefundedCents: cents(raw.desk_refunded_cents, 'desk_refunded_cents'),
    deskCashCents: cents(raw.desk_cash_cents, 'desk_cash_cents'),
    deskCheckCents: cents(raw.desk_check_cents, 'desk_check_cents'),
    deskUnsplitPaidCents: cents(raw.desk_unsplit_paid_cents, 'desk_unsplit_paid_cents'),
    deskUnsplitRefundedCents: cents(raw.desk_unsplit_refunded_cents, 'desk_unsplit_refunded_cents'),
    cardCollectedCents: cents(raw.card_collected_cents, 'card_collected_cents'),
    cardRefundedCents: cents(raw.card_refunded_cents, 'card_refunded_cents'),
    cardOrderRefundedCents: cents(raw.card_order_refunded_cents, 'card_order_refunded_cents'),
    cardHeldCents: cents(raw.card_held_cents, 'card_held_cents'),
    markedPaidOnline: raw.marked_paid_online === true,
    outstandingCents: cents(raw.outstanding_cents, 'outstanding_cents'),
  };
}

export interface FormMoneyFooter {
  collected: number;
  refunded: number;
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
 * matched to an entry). Net is what the club keeps. A form whose desk money is negative on its
 * own (a refund recorded beyond the payments, which the server refuses) still nets correctly.
 */
export function formMoneyFooter(row: FormMoneyRow): FormMoneyFooter {
  const collectedCents = row.deskPaidCents + row.cardCollectedCents;
  const refundedCents =
    row.deskRefundedCents + row.cardRefundedCents + unmatchedStripeRefundCents(row);
  return {
    collected: collectedCents / 100,
    refunded: refundedCents / 100,
    net: (collectedCents - refundedCents) / 100,
    outstanding: row.outstandingCents / 100,
  };
}

export type FormMoneyMethodKey =
  | 'cash'
  | 'check'
  | 'online'
  | 'online_unmatched_refund'
  | 'refunded_another_way'
  | 'not_split'
  | 'marked_paid_online';

export interface FormMoneyMethodBucket {
  key: FormMoneyMethodKey;
  label: string;
  /** Net dollars in this method. Null for "Marked paid online", which records no amount. */
  net: number | null;
  /** Forms contributing to this bucket. */
  forms: number;
}

const METHOD_LABELS: Record<FormMoneyMethodKey, string> = {
  cash: 'Cash',
  check: 'Check',
  online: 'Online',
  online_unmatched_refund: 'Refunded in Stripe, not matched to an entry',
  refunded_another_way: 'Refunded another way',
  not_split: 'Not split by method',
  marked_paid_online: 'Marked paid online (amount not recorded)',
};

const METHOD_ORDER: FormMoneyMethodKey[] = [
  'cash',
  'check',
  'online',
  'online_unmatched_refund',
  'refunded_another_way',
  'not_split',
  'marked_paid_online',
];

/** Each form's net per method, in cents. "Marked paid online" carries no amount. */
/**
 * A row that is a form, or a card entry with no form. The row of Stripe refunds no form owns
 * has neither: its money counts in every total, but it is not a form.
 */
function isForm(row: FormMoneyRow): boolean {
  return row.formId !== null || row.entryId !== null;
}

function methodCents(row: FormMoneyRow): Partial<Record<FormMoneyMethodKey, number>> {
  const out: Partial<Record<FormMoneyMethodKey, number>> = {};
  if (row.deskCashCents !== 0) out.cash = row.deskCashCents;
  if (row.deskCheckCents !== 0) out.check = row.deskCheckCents;
  const card = row.cardCollectedCents - row.cardRefundedCents;
  if (row.cardCollectedCents !== 0 || row.cardRefundedCents !== 0) out.online = card;
  const unmatched = unmatchedStripeRefundCents(row);
  if (unmatched > 0) out.online_unmatched_refund = -unmatched;
  if (row.deskUnsplitRefundedCents !== 0) out.refunded_another_way = -row.deskUnsplitRefundedCents;
  if (row.deskUnsplitPaidCents !== 0) out.not_split = row.deskUnsplitPaidCents;
  return out;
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
  let outstanding = 0;
  for (const row of rows) {
    collected += row.deskPaidCents + row.cardCollectedCents;
    refunded += row.deskRefundedCents + row.cardRefundedCents + unmatchedStripeRefundCents(row);
    outstanding += Math.max(0, row.outstandingCents);
  }
  return {
    forms: rows.filter(isForm).length,
    collected: collected / 100,
    refunded: refunded / 100,
    net: (collected - refunded) / 100,
    outstanding: outstanding / 100,
  };
}

export const SPANS_TRIALS_KEY = 'spans-trials';
export const NO_TRIAL_KEY = 'no-trial';

export interface FormMoneyTrialBucket extends FormMoneySummary {
  /** A trial id, `SPANS_TRIALS_KEY` for forms covering more than one trial, or `NO_TRIAL_KEY`. */
  key: string;
}

/**
 * The trial rollup (owner decision 2). A form whose entries are all in one trial counts in
 * that trial; a form spanning trials counts once, whole, under `SPANS_TRIALS_KEY`, so the
 * rows still sum to the show total and no money is split by an invented share.
 */
export function buildFormMoneyTrialRollup(rows: FormMoneyRow[]): FormMoneyTrialBucket[] {
  const byKey = new Map<string, FormMoneyRow[]>();
  for (const row of rows) {
    const key =
      row.trialIds.length === 1
        ? row.trialIds[0]
        : row.trialIds.length > 1
          ? SPANS_TRIALS_KEY
          : NO_TRIAL_KEY;
    const list = byKey.get(key) ?? [];
    list.push(row);
    byKey.set(key, list);
  }
  return [...byKey.entries()].map(([key, list]) => ({ key, ...buildFormMoneySummary(list) }));
}

/** The form row that holds an entry's money, keyed by entry id, for labelling a dog's line. */
export function indexFormMoneyByEntry(rows: FormMoneyRow[]): Map<string, FormMoneyRow> {
  const byEntry = new Map<string, FormMoneyRow>();
  for (const row of rows) {
    for (const entryId of row.entryIds) byEntry.set(entryId, row);
    if (row.entryId) byEntry.set(row.entryId, row);
  }
  return byEntry;
}
