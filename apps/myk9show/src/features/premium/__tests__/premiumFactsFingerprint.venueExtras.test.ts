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

  it('prints a place to eat under its own heading, so adding one makes the premium stale (MYK9-3483)', () => {
    const premium = threeDayPremium('monogram', 'AKC');
    premium.supplemental.venueInfo = {
      emergencyLine: null,
      hospitals: [],
      campgrounds: [],
      restaurants: [{ name: 'Corner Diner', address: '2 Main', phone: '' }],
      directions: null,
    };
    expect(printedFactsOf(premium).venueExtras).toEqual([
      { title: 'Places to Eat', entries: [{ name: 'Corner Diner', detail: '2 Main' }] },
    ]);
  });

  it('leaves judgeGrid out of a trial that has none, so an earlier premium keeps its fingerprint (MYK9-3129)', () => {
    const premium = threeDayPremium('monogram', 'AKC');
    premium.trials = premium.trials.map(trial => ({ ...trial, judges: trial.judges.slice(0, 1) }));
    const trials = printedFactsOf(premium).trials as Array<Record<string, unknown>>;
    expect(trials.every(trial => !('judgeGrid' in trial))).toBe(true);
    expect(
      (
        printedFactsOf(threeDayPremium('monogram', 'AKC')).trials as Array<Record<string, unknown>>
      ).every(trial => 'judgeGrid' in trial)
    ).toBe(true);
  });
});
