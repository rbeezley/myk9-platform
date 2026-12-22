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

  it('states one per-class fee, with no discount for further entries', () => {
    expect(entryFee({ day_of_show_fee: null })).toBe('$25.00 per class');
    expect(entryFee({ day_of_show_fee: 0 })).toBe('$25.00 per class');
    expect(entryFee({ day_of_show_fee: 25 })).toBe('$25.00 per class');
  });

  it('states the day-of price checkout charges once entries close', () => {
    expect(entryFee({ entry_close_date: '2026-06-03' })).toBe(
      '$25.00 per class, $28.00 after entries close'
    );
    expect(entryFee({})).toBe('$25.00 per class, $28.00 from the first day of the show');
  });

  it('states the later price when the show has an early-entry discount date', () => {
    expect(entryFee({ early_discount_ends_on: '2026-05-10' })).toBe(
      '$25.00 per class through May 10, then $28.00'
    );
  });

  it('does not invent a fee the show has not set', () => {
    expect(entryFee({ pre_entry_fee: null }, [])).toBe('ask the trial secretary');
  });

  it('points to the premium list when a class has its own fee', () => {
    expect(entryFee({}, [{ ...CLASSES[0], entry_fee: 40 }])).toBe(
      'varies by class, see the premium list'
    );
  });
});
