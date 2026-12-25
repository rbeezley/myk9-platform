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

  it('does not count the secretary the step assigned on its own', () => {
    const officials = { secretary: ['me'], chairman: [], steward: [] };
    expect(listManualWork({ show: { officials }, autoSecretaryId: 'me' })).toEqual([]);
    expect(listManualWork({ show: { officials }, autoSecretaryId: 'someone-else' })).toEqual([
      { label: 'Officials' },
    ]);
  });

  it('lists settings that differ from the defaults, with the exact junior fee', () => {
    expect(
      listManualWork({
        show: {
          organization: 'UKC',
          startingArmbandNumber: 300,
          juniorHandlerFee: 12.5,
          style: 'compact' as never,
          stylePicked: true,
          latitude: 35.1,
          longitude: -97.4,
        },
      })
    ).toEqual([
      { label: 'Organization', value: 'UKC' },
      { label: 'Starting armband', value: '300' },
      { label: 'Junior handler fee', value: '$12.50' },
      { label: 'Premium style' },
      { label: 'Venue pin' },
    ]);
  });
});
