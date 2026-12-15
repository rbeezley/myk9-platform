import { describe, expect, it } from 'vitest';
import { buildDayOfEntryFlyerFact } from '../dayOfEntryFlyerFact';

const trials = [
  { date: '2027-03-07', timezone: 'America/Denver' },
  { date: '2027-03-06', timezone: 'America/Chicago' },
];

describe('buildDayOfEntryFlyerFact (MYK9-3065)', () => {
  it('is absent when the show does not take day-of entries', () => {
    expect(
      buildDayOfEntryFlyerFact({ id: 's1', acceptsDayOfEntries: false }, trials)
    ).toBeUndefined();
    expect(buildDayOfEntryFlyerFact({ id: 's1' }, trials)).toBeUndefined();
  });

  it('links the existing registration and states the close in the first trial zone', () => {
    const fact = buildDayOfEntryFlyerFact(
      {
        id: 's1',
        acceptsDayOfEntries: true,
        entryCloseDate: '2027-03-06T00:00:00+00:00',
        entryCloseTime: '08:00:00',
      },
      trials
    );
    expect(fact?.enterUrl).toBe('https://myk9show.com/shows/s1/register');
    expect(fact?.closes).toBe('Saturday, March 6, 2027, 8:00 AM Central');
  });

  it('prints no close when none is set', () => {
    expect(
      buildDayOfEntryFlyerFact({ id: 's1', acceptsDayOfEntries: true }, [])?.closes
    ).toBeNull();
  });
});
