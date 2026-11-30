import { describe, expect, it } from 'vitest';
import {
  formatAlertDetail,
  groupOperatorAlerts,
  parseOperatorAlert,
  severityToBadgeVariant,
  summarizeAlerts,
  unresolvedAlerts,
} from './operatorAlertsSelectors';
import type { OperatorAlert, OperatorAlertRow } from './operatorAlertsTypes';

function row(overrides: Partial<OperatorAlertRow> = {}): OperatorAlertRow {
  return {
    id: 'alert-1',
    created_at: '2026-07-09T12:00:00Z',
    source: 'stripe-webhook',
    severity: 'warn',
    title: 'Unmatched refund for payment intent pi_123 — no order found',
    detail: { paymentIntentId: 'pi_123', chargeId: 'ch_456', refundedAmountCents: 5000 },
    dedupe_key: 'evt_789',
    resolved_at: null,
    resolved_by: null,
    ...overrides,
  };
}

describe('parseOperatorAlert', () => {
  it('normalizes a well-formed row', () => {
    const alert = parseOperatorAlert(row());
    expect(alert).toEqual({
      id: 'alert-1',
      createdAt: '2026-07-09T12:00:00Z',
      source: 'stripe-webhook',
      severity: 'warn',
      title: 'Unmatched refund for payment intent pi_123 — no order found',
      detail: { paymentIntentId: 'pi_123', chargeId: 'ch_456', refundedAmountCents: 5000 },
      dedupeKey: 'evt_789',
      resolvedAt: null,
      resolvedBy: null,
    });
  });

  it('falls back an unrecognized severity to error rather than crashing', () => {
    const alert = parseOperatorAlert(row({ severity: 'critical' }));
    expect(alert.severity).toBe('error');
  });

  it('normalizes a non-object detail to null', () => {
    expect(parseOperatorAlert(row({ detail: 'not an object' })).detail).toBeNull();
    expect(parseOperatorAlert(row({ detail: null })).detail).toBeNull();
  });

  it('carries resolved fields through when set', () => {
    const alert = parseOperatorAlert(
      row({ resolved_at: '2026-07-09T13:00:00Z', resolved_by: 'user-1' })
    );
    expect(alert.resolvedAt).toBe('2026-07-09T13:00:00Z');
    expect(alert.resolvedBy).toBe('user-1');
  });
});

describe('severityToBadgeVariant', () => {
  it('maps error to the error variant', () => {
    expect(severityToBadgeVariant('error')).toBe('error');
  });
  it('maps warn to the warning variant', () => {
    expect(severityToBadgeVariant('warn')).toBe('warning');
  });
  it('maps info to a neutral variant', () => {
    expect(severityToBadgeVariant('info')).toBe('muted');
  });
});

describe('formatAlertDetail', () => {
  // The live open alert (source stripe-webhook, 2026-11-29), keys and all.
  const liveRefundDetail = {
    amount_cents: 3500,
    checkout_session_id: 'cs_live_1',
    html: '<p>$35.00 USD is owed on payment intent <code>pi_live_1</code> (session <code>cs_live_1</code>, reason <code>partial_invalid_entries</code>).</p>',
    kind: 'entry_payment_link',
    payment_intent_id: 'pi_live_1',
    refund_request_id: 'rr-1',
  };

  it('says what happened in plain words, with dollars from cents', () => {
    expect(formatAlertDetail(liveRefundDetail)).toBe(
      'Payment-link entries that could not be honored · Amount: $35.00'
    );
  });

  it('prints no raw field name, code, id or markup for the live row', () => {
    const text = formatAlertDetail(liveRefundDetail);
    for (const raw of [
      'kind:',
      'amount_cents',
      'entry_payment_link',
      'full_make_whole',
      'pi_live_1',
      'cs_live_1',
      'rr-1',
      '<',
      '3500',
    ]) {
      expect(text).not.toContain(raw);
    }
  });

  it('turns a known refund reason into its sentence and never the code', () => {
    const text = formatAlertDetail({
      kind: 'cart_overflow',
      amount_cents: 1250,
      reason: 'no_cart',
    });
    expect(text).toBe(
      'Paid cart lines the classes could not take · Amount: $12.50 · Paid, but the cart was not on record, so no entries were made.'
    );
  });

  it('words an unknown reason, kind or key instead of printing its raw name', () => {
    expect(formatAlertDetail({ reason: 'brand_new_reason', kind: 'brand_new_kind' })).toBe(
      'Reason: brand new reason · Kind: brand new kind'
    );
    expect(formatAlertDetail({ somethingNew: 'abc', other_key: 4 })).toBe(
      'Something new: abc · Other key: 4'
    );
  });

  it('shows only ids-free facts and never an id-only line', () => {
    expect(
      formatAlertDetail({
        payment_intent_id: 'pi_1',
        checkout_session_id: 'cs_1',
        refund_request_id: 'rr-1',
      })
    ).toBe('');
  });

  it('returns an empty string for null or empty detail', () => {
    expect(formatAlertDetail(null)).toBe('');
    expect(formatAlertDetail({})).toBe('');
  });

  it('says an amount plainly when the alert is not a refund', () => {
    expect(formatAlertDetail({ amount_cents: 500 })).toBe('Amount: $5.00');
  });

  it('counts the lines an alert names instead of printing their ids', () => {
    expect(
      formatAlertDetail({
        missing_class_ids: ['a', 'b'],
        invalid_entry_ids: ['e1'],
        denied_cart_item_ids: ['c1'],
      })
    ).toBe('2 classes are not in this show · 1 entry could not be honored · 1 cart line denied');
  });

  it('words the email alert fields', () => {
    expect(
      formatAlertDetail({
        email_action_type: 'password_reset',
        failure_category: 'rate_limited',
        recipient_email: 'a***@example.com',
        error: 'Too many requests',
        resend_message_id: 'msg_1',
      })
    ).toBe(
      'Password reset email · Problem: rate limited · Sent to a***@example.com · Too many requests'
    );
  });

  // A key whose value IS the message needs no "html:" label in front of it.
  it('uses the html sentence only when nothing else said anything, without markup', () => {
    expect(
      formatAlertDetail({ html: '<p>Auto-refund <code>re_3U5z1FAIej</code> issued.</p>' })
    ).toBe('Auto-refund re_3U5z1FAIej issued.');
  });

  it('truncates a long message with an ellipsis', () => {
    expect(formatAlertDetail({ message: 'x'.repeat(300) })).toBe(`${'x'.repeat(240)}…`);
  });

  it('leaves comparison prose alone; only tag-shaped text is stripped', () => {
    expect(formatAlertDetail({ message: 'cpu < 80 and mem > 90' })).toBe('cpu < 80 and mem > 90');
  });
});

describe('unresolvedAlerts and summarizeAlerts', () => {
  const alert = (id: string, over: Partial<OperatorAlert> = {}): OperatorAlert => ({
    id,
    createdAt: '2026-11-01T00:00:00Z',
    source: 's',
    severity: 'error',
    title: 't',
    detail: null,
    dedupeKey: null,
    resolvedAt: null,
    resolvedBy: null,
    ...over,
  });

  it('leaves out a resolved alert', () => {
    const list = [alert('a'), alert('b', { resolvedAt: '2026-11-02T00:00:00Z' })];
    expect(unresolvedAlerts(list).map(a => a.id)).toEqual(['a']);
  });

  it('starts the summary from the same list, so a resolved alert is never counted', () => {
    const list = [
      alert('a'),
      alert('b', { severity: 'warn' }),
      alert('c', { resolvedAt: '2026-11-02T00:00:00Z' }),
    ];
    expect(summarizeAlerts(list)).toEqual({ unresolved: 2, needingReview: 1 });
  });
});

describe('groupOperatorAlerts', () => {
  const at = (iso: string, over: Partial<OperatorAlert> = {}): OperatorAlert => ({
    id: `id-${iso}`,
    createdAt: iso,
    source: 'stripe-webhook',
    severity: 'error',
    title: 'Cart overflow charge auto-refunded',
    detail: null,
    dedupeKey: null,
    resolvedAt: null,
    resolvedBy: null,
    ...over,
  });

  it('collapses repeats of the same source, severity and title', () => {
    const groups = groupOperatorAlerts([
      at('2026-08-19T03:00:00Z'),
      at('2026-08-19T02:00:00Z'),
      at('2026-08-19T01:00:00Z', { title: 'Paid cart had overflow lines' }),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0].alerts).toHaveLength(2);
    expect(groups[0].title).toBe('Cart overflow charge auto-refunded');
    expect(groups[1].alerts).toHaveLength(1);
  });

  // dedupe_key embeds the refund/session id, so it identifies ONE event and can
  // never be the grouping key — grouping on it yields N groups of 1.
  it('groups across differing dedupe keys', () => {
    const groups = groupOperatorAlerts([
      at('2026-08-19T03:00:00Z', { dedupeKey: 'cart-overflow-refund-issued-re_A' }),
      at('2026-08-19T02:00:00Z', { dedupeKey: 'cart-overflow-refund-issued-re_B' }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].alerts).toHaveLength(2);
  });

  it('keeps a different severity or source in its own group', () => {
    const groups = groupOperatorAlerts([
      at('2026-08-19T03:00:00Z'),
      at('2026-08-19T02:00:00Z', { severity: 'warn' }),
      at('2026-08-19T01:00:00Z', { source: 'payout-cron' }),
    ]);

    expect(groups).toHaveLength(3);
  });

  it('carries the newest and oldest timestamps of its members', () => {
    const groups = groupOperatorAlerts([
      at('2026-08-19T03:00:00Z'),
      at('2026-08-19T01:00:00Z'),
      at('2026-08-19T02:00:00Z'),
    ]);

    expect(groups[0].newestAt).toBe('2026-08-19T03:00:00Z');
    expect(groups[0].oldestAt).toBe('2026-08-19T01:00:00Z');
  });

  it('preserves the newest-first order the query returned', () => {
    const groups = groupOperatorAlerts([
      at('2026-08-19T01:00:00Z', { title: 'Older type' }),
      at('2026-08-19T05:00:00Z', { title: 'Newer type' }),
    ]);

    expect(groups.map(g => g.title)).toEqual(['Older type', 'Newer type']);
  });

  it('returns an empty list for no alerts', () => {
    expect(groupOperatorAlerts([])).toEqual([]);
  });
});
