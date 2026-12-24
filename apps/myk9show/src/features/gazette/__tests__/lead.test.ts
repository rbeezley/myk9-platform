import { describe, expect, it } from 'vitest';
import { gazetteDateRange, gazetteLead, gazetteWeekdays } from '../lead';

const FACTS = {
  trialCount: 4,
  sport: 'AKC Scent Work',
  city: 'Tulsa',
  startDate: '2027-02-05',
  endDate: '2027-02-06',
  elements: ['Container', 'Interior'],
  levelSpan: 'Novice to Master',
};

describe('gazetteLead', () => {
  it('writes the sentence from the show', () => {
    expect(gazetteLead(FACTS)).toBe(
      'Four AKC Scent Work trials come to Tulsa on Friday and Saturday, February 5–6, 2027, with Container and Interior classes from Novice to Master.'
    );
  });

  it('says nothing about a town, dates or classes it does not have', () => {
    expect(
      gazetteLead({ trialCount: 1, sport: 'AKC Scent Work', elements: [], startDate: null })
    ).toBe('One AKC Scent Work trial on offer.');
  });

  it('is empty without trials', () => {
    expect(gazetteLead({ ...FACTS, trialCount: 0 })).toBe('');
  });
});

describe('gazette dates', () => {
  it.each([
    ['2027-02-05', '2027-02-05', 'February 5, 2027', 'Friday'],
    ['2027-02-05', '2027-02-07', 'February 5–7, 2027', 'Friday through Sunday'],
    ['2027-01-31', '2027-02-01', 'January 31 – February 1, 2027', 'Sunday and Monday'],
    ['2026-12-31', '2027-01-01', 'December 31, 2026 – January 1, 2027', 'Thursday and Friday'],
  ])('%s to %s', (start, end, range, days) => {
    expect(gazetteDateRange(start, end)).toBe(range);
    expect(gazetteWeekdays(start, end)).toBe(days);
  });
});
