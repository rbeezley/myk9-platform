import { describe, expect, it } from 'vitest';
import { RUSH_CLEANUP_STATEMENTS, RUSH_SHOW_ID } from './loadEntryRush';
import {
  RUSH_CART_AND_WAITLIST_DELETES,
  RUSH_IMMUTABILITY_TRIGGERS,
  RUSH_PAID_TEARDOWN_GUARD,
  RUSH_PAYMENT_HISTORY_DELETES,
  assertStripeTestKey,
  parseRushSessionIds,
  rushPaidTeardownScript,
  rushSessionAction,
  rushTeardownPreflightScript,
  rushTriggerProblems,
} from './loadEntryRushTeardown';

describe('paid rush teardown script', () => {
  const script = rushPaidTeardownScript();
  const at = (fragment: string) => {
    const index = script.indexOf(fragment);
    expect(index, fragment).toBeGreaterThanOrEqual(0);
    return index;
  };

  it('guards first, lifts only the two immutability triggers, and restores them before cleanup', () => {
    const guard = at('DO $guard$');
    const lifts = RUSH_IMMUTABILITY_TRIGGERS.map(t => at(`DISABLE TRIGGER ${t.trigger};`));
    const restores = RUSH_IMMUTABILITY_TRIGGERS.map(t => at(`ENABLE TRIGGER ${t.trigger};`));
    const firstDelete = at(RUSH_PAYMENT_HISTORY_DELETES[0]);
    const lastHistoryDelete = at(RUSH_PAYMENT_HISTORY_DELETES.at(-1)!);
    expect(guard).toBeLessThan(Math.min(...lifts));
    expect(Math.max(...lifts)).toBeLessThan(firstDelete);
    expect(lastHistoryDelete).toBeLessThan(Math.min(...restores));
    expect(Math.max(...restores)).toBeLessThan(at(RUSH_CART_AND_WAITLIST_DELETES[0]));
    expect(at(RUSH_CART_AND_WAITLIST_DELETES.at(-1)!)).toBeLessThan(at(RUSH_CLEANUP_STATEMENTS[0]));
    expect(script.match(/DISABLE TRIGGER/g)).toHaveLength(2);
    expect(script).not.toMatch(/session_replication_role|DISABLE TRIGGER ALL/);
  });

  it('removes lines before their fulfilments (the lines restrict the delete)', () => {
    expect(at('DELETE FROM public.cart_fulfillment_lines')).toBeLessThan(
      at('DELETE FROM public.cart_fulfillments')
    );
  });

  it('never deletes desk payments: any cash or check payment is a refusal instead', () => {
    expect(script).not.toContain('DELETE FROM public.show_payments');
    expect(RUSH_PAID_TEARDOWN_GUARD).toContain('desk (cash/check) payments');
  });

  it('scopes every payment-history delete to the rush show', () => {
    for (const statement of RUSH_PAYMENT_HISTORY_DELETES) {
      expect(statement).toContain(RUSH_SHOW_ID);
    }
  });

  it('refuses live mode, other exhibitors, refund attempts, refunds and an undrained run', () => {
    for (const refusal of [
      'live-mode Stripe account',
      'not test mode or not a rush exhibitor',
      "a cart on the rush show is not a rush exhibitor''s",
      "an entry on the rush show is not a rush dog''s",
      'a waiting dog on the rush show is not a rush dog',
      "an order is not from a rush exhibitor''s test-mode checkout",
      "a refund request is not from a rush exhibitor''s test-mode checkout",
      'someone attempted a refund',
      'a rush order has a recorded refund',
      'still mid-fulfilment',
      'a fulfilment never completed',
    ]) {
      expect(RUSH_PAID_TEARDOWN_GUARD).toContain(refusal);
    }
    expect(RUSH_PAID_TEARDOWN_GUARD).toContain(`LIKE 'cs\\_test\\_%'`);
  });

  it('treats an unproven (false or NULL) ownership predicate as a refusal', () => {
    expect(RUSH_PAID_TEARDOWN_GUARD).not.toMatch(/NOT IN/);
    expect(RUSH_PAID_TEARDOWN_GUARD.match(/IS NOT TRUE/g)?.length).toBeGreaterThanOrEqual(6);
  });

  it('can run the guard alone, read-only, before any Stripe call', () => {
    const preflight = rushTeardownPreflightScript();
    expect(preflight.startsWith('BEGIN READ ONLY;')).toBe(true);
    expect(preflight).toContain(RUSH_PAID_TEARDOWN_GUARD);
    expect(preflight.trim().endsWith('ROLLBACK;')).toBe(true);
    expect(preflight).not.toMatch(/DELETE|DISABLE TRIGGER/);
  });

  it('never refunds or moves money', () => {
    expect(script).not.toMatch(/refunds\.create|INSERT INTO|stripe_order_refunds\s+SET/i);
  });
});

describe('trigger state after teardown', () => {
  it('passes only when both triggers are present and enabled', () => {
    expect(
      rushTriggerProblems(
        'trg_cart_fulfillment_lines_immutable|O\ntrg_cart_fulfillments_immutable|O\n'
      )
    ).toEqual([]);
    expect(rushTriggerProblems('trg_cart_fulfillment_lines_immutable|D')).toEqual([
      'trg_cart_fulfillment_lines_immutable is not enabled (tgenabled=D)',
      'trg_cart_fulfillments_immutable is missing',
    ]);
  });
});

describe('Stripe side of teardown', () => {
  it('accepts only test-mode session ids', () => {
    expect(parseRushSessionIds('cs_test_a1|true\ncs_test_b2|false\n')).toEqual([
      { id: 'cs_test_a1', fulfilled: true },
      { id: 'cs_test_b2', fulfilled: false },
    ]);
    expect(parseRushSessionIds('')).toEqual([]);
    expect(() => parseRushSessionIds('cs_test_a1|true\ncs_live_b2|true')).toThrow(
      /not Stripe test mode/
    );
    expect(() => parseRushSessionIds('cs_test_a1')).toThrow(/unreadable/);
  });

  it('accepts only a sandbox secret key and never echoes it', () => {
    expect(assertStripeTestKey(' sk_test_abc ')).toBe('sk_test_abc');
    expect(() => assertStripeTestKey(undefined)).toThrow(/required/);
    expect(() => assertStripeTestKey('sk_live_secret')).toThrow(/not a Stripe test-mode/);
    try {
      assertStripeTestKey('sk_live_secret');
    } catch (error) {
      expect(String(error)).not.toContain('secret');
    }
  });

  it('expires only open sessions and refuses live mode or a paid session not yet fulfilled', () => {
    const session = (status: 'open' | 'complete' | 'expired', livemode = false) => ({
      id: 'cs_test_1',
      status,
      livemode,
    });
    expect(rushSessionAction(session('open'), false)).toBe('expire');
    expect(rushSessionAction(session('complete'), true)).toBe('leave');
    expect(rushSessionAction(session('expired'), false)).toBe('leave');
    expect(() => rushSessionAction(session('open', true), false)).toThrow(/live mode/);
    expect(() => rushSessionAction(session('complete'), false)).toThrow(/no fulfilment yet/);
  });
});
