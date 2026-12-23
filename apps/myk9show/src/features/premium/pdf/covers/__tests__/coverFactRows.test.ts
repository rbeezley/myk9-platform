import { describe, expect, it } from 'vitest';
import { coverFactRows } from '../coverFacts';
import type { CoverContext } from '../coverContext';

function entryRow(preEntry: number | null, dayOf: number | null, classFees: string | null) {
  const facts = {
    dateRange: 'February 5, 2027',
    venue: '',
    entry: { closes: null },
    fees: { preEntry, dayOf },
    trials: [{ classFees }],
  };
  return coverFactRows({ facts } as unknown as CoverContext).find(row => row.label === 'Entry')
    ?.value;
}

describe('cover entry price', () => {
  it('states one price when it is the whole story', () => {
    expect(entryRow(25, null, null)).toBe('$25 per dog, per class');
    expect(entryRow(25, 25, null)).toBe('$25 per dog, per class');
  });

  it('says so when the day of show costs more', () => {
    expect(entryRow(25, 30, null)).toBe('$25 pre-entry · $30 day of show');
  });

  it('says so when some classes have their own fee', () => {
    expect(entryRow(25, null, 'Novice $20')).toBe('$25 pre-entry · some classes differ');
  });

  it('prints no price when there is none', () => {
    expect(entryRow(null, 30, null)).toBeUndefined();
  });
});
