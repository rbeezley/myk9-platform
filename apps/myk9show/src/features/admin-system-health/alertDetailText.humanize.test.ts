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

describe('identifiers in prose', () => {
  const summary = `Stripe charge ch_3Abc123XyZ took $42.50 but order ${UUID} records $40.00. Stripe transfer tr_1Qq77Zz went to acct_1Aa22Bb for $10.00.`;

  it('removes uuids and Stripe ids, keeps every dollar figure, and does not cut before them', () => {
    const text = formatAlertDetail({ summary });
    for (const token of [UUID, 'ch_3Abc123XyZ', 'tr_1Qq77Zz', 'acct_1Aa22Bb']) {
      expect(text).not.toContain(token);
    }
    for (const figure of ['$42.50', '$40.00', '$10.00']) expect(text).toContain(figure);
    expect(text).not.toContain('…');
    expect(text).not.toMatch(/ {2}| [.,]/);
  });

  it('cuts a very long sentence at a word boundary with an ellipsis', () => {
    const text = formatAlertDetail({ message: 'word '.repeat(100) });
    expect(text.endsWith('word…')).toBe(true);
    expect(text.length).toBeLessThanOrEqual(241);
  });

  it('drops a code-wrapped uuid in the html fallback with no empty parentheses or double space', () => {
    const text = formatAlertDetail({
      html: `<p>Payout for the show (show <code>${UUID}</code>) is held.</p><p>Check <code>${UUID}</code> now.</p>`,
    });
    expect(text).toBe('Payout for the show is held. Check now.');
  });

  it('keeps an everyday word that happens to start like an id prefix', () => {
    expect(formatAlertDetail({ message: 'job in_progress for 3 minutes' })).toBe(
      'job in_progress for 3 minutes'
    );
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

  it('puts the minus before the dollar sign', () => {
    expect(formatAlertDetail({ amount_cents: -250 })).toBe('Amount: -$2.50');
    expect(formatAlertDetail({ refundedAmountCents: -250 })).toBe('Refunded amount: -$2.50');
  });
});
