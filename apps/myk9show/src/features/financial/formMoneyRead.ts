import { toFormMoneyRow, type FinancialReportFormRowRaw, type FormMoneyRow } from './formMoney';

/**
 * MYK9-2710: the typed, null-aware boundary for `public.financial_report_forms`, which returns
 * one jsonb payload (generated type `Json`). Every field that can be null is typed so here,
 * and a payload of any other shape throws, so the report says the money could not be read
 * instead of printing $0.
 */
export interface FormMoneyRead {
  /** One row per entry form (and per card entry with no form yet). */
  rows: FormMoneyRow[];
  /**
   * Stripe dashboard refunds of entry fees on an order spanning forms that no entry stamp
   * accounts for. Whose they are is not known, so they are a row of their own with no form,
   * no entry and no payer, which every total includes.
   */
  unmatchedRefundCents: number;
  /** Refunded beyond the entry fees (the service fee). Never part of entry money. */
  serviceFeeRefundedCents: number;
  /** Old entries with no form and no card order. Their money is in no row: never inferred. */
  formlessDeskEntryIds: string[];
}

const TEXT_FIELDS = [
  'form_id',
  'entry_id',
  'confirmation_number',
  'payer_id',
  'payer_name',
  'payment_status',
  'payment_method',
] as const;
const LIST_FIELDS = ['trial_ids', 'entry_ids'] as const;

function broken(what: string): never {
  throw new Error(`financial_report_forms returned ${what}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function readCents(payload: Record<string, unknown>, key: string): number {
  const value = payload[key];
  if (typeof value !== 'number' || !Number.isInteger(value)) broken(`a non-integer ${key}`);
  return value;
}

function toRaw(form: unknown, index: number): FinancialReportFormRowRaw {
  if (!isRecord(form)) broken(`a form that is not an object (forms[${index}])`);
  for (const key of TEXT_FIELDS) {
    const value = form[key];
    if (value !== null && typeof value !== 'string') broken(`a non-text ${key} (forms[${index}])`);
  }
  for (const key of LIST_FIELDS) {
    if (!isStringList(form[key])) broken(`a ${key} that is not a list (forms[${index}])`);
  }
  if (typeof form.marked_paid_online !== 'boolean') {
    broken(`a non-boolean marked_paid_online (forms[${index}])`);
  }
  if (form.form_id === null && form.entry_id === null) {
    broken(`a form with neither a form id nor an entry id (forms[${index}])`);
  }
  return form as unknown as FinancialReportFormRowRaw;
}

/** The row every total counts for Stripe refunds no form owns. */
function unmatchedRefundRow(cents: number): FormMoneyRow {
  return toFormMoneyRow({
    form_id: null,
    entry_id: null,
    confirmation_number: null,
    payer_id: null,
    payer_name: null,
    payment_status: null,
    payment_method: null,
    trial_ids: [],
    entry_ids: [],
    owed_cents: 0,
    desk_paid_cents: 0,
    desk_refunded_cents: 0,
    desk_cash_cents: 0,
    desk_check_cents: 0,
    desk_unsplit_paid_cents: 0,
    desk_unsplit_refunded_cents: 0,
    card_collected_cents: 0,
    card_refunded_cents: 0,
    card_order_refunded_cents: cents,
    card_held_cents: -cents,
    marked_paid_online: false,
    outstanding_cents: 0,
  });
}

export function toFormMoneyRead(payload: unknown): FormMoneyRead {
  if (!isRecord(payload)) broken('no payload');
  const forms = payload.forms;
  if (!Array.isArray(forms)) broken('no forms list');
  const unmatchedRefundCents = readCents(payload, 'unmatched_refund_cents');
  const serviceFeeRefundedCents = readCents(payload, 'service_fee_refunded_cents');
  const formlessDeskEntryIds = payload.formless_desk_entry_ids;
  if (!isStringList(formlessDeskEntryIds)) broken('no formless_desk_entry_ids list');

  const rows = forms.map((form, index) => toFormMoneyRow(toRaw(form, index)));
  if (unmatchedRefundCents > 0) rows.push(unmatchedRefundRow(unmatchedRefundCents));
  return { rows, unmatchedRefundCents, serviceFeeRefundedCents, formlessDeskEntryIds };
}
