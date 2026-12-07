import { describe, expect, it } from 'vitest';
import { resolveEntitlement } from './resolveEntitlement';
import type { OwnEntitlementContext } from '@/services/database/entitlement/types';

// MYK9-2598: the `premium_included` switch adds the 'included' source. Order:
// active paid subscription, then active grant, then included, then expired/free.

const EVALUATED_AT = '2026-12-03T12:00:00.000Z';
const MAX_STALE_MS = 5 * 60 * 1000;

function baseContext(overrides: Partial<OwnEntitlementContext> = {}): OwnEntitlementContext {
  return {
    evaluated_at: EVALUATED_AT,
    paid_tier: null,
    paid_expires_at: null,
    grant_type: null,
    grant_status: null,
    grant_starts_at: null,
    grant_ends_at: null,
    scored_show_count: 2,
    ...overrides,
  };
}

const INCLUDED = { maxStaleMs: MAX_STALE_MS, premiumIncluded: true };

describe('resolveEntitlement with the premium_included switch', () => {
  it('included alone: Premium, active, no end date, no billing', () => {
    const result = resolveEntitlement(baseContext(), INCLUDED);

    expect(result).toEqual({
      tier: 'premium',
      status: 'active',
      source: 'included',
      endsAt: null,
      canManageBilling: false,
      evaluatedAt: EVALUATED_AT,
      trustedUntil: '2026-12-03T12:05:00.000Z',
      analyticsTrial: { status: 'unavailable', scoredShowCount: 2, showLimit: 3 },
      foundingGrant: null,
    });
  });

  it('included with an active paid subscription resolves to paid', () => {
    const result = resolveEntitlement(
      baseContext({ paid_tier: 'premium', paid_expires_at: '2027-01-03T12:00:00.000Z' }),
      INCLUDED
    );

    expect(result).toMatchObject({ source: 'paid', canManageBilling: true });
  });

  it('included with an active grant resolves to the grant', () => {
    const result = resolveEntitlement(
      baseContext({
        grant_type: 'complimentary',
        grant_status: 'active',
        grant_ends_at: '2027-01-01T00:00:00.000Z',
      }),
      INCLUDED
    );

    expect(result).toMatchObject({ source: 'complimentary', endsAt: '2027-01-01T00:00:00.000Z' });
  });

  it('included with an expired grant resolves to included, not expired', () => {
    const result = resolveEntitlement(
      baseContext({
        grant_type: 'founding',
        grant_status: 'expired',
        grant_ends_at: '2026-11-01T00:00:00.000Z',
      }),
      INCLUDED
    );

    expect(result).toMatchObject({ tier: 'premium', status: 'active', source: 'included' });
  });

  it('switch off: an expired grant still resolves to expired (paid mode unchanged)', () => {
    const result = resolveEntitlement(
      baseContext({
        grant_type: 'founding',
        grant_status: 'expired',
        grant_ends_at: '2026-11-01T00:00:00.000Z',
      }),
      { maxStaleMs: MAX_STALE_MS, premiumIncluded: false }
    );

    expect(result).toMatchObject({ tier: 'free', status: 'expired', source: 'none' });
  });
});
