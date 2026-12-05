import { describe, expect, it } from 'vitest';
import {
  buildFormMoneyMethodBreakdown,
  buildFormMoneySummary,
  buildFormMoneyTrialRollup,
  formMoneyFooter,
  indexFormMoneyByEntry,
  SPANS_TRIALS_KEY,
  toFormMoneyRow,
  type FinancialReportFormRowRaw,
  type FormMoneyRow,
} from './formMoney';

function raw(overrides: Partial<FinancialReportFormRowRaw> = {}): FinancialReportFormRowRaw {
  return {
    form_id: 'form-1',
    entry_id: null,
    confirmation_number: 'MK9-000001',
    payer_id: 'person-1',
    payer_name: 'Pat Payer',
    payment_status: 'pending',
    payment_method: 'cash',
    trial_ids: ['sun'],
    entry_ids: ['e1'],
    owed_cents: 0,
    desk_paid_cents: 0,
    desk_refunded_cents: 0,
    desk_cash_cents: 0,
    desk_check_cents: 0,
    desk_unsplit_paid_cents: 0,
    desk_unsplit_refunded_cents: 0,
    card_collected_cents: 0,
    card_refunded_cents: 0,
    card_order_refunded_cents: 0,
    card_held_cents: 0,
    marked_paid_online: false,
    outstanding_cents: 0,
    ...overrides,
  };
}

const row = (overrides: Partial<FinancialReportFormRowRaw> = {}): FormMoneyRow =>
  toFormMoneyRow(raw(overrides));

// The cases of supabase/tests/myk9_2710_financial_report_forms_test.sql, as the read returns them.
const partRefund = row({
  form_id: 'A',
  desk_paid_cents: 6000,
  desk_refunded_cents: 3000,
  desk_cash_cents: 3000,
});
const refundThenRepay = row({
  form_id: 'B',
  owed_cents: 3000,
  desk_paid_cents: 6000,
  desk_refunded_cents: 3000,
  desk_check_cents: 3000,
});
const unpaidSibling = row({
  form_id: 'C',
  owed_cents: 6000,
  desk_paid_cents: 3000,
  desk_check_cents: 3000,
  outstanding_cents: 3000,
});
const spanning = row({
  form_id: 'D',
  trial_ids: ['sun', 'mon'],
  owed_cents: 6000,
  desk_paid_cents: 6000,
  desk_cash_cents: 6000,
});
const noMethodRefund = row({
  form_id: 'F',
  desk_paid_cents: 3000,
  desk_refunded_cents: 1000,
  desk_cash_cents: 3000,
  desk_unsplit_refunded_cents: 1000,
});
const stripePartial = row({
  form_id: 'G',
  owed_cents: 3000,
  card_collected_cents: 6000,
  card_refunded_cents: 1000,
  card_held_cents: 3000,
});
const stripeFull = row({
  form_id: 'H',
  card_collected_cents: 3000,
  card_refunded_cents: 3000,
  card_order_refunded_cents: 3000,
});
const markedOnline = row({
  form_id: 'K',
  owed_cents: 3000,
  marked_paid_online: true,
  outstanding_cents: 3000,
});

describe('toFormMoneyRow', () => {
  it('reads bigint columns sent as numeric strings', () => {
    expect(row({ desk_cash_cents: '3000' }).deskCashCents).toBe(3000);
  });

  it('refuses a broken figure instead of printing $0', () => {
    expect(() => row({ owed_cents: 'abc' })).toThrow(/owed_cents/);
    expect(() => row({ owed_cents: 12.5 })).toThrow(/owed_cents/);
  });

  it.each([
    ['null', null],
    ['missing', undefined],
    ['a boolean', true],
    ['blank', ' '],
  ])('refuses a %s amount instead of reading it as $0', (_label, value) => {
    expect(() => row({ desk_cash_cents: value as never })).toThrow(/desk_cash_cents/);
  });
});

describe('formMoneyFooter (owner decision 1)', () => {
  it('a part refund: $60 in, $30 back, $30 kept', () => {
    expect(formMoneyFooter(partRefund)).toEqual({
      collected: 60,
      refunded: 30,
      net: 30,
      outstanding: 0,
    });
  });

  it('a partial Stripe refund: $60 charged, $10 back', () => {
    expect(formMoneyFooter(stripePartial)).toMatchObject({ collected: 60, refunded: 10, net: 50 });
  });

  it('a full Stripe refund nets to zero and counts the order refund once', () => {
    expect(formMoneyFooter(stripeFull)).toMatchObject({ collected: 30, refunded: 30, net: 0 });
  });

  it('a Stripe dashboard refund not stamped on an entry still counts as refunded', () => {
    const unmatched = row({ card_collected_cents: 3000, card_order_refunded_cents: 500 });
    expect(formMoneyFooter(unmatched)).toMatchObject({ collected: 30, refunded: 5, net: 25 });
  });

  it('a part payment reads only what is still owed as outstanding', () => {
    expect(formMoneyFooter(unpaidSibling).outstanding).toBe(30);
  });
});

describe('buildFormMoneyMethodBreakdown', () => {
  const rows = [
    partRefund,
    refundThenRepay,
    unpaidSibling,
    spanning,
    noMethodRefund,
    stripePartial,
    stripeFull,
    markedOnline,
  ];

  it('reports desk money under the ledger method, not the entries', () => {
    const buckets = buildFormMoneyMethodBreakdown(rows);
    expect(buckets.map(b => [b.label, b.net])).toEqual([
      ['Cash', 120],
      ['Check', 60],
      ['Online', 50],
      ['Refunded another way', -10],
      ['Marked paid online (amount not recorded)', null],
    ]);
  });

  it('every bucket with an amount sums to the show net', () => {
    const buckets = buildFormMoneyMethodBreakdown(rows);
    const sum = buckets.reduce((total, b) => total + (b.net ?? 0), 0);
    expect(sum).toBeCloseTo(buildFormMoneySummary(rows).net, 2);
  });

  it('shows money the ledger cannot split, and a dashboard refund, apart', () => {
    const buckets = buildFormMoneyMethodBreakdown([
      row({ desk_paid_cents: 2500, desk_unsplit_paid_cents: 2500 }),
      row({ card_collected_cents: 3000, card_order_refunded_cents: 500 }),
    ]);
    expect(buckets.map(b => [b.key, b.net])).toEqual([
      ['online', 30],
      ['online_unmatched_refund', -5],
      ['not_split', 25],
    ]);
  });

  it('keeps a group payment and a refund with no method apart, not one net', () => {
    const buckets = buildFormMoneyMethodBreakdown([
      row({
        form_id: 'X',
        desk_paid_cents: 3000,
        desk_refunded_cents: 1000,
        desk_unsplit_paid_cents: 3000,
        desk_unsplit_refunded_cents: 1000,
      }),
    ]);
    expect(buckets.map(b => [b.key, b.net, b.forms])).toEqual([
      ['refunded_another_way', -10, 1],
      ['not_split', 30, 1],
    ]);
  });

  it('a payment, a later refund and Payment Due leave no bucket', () => {
    expect(buildFormMoneyMethodBreakdown([row({ owed_cents: 3000 })])).toEqual([]);
  });
});

describe('buildFormMoneySummary', () => {
  it('floors outstanding per form, so one form cannot cancel another', () => {
    const summary = buildFormMoneySummary([
      unpaidSibling,
      row({ form_id: 'surplus', outstanding_cents: -5000 }),
    ]);
    expect(summary.outstanding).toBe(30);
  });

  it('the show net equals the sum over forms of desk net plus card net', () => {
    const rows = [partRefund, refundThenRepay, noMethodRefund, stripePartial, stripeFull];
    const expected = rows.reduce(
      (total, r) =>
        total +
        (r.deskPaidCents - r.deskRefundedCents) +
        (r.cardCollectedCents - r.cardRefundedCents),
      0
    );
    expect(buildFormMoneySummary(rows).net).toBe(expected / 100);
  });
});

describe('buildFormMoneyTrialRollup (owner decision 2)', () => {
  it('counts a spanning form once, whole, in its own row', () => {
    const rollup = buildFormMoneyTrialRollup([partRefund, spanning, unpaidSibling]);
    const byKey = Object.fromEntries(rollup.map(b => [b.key, b]));
    expect(byKey[SPANS_TRIALS_KEY]).toMatchObject({ forms: 1, collected: 60, net: 60 });
    expect(byKey.sun).toMatchObject({ forms: 2, collected: 90, refunded: 30 });
    const total = rollup.reduce((sum, b) => sum + b.net, 0);
    expect(total).toBe(buildFormMoneySummary([partRefund, spanning, unpaidSibling]).net);
  });
});

describe('indexFormMoneyByEntry', () => {
  it('finds the form for an entry, and a formless entry its own row', () => {
    const formless = row({ form_id: null, entry_id: 'lone', entry_ids: ['lone'] });
    const index = indexFormMoneyByEntry([partRefund, formless]);
    expect(index.get('e1')).toBe(partRefund);
    expect(index.get('lone')).toBe(formless);
  });
});
