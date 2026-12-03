import { describe, expect, it, vi } from 'vitest';
import {
  decideSubscriptionCheckout,
  PREMIUM_INCLUDED_CODE,
  PREMIUM_INCLUDED_MESSAGE,
  PREMIUM_SWITCH_UNREADABLE_MESSAGE,
  type PremiumSwitchRead,
} from './premiumIncludedGate';

const read = (result: Awaited<ReturnType<PremiumSwitchRead>>): PremiumSwitchRead =>
  vi.fn(async () => result);

describe('decideSubscriptionCheckout (MYK9-2598)', () => {
  it('refuses with the included reason code while the switch is on', async () => {
    const decision = await decideSubscriptionCheckout(
      read({ data: { premium_included: true }, error: null })
    );
    expect(decision).toEqual({
      kind: 'refuse',
      status: 409,
      body: { error: PREMIUM_INCLUDED_MESSAGE, code: PREMIUM_INCLUDED_CODE },
      diagnostic: 'premium_included is on',
    });
  });

  it('allows checkout while the switch is off', async () => {
    const decision = await decideSubscriptionCheckout(
      read({ data: { premium_included: false }, error: null })
    );
    expect(decision).toEqual({ kind: 'allow' });
  });

  it('allows checkout when there is no settings row, as the server helpers read it as off', async () => {
    const decision = await decideSubscriptionCheckout(read({ data: null, error: null }));
    expect(decision).toEqual({ kind: 'allow' });
  });

  it('refuses when the read errors (an undeployed column answers 42703)', async () => {
    const decision = await decideSubscriptionCheckout(
      read({ data: null, error: { code: '42703', message: 'column does not exist' } })
    );
    expect(decision).toMatchObject({
      kind: 'refuse',
      status: 503,
      body: { error: PREMIUM_SWITCH_UNREADABLE_MESSAGE },
    });
    if (decision.kind === 'refuse') expect(decision.body).not.toHaveProperty('code');
  });

  it('refuses when the read throws', async () => {
    const decision = await decideSubscriptionCheckout(() => Promise.reject(new Error('network')));
    expect(decision).toMatchObject({ kind: 'refuse', status: 503 });
  });

  it('refuses when the value is not a boolean, rather than reading it as off', async () => {
    const decision = await decideSubscriptionCheckout(
      read({ data: { premium_included: null }, error: null })
    );
    expect(decision).toMatchObject({ kind: 'refuse', status: 503 });
  });
});
