import { describe, expect, it } from 'vitest';
import { enrollmentRemainingDollars } from '@/components/entries/management/enrollmentPayment';
import { applyFormBalanceRule } from './formBalanceRule';

/** An `enrollments` row as the read returns it: cents for the total and card, dollars for desk money. */
const form = {
  id: 'form-1',
  confirmation_number: 'MK9-1',
  payment_status: 'pending',
  payment_reference: null,
  handler_id: 'payer',
  total_amount: 9000,
  paid_amount: 60,
  refund_amount: null as number | null,
  card_covered_cents: 0,
};

function dueFor(overrides: Partial<typeof form>, viewer = 'payer') {
  const row: Record<string, unknown> = { id: 'entry-1', registration: { ...form, ...overrides } };
  applyFormBalanceRule(row, viewer);
  return (row.registration as Record<string, unknown>).form_due_cents;
}

describe('applyFormBalanceRule (MYK9-3760)', () => {
  it.each([
    ['a $60 check on a $90 form', {}, 3000],
    ['$10 of it returned', { refund_amount: 10 }, 4000],
    ['nothing received', { paid_amount: 0 }, 9000],
    ['card money', { paid_amount: 0, card_covered_cents: 6000 }, 3000],
    ['desk and card money', { paid_amount: 25.5, card_covered_cents: 3000 }, 3450],
    ['more received than owed', { paid_amount: 100 }, 0],
  ])('%s', (_label, overrides, expected) => {
    expect(dueFor(overrides)).toBe(expected);

    // The secretary's screens must quote the same figure.
    const row = { ...form, ...overrides };
    const secretary = enrollmentRemainingDollars({
      enrollmentId: row.id,
      totalAmount: row.total_amount,
      totalAmountUnit: 'cents',
      paidAmount: row.paid_amount,
      cardCoveredAmount: row.card_covered_cents / 100,
      entries: [{ enrollmentRefundAmount: row.refund_amount }],
    } as unknown as Parameters<typeof enrollmentRemainingDollars>[0]);
    expect(Math.max(0, Math.round(secretary * 100))).toBe(expected);
  });

  it('gives no balance, and no raw amounts, to anyone but the person who placed the form', () => {
    const row: Record<string, unknown> = { id: 'entry-1', registration: { ...form } };
    applyFormBalanceRule(row, 'dog-owner');

    expect(row.registration).toEqual({
      id: 'form-1',
      confirmation_number: 'MK9-1',
      payment_status: 'pending',
      payment_reference: null,
      form_due_cents: null,
      payer_owns_dog: false,
    });
  });

  it.each([
    ['owner', { owner_id: 'payer' }, 'payer', true],
    ['co-owner', { owner_id: 'x', co_owner_id: 'payer' }, 'payer', true],
    ['handler of another dog', { owner_id: 'x', co_owner_id: null }, 'payer', false],
    ['owner who did not place the form', { owner_id: 'x' }, 'x', false],
    ['dog not in the read', null, 'payer', false],
  ])('says whether the payer owns the dog: %s', (_label, dog, viewer, expected) => {
    const row: Record<string, unknown> = { id: 'entry-1', dog, registration: { ...form } };
    applyFormBalanceRule(row, viewer);
    expect(row.registration).toMatchObject({ payer_owns_dog: expected });
  });

  it.each([
    ['handles it, form hidden', { handler_id: 'x' }, null, true],
    ['handles it, form readable', { handler_id: 'x', dog: { owner_id: 'y' } }, form, true],
    ['handles and owns it', { handler_id: 'x', dog: { owner_id: 'x' } }, null, false],
    ['handles and co-owns it', { handler_id: 'x', dog: { co_owner_id: 'x' } }, null, false],
    ['is not its handler, so must own it', { handler_id: 'y' }, null, false],
    ['placed the form', { handler_id: 'x' }, { ...form, handler_id: 'x' }, false],
    ['handles it, on no form', { handler_id: 'x', registration_id: null }, null, false],
  ])('says whose debt the row is: viewer %s', (_label, fields, registration, expected) => {
    const row: Record<string, unknown> = { registration_id: 'form-1', ...fields, registration };
    applyFormBalanceRule(row, 'x');
    expect(row.owed_by_other).toBe(expected);
  });

  it('leaves an entry whose form this viewer cannot read alone', () => {
    const row: Record<string, unknown> = { id: 'entry-1', registration: null };
    applyFormBalanceRule(row, 'payer');
    expect(row.registration).toBeNull();
  });

  it('gives no balance when the form amounts were not in the read', () => {
    const row: Record<string, unknown> = {
      id: 'entry-1',
      registration: { id: null, confirmation_number: 'MK9-1' },
    };
    applyFormBalanceRule(row, 'payer');
    expect(row.registration).toMatchObject({ form_due_cents: null });
  });
});
