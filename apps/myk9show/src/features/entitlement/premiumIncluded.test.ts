import { describe, expect, it } from 'vitest';
import { isPremiumIncludedKnownOff, showsPaidSurfaces } from './premiumIncluded';

// MYK9-2598: the one client rule. Paid surfaces show only when the switch is
// known to be off, or the account has a confirmed paid subscription.

describe('isPremiumIncludedKnownOff', () => {
  it('is true only for a read that said off', () => {
    expect(isPremiumIncludedKnownOff(false)).toBe(true);
    expect(isPremiumIncludedKnownOff(true)).toBe(false);
    expect(isPremiumIncludedKnownOff(null)).toBe(false);
    expect(isPremiumIncludedKnownOff(undefined)).toBe(false);
  });
});

describe('showsPaidSurfaces', () => {
  it.each([
    { premiumIncluded: false, hasPaidSubscription: false, shows: true },
    { premiumIncluded: true, hasPaidSubscription: false, shows: false },
    { premiumIncluded: null, hasPaidSubscription: false, shows: false },
    { premiumIncluded: true, hasPaidSubscription: true, shows: true },
    { premiumIncluded: null, hasPaidSubscription: true, shows: true },
  ])(
    'switch $premiumIncluded, paid $hasPaidSubscription: $shows',
    ({ premiumIncluded, hasPaidSubscription, shows }) => {
      expect(showsPaidSurfaces({ premiumIncluded, hasPaidSubscription })).toBe(shows);
    }
  );
});
