import { describe, it, expect } from 'vitest';
import { buildEntryBlankProps } from '../buildEntryBlankProps';

const SHOW = {
  name: 'Spring Scent Work Trial 2026',
  start_date: '2026-06-12',
  end_date: '2026-06-14',
  pre_entry_fee: 25,
  day_of_show_fee: 28,
};
const TRIALS = [{ id: 'trial-1', date: '2026-06-12', display_order: 1, registry_id: 'AKC' }];
const CLASSES = [{ id: 'cls-1', trial_id: 'trial-1', element: 'Container', entry_fee: 25 }];
const JUDGES = [{ trial_id: 'trial-1', judgeName: 'C. Beagles' }];
const CLUB = { name: 'Bexar County Kennel Club' };
const SECRETARY = {};

// ─── MYK9-3386: the printed fee is the one checkout charges ─────────────────────

describe('buildEntryBlankProps — entry fee (MYK9-3386)', () => {
  const entryFee = (show: object, classes: object[] = CLASSES) =>
    buildEntryBlankProps({
      show: { ...SHOW, ...show },
      trials: TRIALS,
      classes: classes as typeof CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
    }).fees.entryFee;

  const BY_DATE = '$25.00 or $28.00 per class by entry date, see the premium list';

  it('states one per-class fee, with no discount for further entries', () => {
    expect(entryFee({ day_of_show_fee: null })).toBe('$25.00 per class');
    expect(entryFee({ day_of_show_fee: 0 })).toBe('$25.00 per class');
    expect(entryFee({ day_of_show_fee: 25 })).toBe('$25.00 per class');
  });

  // When the second price starts is checkout's clock rule; the blank never restates it.
  it('names both prices checkout can charge', () => {
    expect(entryFee({})).toBe(BY_DATE);
    expect(entryFee({ entry_close_date: '2026-06-12' })).toBe(BY_DATE);
    expect(entryFee({}, [{ ...CLASSES[0], entry_fee: 0 }])).toBe(BY_DATE);
  });

  it('keeps a class fee when the day-of fee is lower, as checkout does', () => {
    expect(entryFee({ day_of_show_fee: 20 })).toBe('$25.00 per class');
    expect(entryFee({ day_of_show_fee: 20 }, [])).toBe(
      '$25.00 or $20.00 per class by entry date, see the premium list'
    );
  });

  it('does not invent a fee the show has not set', () => {
    expect(entryFee({ pre_entry_fee: null, day_of_show_fee: null }, [])).toBe(
      'ask the trial secretary'
    );
  });

  it('points to the premium list when classes are priced differently', () => {
    expect(
      entryFee({}, [
        { ...CLASSES[0], entry_fee: 40 },
        { ...CLASSES[0], id: 'cls-2' },
      ])
    ).toBe('varies by class, see the premium list');
  });
});
