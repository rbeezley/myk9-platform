import { describe, expect, it } from 'vitest';
import { buildFormMoneySummary } from './formMoney';
import { toFormMoneyRead } from './formMoneyRead';

function form(overrides: Record<string, unknown> = {}) {
  return {
    form_id: 'form-1',
    entry_id: null,
    confirmation_number: null,
    payer_id: null,
    payer_name: null,
    payment_status: null,
    payment_method: null,
    trial_ids: [],
    entry_ids: [],
    owed_cents: 3000,
    desk_paid_cents: 3000,
    desk_refunded_cents: 0,
    desk_cash_cents: 3000,
    desk_check_cents: 0,
    desk_unsplit_cents: 0,
    card_collected_cents: 0,
    card_refunded_cents: 0,
    card_order_refunded_cents: 0,
    card_held_cents: 0,
    marked_paid_online: false,
    outstanding_cents: 0,
    ...overrides,
  };
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    forms: [form()],
    unmatched_refund_cents: 0,
    service_fee_refunded_cents: 0,
    formless_desk_entry_ids: [],
    ...overrides,
  };
}

describe('toFormMoneyRead (MYK9-2710)', () => {
  it('reads a form whose text fields are null, and keeps them null', () => {
    const read = toFormMoneyRead(payload());
    expect(read.rows).toHaveLength(1);
    expect(read.rows[0]).toMatchObject({
      formId: 'form-1',
      entryId: null,
      confirmationNumber: null,
      payerName: null,
      trialIds: [],
    });
  });

  it('adds Stripe refunds no form owns as a row every total counts', () => {
    const read = toFormMoneyRead(payload({ unmatched_refund_cents: 500 }));
    expect(read.rows).toHaveLength(2);
    expect(read.rows[1]).toMatchObject({
      formId: null,
      entryId: null,
      cardOrderRefundedCents: 500,
    });
    expect(buildFormMoneySummary(read.rows)).toMatchObject({ collected: 30, refunded: 5, net: 25 });
  });

  it('keeps the service-fee refund and old formless entries apart from the forms', () => {
    const read = toFormMoneyRead(
      payload({ service_fee_refunded_cents: 200, formless_desk_entry_ids: ['old-1'] })
    );
    expect(read.serviceFeeRefundedCents).toBe(200);
    expect(read.formlessDeskEntryIds).toEqual(['old-1']);
    expect(buildFormMoneySummary(read.rows).net).toBe(30);
  });

  it.each([
    ['no payload', null],
    ['no forms list', { ...payload(), forms: undefined }],
    ['a non-text payer_name', payload({ forms: [form({ payer_name: 7 })] })],
    ['a null trial list', payload({ forms: [form({ trial_ids: null })] })],
    ['a form with neither id', payload({ forms: [form({ form_id: null })] })],
    ['a non-integer total', payload({ unmatched_refund_cents: 1.5 })],
    ['a missing formless list', { ...payload(), formless_desk_entry_ids: undefined }],
  ])('refuses %s instead of printing $0', (_label, value) => {
    expect(() => toFormMoneyRead(value)).toThrow(/financial_report_forms returned/);
  });
});
