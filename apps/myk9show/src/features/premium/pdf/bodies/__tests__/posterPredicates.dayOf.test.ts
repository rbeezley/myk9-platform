import { describe, expect, it } from 'vitest';
import { generatedPremium } from '../../../__tests__/fixtures/generatedPremium';
import { isPosterMinimumDataMet } from '../posterPredicates';

// MYK9-2644: a stored day-of fee on a pre-entry-only show is not a fee the poster can print.
describe('isPosterMinimumDataMet day-of fee', () => {
  it('ignores a stored day-of fee when the show takes no day-of entries', () => {
    const premium = generatedPremium();
    premium.trials = [
      {
        name: 'Saturday',
        date: '2026-06-01',
        startTime: null,
        eventNumber: 'E1',
        type: 'Scent Work',
        judges: [{ name: 'Alice Judge', classes: ['Container'] }],
        classes: [{ element: 'Container', level: 'Novice', section: 'A' }],
      },
    ];
    premium.show.preEntryFee = null;
    premium.show.dayOfFee = 35;
    premium.show.acceptsDayOfEntries = false;
    expect(isPosterMinimumDataMet(premium)).toBe(false);
    premium.show.acceptsDayOfEntries = true;
    expect(isPosterMinimumDataMet(premium)).toBe(true);
  });
});
