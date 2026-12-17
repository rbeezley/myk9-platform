import { describe, expect, it } from 'vitest';
import { printedFactsOf } from '../premiumFactsFingerprint';
import { threeDayPremium } from './fixtures/threeDayPremium';

describe('printed facts and venue extras (MYK9-3128)', () => {
  it('leaves venueExtras out when there are none, so an earlier premium keeps its fingerprint', () => {
    const premium = threeDayPremium('monogram', 'AKC');
    delete premium.supplemental.venueInfo;
    expect('venueExtras' in printedFactsOf(premium)).toBe(false);
  });

  it('includes them when there are some, so a changed hospital makes the premium stale', () => {
    const premium = threeDayPremium('monogram', 'AKC');
    expect(printedFactsOf(premium).venueExtras).toBeDefined();
  });
});
