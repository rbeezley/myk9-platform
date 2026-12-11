import { describe, it, expect } from 'vitest';
import { buildEntryPaymentLinkSession } from './entryPaymentLink';
import { MAX_ENTRIES_PER_PAYMENT_LINK } from './entryIdsMetadata';

const baseEntries = [
  {
    entryId: 'e1',
    authoritativeFeeCents: 3000,
    dogName: 'Rex',
    className: 'Novice A',
    showName: 'Spring Trial',
  },
  {
    entryId: 'e2',
    authoritativeFeeCents: 3000,
    dogName: 'Bella',
    className: 'Open B',
    showName: 'Spring Trial',
  },
];

const base = {
  entries: baseEntries,
  platformFeeRates: { percent: 7, flatCents: 0, minCents: 0 },
  successUrl: 'https://myk9show.com/pay/success',
  cancelUrl: 'https://myk9show.com/pay/cancel',
  expiresAtEpoch: 1_900_000_000,
};

describe('buildEntryPaymentLinkSession', () => {
  it('tags the session as an entry_payment_request carrying the entry ids (a trace in Stripe; the webhook reads the link row)', () => {
    const s = buildEntryPaymentLinkSession(base);
    expect(s.mode).toBe('payment');
    expect(s.metadata.type).toBe('entry_payment_request');
    expect(JSON.parse(s.metadata.entry_ids)).toEqual(['e1', 'e2']);
    // payment_intent_data carries the same tag so refund/charge events can be traced
    expect(s.payment_intent_data.metadata.type).toBe('entry_payment_request');
    expect(JSON.parse(s.payment_intent_data.metadata.entry_ids)).toEqual(['e1', 'e2']);
    expect(s.payment_intent_data.statement_descriptor_suffix).toBe('SPRING');
    expect(s.payment_intent_data.statement_descriptor_suffix).toHaveLength(6);
  });

  it('prices each entry from its authoritative fee, never a client value', () => {
    const s = buildEntryPaymentLinkSession(base);
    expect(s.line_items[0].price_data.unit_amount).toBe(3000);
    expect(s.line_items[1].price_data.unit_amount).toBe(3000);
    expect(s.line_items[0].price_data.product_data.name).toBe('Rex - Novice A');
  });

  it('stamps each entry product with its entry id so refund math does not depend on array order', () => {
    const s = buildEntryPaymentLinkSession(base);
    expect(s.line_items[0].price_data.product_data.metadata).toEqual({
      type: 'entry',
      entry_id: 'e1',
    });
    expect(s.line_items[1].price_data.product_data.metadata).toEqual({
      type: 'entry',
      entry_id: 'e2',
    });
  });

  it('adds the platform fee ON TOP as its own line item (fee-on-top — the exhibitor pays it)', () => {
    const s = buildEntryPaymentLinkSession(base);
    expect(s.line_items).toHaveLength(3); // 2 entries + 1 platform fee
    const fee = s.line_items[s.line_items.length - 1];
    expect(fee.price_data.product_data.name).toBe('Service fee');
    // MYK9-229: the line must not describe the WHOLE fee as processing.
    expect(fee.price_data.product_data.description).toBe('Card processing and myK9Show');
    expect(fee.price_data.unit_amount).toBe(420); // 7% of 6000
    expect(fee.price_data.product_data.metadata).toEqual({ type: 'platform_fee' });
    // stamp the rates so the webhook validates against the exact charged rates
    expect(s.metadata.platform_fee_percent).toBe('7');
    expect(s.metadata.platform_fee_flat_cents).toBe('0');
    expect(s.metadata.platform_fee_min_cents).toBe('0');
  });

  it('omits the platform-fee line item when every fee component is 0', () => {
    const s = buildEntryPaymentLinkSession({
      ...base,
      platformFeeRates: { percent: 0, flatCents: 0, minCents: 0 },
    });
    expect(s.line_items).toHaveLength(2);
  });

  it('folds the flat component and the floor into the SINGLE service-fee line', () => {
    // One line, not three: the exhibitor is shown a platform fee, not an
    // itemised breakdown of how the platform priced it (MYK9-197 decision).
    const s = buildEntryPaymentLinkSession({
      ...base,
      platformFeeRates: { percent: 7, flatCents: 30, minCents: 0 },
    });
    expect(s.line_items).toHaveLength(3); // 2 entries + 1 platform fee
    const fee = s.line_items[s.line_items.length - 1];
    expect(fee.price_data.product_data.name).toBe('Service fee');
    expect(fee.price_data.unit_amount).toBe(450); // 7% of 6000, plus 30¢ once
    expect(s.metadata.platform_fee_flat_cents).toBe('30');
  });

  it('still charges the flat component when the percent is 0', () => {
    const s = buildEntryPaymentLinkSession({
      ...base,
      platformFeeRates: { percent: 0, flatCents: 30, minCents: 0 },
    });
    expect(s.line_items).toHaveLength(3);
    expect(s.line_items[2].price_data.unit_amount).toBe(30);
  });

  it('leaves payment-method selection to Stripe dynamic payment methods', () => {
    const s = buildEntryPaymentLinkSession(base);
    expect(s).not.toHaveProperty('payment_method_types');
  });

  it('carries NO connected-account params — charges land in the platform account (hold-and-transfer)', () => {
    const s = buildEntryPaymentLinkSession(base) as unknown as Record<string, unknown>;
    expect(s.on_behalf_of).toBeUndefined();
    expect(s.transfer_data).toBeUndefined();
    expect(s.application_fee_amount).toBeUndefined();
    expect(s.payment_intent_data).not.toHaveProperty('application_fee_amount');
  });

  it('passes through redirect urls and the expiry clamp', () => {
    const s = buildEntryPaymentLinkSession(base);
    expect(s.success_url).toBe(base.successUrl);
    expect(s.cancel_url).toBe(base.cancelUrl);
    expect(s.expires_at).toBe(base.expiresAtEpoch);
  });

  it("builds a link for 13 entries with every metadata value inside Stripe's 500 (MYK9-2939)", () => {
    const entries = Array.from({ length: 13 }, (_, i) => ({
      ...baseEntries[0],
      entryId: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    }));
    const s = buildEntryPaymentLinkSession({ ...base, entries });
    for (const metadata of [s.metadata, s.payment_intent_data.metadata]) {
      for (const value of Object.values(metadata)) {
        expect(String(value).length).toBeLessThanOrEqual(500);
      }
      expect(metadata.entry_ids_parts).toBe('2');
    }
    expect(s.line_items).toHaveLength(14);
  });

  it('refuses more entries than Stripe Checkout takes as line items', () => {
    const entries = Array.from({ length: MAX_ENTRIES_PER_PAYMENT_LINK + 1 }, (_, i) => ({
      ...baseEntries[0],
      entryId: `e${i}`,
    }));
    expect(() => buildEntryPaymentLinkSession({ ...base, entries })).toThrow(/one link takes 99/);
  });

  it('throws rather than create an empty (chargeless) session', () => {
    expect(() => buildEntryPaymentLinkSession({ ...base, entries: [] })).toThrow();
  });

  it('shows the withdrawal policy to the payer via custom_text when provided', () => {
    const s = buildEntryPaymentLinkSession({
      ...base,
      withdrawalPolicyText: 'Full refund until June 1, 2026. Service fees are non-refundable.',
    });
    expect(s.custom_text?.submit.message).toBe(
      'Full refund until June 1, 2026. Service fees are non-refundable.'
    );
  });

  it('omits custom_text when no disclosure is supplied (or it is blank)', () => {
    expect(buildEntryPaymentLinkSession(base).custom_text).toBeUndefined();
    expect(
      buildEntryPaymentLinkSession({ ...base, withdrawalPolicyText: '   ' }).custom_text
    ).toBeUndefined();
  });

  it('sends a 1200-character policy whole', () => {
    const s = buildEntryPaymentLinkSession({ ...base, withdrawalPolicyText: 'x'.repeat(1200) });
    expect(s.custom_text?.submit.message).toBe('x'.repeat(1200));
  });

  it('MYK9-1976: never cuts a longer policy; it refuses to build the session', () => {
    expect(() =>
      buildEntryPaymentLinkSession({ ...base, withdrawalPolicyText: 'x'.repeat(1201) })
    ).toThrow(/Stripe allows 1200/);
  });

  it('MYK9-2681: names the waitlist claimant as the Stripe customer, so Checkout fills in their email', () => {
    expect(buildEntryPaymentLinkSession({ ...base, customerId: 'cus_claimant' }).customer).toBe(
      'cus_claimant'
    );
  });

  it('names no customer on a link with no known payer', () => {
    expect('customer' in buildEntryPaymentLinkSession(base)).toBe(false);
  });

  it("MYK9-2681: a secretary's claim link is a guest Checkout carrying the claimant only in metadata", () => {
    const s = buildEntryPaymentLinkSession({ ...base, claimantCustomerRowId: 'sc-claimant' });
    expect('customer' in s).toBe(false);
    expect('customer_email' in s).toBe(false);
    expect(s.metadata.claimant_customer_row_id).toBe('sc-claimant');
    expect('claimant_customer_row_id' in s.payment_intent_data.metadata).toBe(false);
  });

  it('carries no claimant metadata on a link with no claimant', () => {
    expect('claimant_customer_row_id' in buildEntryPaymentLinkSession(base).metadata).toBe(false);
  });
});
