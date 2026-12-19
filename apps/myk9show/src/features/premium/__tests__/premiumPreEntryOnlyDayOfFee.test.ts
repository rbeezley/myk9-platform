import { describe, it, expect } from 'vitest';
import type { GeneratedPremium } from '@/types/premium-types';
import { generatedPremium } from './fixtures/generatedPremium';
import { buildPremiumFacts } from '../premiumFacts';
import { entryFeeLine, akcEntryFormTrials } from '../akcEntryFormFill';
import { isPosterMinimumDataMet } from '../pdf/bodies/posterPredicates';

// MYK9-3183: a pre-entry-only show can still carry a stored day-of fee; no style prints it.
function premium(accepts: boolean | null | undefined) {
  const p = generatedPremium();
  p.show.preEntryFee = 35;
  p.show.dayOfFee = 35;
  p.show.acceptsDayOfEntries = accepts;
  return p;
}

describe('day-of fee on a pre-entry-only premium (MYK9-3183)', () => {
  it('drops the day-of fee from the facts every style reads', () => {
    const { fees } = buildPremiumFacts(premium(false));
    expect(fees.dayOf).toBeNull();
    expect(fees.preEntry).toBe(35);
    expect(fees.hasAny).toBe(true);
  });

  it('drops it from the AKC entry form fee line', () => {
    const p = premium(false);
    const line = entryFeeLine(p, akcEntryFormTrials(p));
    expect(line).toBe('Entry fee per class: $35 pre-entry');
  });

  it('keeps it when day-of entries are accepted', () => {
    const p = premium(true);
    expect(buildPremiumFacts(p).fees.dayOf).toBe(35);
    expect(entryFeeLine(p, akcEntryFormTrials(p))).toContain('$35 day-of');
  });

  it('keeps it on a premium generated before the setting existed', () => {
    expect(buildPremiumFacts(premium(null)).fees.dayOf).toBe(35);
    expect(buildPremiumFacts(premium(undefined)).fees.dayOf).toBe(35);
  });

  it('poster minimum data does not count a hidden day-of fee', () => {
    const p = premium(false);
    p.trials = [
      { name: 'T1', judges: [{ name: 'J' }], classes: [] },
    ] as unknown as GeneratedPremium['trials'];
    p.show.preEntryFee = 0;
    expect(isPosterMinimumDataMet(p)).toBe(false);
    p.show.acceptsDayOfEntries = true;
    expect(isPosterMinimumDataMet(p)).toBe(true);
  });
});
