import { describe, expect, it } from 'vitest';
import { listManualWork } from '../cloneOverwrite';

describe('listManualWork', () => {
  it('is empty for a pristine form', () => {
    expect(
      listManualWork({
        show: { name: '', location: '', preEntryFee: 0, dayOfShowFee: 0, judgeIds: [] },
        trials: [],
      })
    ).toEqual([]);
  });

  it('keeps the exact typed name and fee', () => {
    expect(
      listManualWork({ show: { name: ' Autumn Test Trial ', preEntryFee: 47.5 }, trials: [] })
    ).toEqual([
      { label: 'Show name', value: 'Autumn Test Trial' },
      { label: 'Pre-entry fee', value: '$47.50' },
    ]);
  });

  it('does not count a name the app suggested', () => {
    expect(
      listManualWork({ show: { name: 'Club May 2027' }, suggestedShowName: 'Club May 2027' })
    ).toEqual([]);
  });

  it('counts trials and dates', () => {
    expect(
      listManualWork({ show: { startDate: '2027-05-01T00:00:00Z' }, trials: [{}, {}] }).map(
        i => i.label
      )
    ).toEqual(['Show dates', '2 trials']);
  });
});
