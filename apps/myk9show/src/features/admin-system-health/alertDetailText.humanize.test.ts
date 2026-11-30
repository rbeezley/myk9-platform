import { describe, expect, it } from 'vitest';
import { formatAlertDetail } from './operatorAlertsSelectors';
import { summarizeAlertDetail } from '../admin-overview/triageSelectors';

const UUID = 'dededede-0000-0000-0000-000000000010';

/** The detail each writer really stores (supabase/functions/_shared). */
const unmatchedRefund = {
  paymentIntentId: 'pi_3Abc123',
  chargeId: 'ch_3Abc123',
  refundedAmountCents: 5000,
};
const settlementFailure = {
  refund_request_id: UUID,
  stripe_refund_id: 're_3Abc123',
  reason: 'lost_or_stolen_card',
};
const createRejection = { refund_request_id: UUID, code: 'charge_already_refunded' };
const scaleLimits = {
  counts: { entries: 12000, shows: 80 },
  thresholds: { entries: 10000, shows: 100 },
  crossed: ['entries'],
};
const emailFailure = {
  email_action_type: 'password_reset',
  failure_category: 'hard_bounce',
  recipient_email: 'pat@example.com',
};

describe('generic alert detail wording', () => {
  it('says the refunded amount of an unmatched refund in dollars', () => {
    const text = formatAlertDetail(unmatchedRefund);
    expect(text).toBe('Refunded amount: $50.00');
    expect(text).not.toContain('refundedAmountCents');
  });

  it('says a Stripe failure reason in words', () => {
    const text = formatAlertDetail(settlementFailure);
    expect(text).toBe('Reason: lost or stolen card');
    expect(text).not.toContain('lost_or_stolen_card');
  });

  it('says a rejection code in words', () => {
    expect(formatAlertDetail(createRejection)).toBe('Code: charge already refunded');
  });

  it('shows counts and thresholds as their pairs', () => {
    expect(formatAlertDetail(scaleLimits)).toBe(
      'Limits reached: entries · Counts: entries 12000, shows 80 · Thresholds: entries 10000, shows 100'
    );
  });

  it('words an email failure category without the raw key', () => {
    const text = formatAlertDetail(emailFailure);
    expect(text).toBe('Password reset email · Problem: hard bounce · Sent to pat@example.com');
    expect(text).not.toContain('failure_category');
  });

  it('shows money keys as dollars, booleans as yes or no, and skips ids and deep nesting', () => {
    const text = formatAlertDetail({
      feeCents: 250,
      wasRetried: true,
      is_live: false,
      requestId: 'abc',
      nested: { deeper: { a: 1 } },
      list: [{ a: 1 }],
    });
    expect(text).toBe('Fee: $2.50 · Was retried: yes · Is live: no');
  });

  it('never prints a raw key or a word_word: pattern, and is never empty for real content', () => {
    for (const detail of [
      unmatchedRefund,
      settlementFailure,
      createRejection,
      scaleLimits,
      { some_key: 'value', otherKey: 3 },
    ]) {
      const text = formatAlertDetail(detail);
      expect(text).not.toBe('');
      expect(text).not.toMatch(/[a-z]+_[a-z]+:/);
      expect(text).not.toMatch(/[a-z][A-Z][a-z]*:/);
    }
  });

  it('stays empty when the row holds only ids', () => {
    expect(formatAlertDetail({ payment_intent_id: 'pi_1', eventId: 'evt_1', ids: ['a'] })).toBe('');
  });

  it('reads the same on the dashboard and on System health', () => {
    for (const detail of [unmatchedRefund, settlementFailure, scaleLimits]) {
      expect(summarizeAlertDetail(detail)).toBe(formatAlertDetail(detail));
    }
  });
});

describe('prose the server wrote', () => {
  const stripe = { ref: 'x', amountCents: 4250, state: 'succeeded' };
  const app = { ref: 'order', amountCents: 4000, state: null };
  // The three real shapes from cron-stripe-reconcile/compare.ts.
  const shapes = [
    `Stripe charge ch_3Abc123XyZ took $42.50; order ${UUID} records $40.00.`,
    'Stripe transfer tr_1Qq77Zz went to acct_1Aa22Bb; payout dededede-0000-0000-0000-000000000011 records acct_1Cc33Dd.',
    'Stripe charge ch_3Abc123XyZ took $35.00; refund request rr-1 holds $30.00.',
  ];

  it.each(shapes)('shows %s word for word, ids included, with no stripe/app pairs', summary => {
    expect(formatAlertDetail({ summary, stripe, app })).toBe(summary);
    expect(summarizeAlertDetail({ summary, stripe, app })).toBe(summary);
  });

  it('cuts a very long sentence at a word boundary with an ellipsis', () => {
    const text = formatAlertDetail({ message: 'word '.repeat(100) });
    expect(text.endsWith('word…')).toBe(true);
    expect(text.length).toBeLessThanOrEqual(241);
  });

  it('shows a payout html alert as text, without tags', () => {
    expect(
      formatAlertDetail({ html: `<p>Payout for show <code>${UUID}</code> is held.</p>` })
    ).toBe(`Payout for show ${UUID} is held.`);
  });

  it('shows an email value whole even when it starts like a Stripe prefix', () => {
    expect(formatAlertDetail({ recipient_email: 'acct_dept@club.org' })).toBe(
      'Sent to acct_dept@club.org'
    );
  });

  it('leaves a row of only id keys and id values empty', () => {
    expect(summarizeAlertDetail({ refund_request_id: UUID, note: 'pi_3Abc123' })).toBe(
      'No further detail recorded.'
    );
  });

  it('keeps nested pairs on a row with no prose', () => {
    expect(formatAlertDetail({ counts: { shows: 80 } })).toBe('Counts: shows 80');
  });
});

describe('amounts', () => {
  it('says what the alert records, not an outcome', () => {
    expect(formatAlertDetail({ kind: 'entry_payment_link', amount_cents: 0 })).toContain(
      'Amount: $0.00'
    );
    expect(formatAlertDetail({ kind: 'entry_payment_link', amount_cents: 0 })).not.toContain(
      'owed back'
    );
  });

  it('formats a string amount under a cents key as dollars', () => {
    expect(formatAlertDetail({ amount_cents: '3500' })).toBe('Amount: $35.00');
    expect(formatAlertDetail({ refundedAmountCents: '-250' })).toBe('Refunded amount: -$2.50');
  });

  it('puts the minus before the dollar sign', () => {
    expect(formatAlertDetail({ amount_cents: -250 })).toBe('Amount: -$2.50');
    expect(formatAlertDetail({ refundedAmountCents: -250 })).toBe('Refunded amount: -$2.50');
  });
});
