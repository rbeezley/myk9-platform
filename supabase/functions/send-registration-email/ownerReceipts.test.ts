// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { planOwnerReceipts } from './ownerReceipts';

// MYK9-2506: Hannah (the registrant, handler@example.com) filled in the form; Owen and Olive own
// the dogs. The receipt goes to the owners, never to Hannah.
const owned = (
  id: string,
  owner: { id: string; first_name: string; email: string | null } | null,
  fee = 30
) => ({
  id,
  entry_fee: fee,
  payment_method: 'check',
  payment_status: 'pending',
  dog: { call_name: id, owner_id: owner?.id ?? null, owner },
});
const owen = { id: 'p-owen', first_name: 'Owen', email: 'owen@example.com' };
const olive = { id: 'p-olive', first_name: 'Olive', email: 'olive@example.com' };
const form = {
  total_amount: 5500,
  discount_amount: 500,
  payment_method: 'card',
  payment_status: 'paid',
  person: { email: 'handler@example.com' },
};

describe('planOwnerReceipts', () => {
  it('sends a single-owner resend to the owner with the form totals', () => {
    const plan = planOwnerReceipts({
      entries: [owned('e1', owen), owned('e2', owen)],
      submission: false,
      registration: form,
    });
    expect(plan.unreachableIds).toEqual([]);
    expect(plan.receipts).toHaveLength(1);
    expect(plan.receipts[0]).toMatchObject({
      to: 'owen@example.com',
      firstName: 'Owen',
      subtotal: 5500,
      discount: 500,
      total: 5500,
      payAtShow: undefined,
      keySuffix: '',
    });
  });

  it('gives each owner a receipt for only their own dogs and fees on a two-owner form', () => {
    const plan = planOwnerReceipts({
      entries: [owned('e1', owen, 30), owned('e2', olive, 25), owned('e3', owen, 20)],
      submission: false,
      registration: form,
    });
    expect(
      plan.receipts.map(r => ({
        to: r.to,
        firstName: r.firstName,
        ids: r.entries.map(e => e.id),
        total: r.total,
        discount: r.discount,
        keySuffix: r.keySuffix,
      }))
    ).toEqual([
      {
        to: 'owen@example.com',
        firstName: 'Owen',
        ids: ['e1', 'e3'],
        total: 5000,
        discount: 0,
        keySuffix: ':p-owen',
      },
      {
        to: 'olive@example.com',
        firstName: 'Olive',
        ids: ['e2'],
        total: 2500,
        discount: 0,
        keySuffix: ':p-olive',
      },
    ]);
    expect(plan.receipts.map(r => r.to)).not.toContain('handler@example.com');
  });

  it("totals a submission's receipt from its own entries", () => {
    const plan = planOwnerReceipts({
      entries: [owned('e1', owen, 30)],
      submission: true,
      registration: form,
    });
    expect(plan.receipts[0]).toMatchObject({ total: 3000, discount: 0, payAtShow: 'check' });
  });

  it('never falls back to the registrant when the owner has no address', () => {
    const plan = planOwnerReceipts({
      entries: [owned('e1', { ...owen, email: null }), owned('e2', null), owned('e3', olive)],
      submission: true,
      registration: form,
    });
    expect(plan.unreachableIds).toEqual(['e1', 'e2']);
    expect(plan.receipts.map(r => r.to)).toEqual(['olive@example.com']);
  });
});
