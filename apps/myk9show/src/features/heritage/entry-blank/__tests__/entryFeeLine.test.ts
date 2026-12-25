import { getShowEntryFee } from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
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
    }).fees.entryFees.join(' | ');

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

  it('names the day-of price when it is the only one checkout can charge', () => {
    expect(entryFee({ pre_entry_fee: null }, [])).toBe('$28.00 per class');
    expect(entryFee({ pre_entry_fee: 0 }, [])).toBe('$28.00 per class');
  });

  // Every fee setup: the line names exactly the positive prices checkout can charge.
  it('matches checkout for every combination of fees', () => {
    for (const pre of [null, 0, 25]) {
      for (const day of [null, 0, 20, 28]) {
        for (const own of [undefined, 25, 40]) {
          const show = {
            preEntryFee: pre?.toString() ?? '',
            dayOfShowFee: day?.toString(),
            startDate: '2026-06-13',
          };
          const charged = [false, true]
            .map(late => getShowEntryFee(show, own, late))
            .filter(price => price > 0);
          const line = entryFee({ pre_entry_fee: pre, day_of_show_fee: day }, [
            { ...CLASSES[0], entry_fee: own ?? null },
          ]);
          const named = [...line.matchAll(/\$(\d+)\.00/g)].map(match => Number(match[1]));
          expect(named, `pre ${pre}, day ${day}, class ${own}`).toEqual([...new Set(charged)]);
        }
      }
    }
  });

  it('does not invent a fee the show has not set', () => {
    expect(entryFee({ pre_entry_fee: null, day_of_show_fee: null }, [])).toBe(
      'ask the trial secretary'
    );
  });

  // MYK9-3496: one counted line per price, named by the classes it buys.
  const cls = (id: string, level: string, element: string, fee: number) => ({
    id,
    trial_id: 'trial-1',
    level,
    element,
    entry_fee: fee,
  });

  it('gives each price its own line, naming whole levels', () => {
    expect(
      entryFee({ day_of_show_fee: null }, [
        cls('a', 'Novice', 'Container', 25),
        cls('b', 'Novice', 'Interior', 25),
        cls('c', 'Master', 'Container', 40),
        cls('d', 'Master', 'Interior', 40),
      ])
    ).toBe('$25.00 per class (Novice) | $40.00 per class (Master)');
  });

  it('names the elements when a price covers only part of a level', () => {
    expect(
      entryFee({ day_of_show_fee: null }, [
        cls('a', 'Novice', 'Container', 25),
        cls('b', 'Novice', 'Interior', 40),
      ])
    ).toBe('$25.00 per class (Novice Container) | $40.00 per class (Novice Interior)');
  });

  it('points to the premium list when one class name has two prices', () => {
    expect(
      entryFee({}, [
        { ...CLASSES[0], entry_fee: 40 },
        { ...CLASSES[0], id: 'cls-2' },
      ])
    ).toBe('varies by class, see the premium list');
  });

  // A whole-level line beside a one-class line would price that class twice.
  it('points to the premium list when a level name would hide a second price', () => {
    expect(
      entryFee({ day_of_show_fee: null }, [
        cls('a', 'Novice', 'Container', 25),
        cls('b', 'Novice', 'Interior', 25),
        { ...cls('c', 'Novice', 'Container', 40), trial_id: 'trial-2' },
      ])
    ).toBe('varies by class, see the premium list');
  });

  it('leaves a "-" section out of a class name', () => {
    expect(
      entryFee({ day_of_show_fee: null }, [
        { ...cls('a', 'Master', 'Interior', 25), section: '-' },
        { ...cls('b', 'Master', 'Buried', 40), section: '-' },
      ])
    ).toBe('$25.00 per class (Master Interior) | $40.00 per class (Master Buried)');
  });

  it('points to the premium list rather than print more than four prices', () => {
    const classes = ['A', 'B', 'C', 'D', 'E'].map((level, i) =>
      cls(level, level, 'Buried', 20 + i)
    );
    expect(entryFee({ day_of_show_fee: null }, classes)).toBe(
      'varies by class, see the premium list'
    );
  });
});

describe('buildEntryBlankProps — closing time (MYK9-3496)', () => {
  const closeDate = (show: object) =>
    buildEntryBlankProps({
      show: { ...SHOW, entry_close_date: '2027-02-07T00:00:00+00:00', ...show },
      trials: [{ ...TRIALS[0]!, timezone: 'America/New_York' }],
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
    }).closeDate;

  it("prints the time in the show's entry-window zone", () => {
    expect(
      closeDate({ entry_close_time: '08:00:00', entry_window_time_zone: 'America/Chicago' })
    ).toBe('7 February 2027, 8:00 AM Central');
  });

  it("falls back to the trial's zone", () => {
    expect(closeDate({ entry_close_time: '17:00' })).toBe('7 February 2027, 5:00 PM Eastern');
  });

  it('prints the day alone when no time is stored', () => {
    expect(closeDate({})).toBe('7 February 2027');
  });
});
