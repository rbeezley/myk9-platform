import { describe, expect, it } from 'vitest';
import type { Show } from '@/types/show-types';
import { heroFacts, judgesByTrial } from '../heroFacts';

const DATA = {
  feeToday: '$30.00',
  fees: [
    { label: 'First entry', amount: '$30.00' },
    { label: 'Day-of entry', amount: '$35.00' },
  ],
};

const show = (fields: Record<string, unknown>) =>
  ({ preEntryFee: 30, trials: [], ...fields }) as unknown as Show;

describe('Monogram hero facts (MYK9-3400)', () => {
  it('states the day-of fee only where the club takes day-of entries', () => {
    expect(heroFacts(show({}), DATA, []).fee?.dayOf).toBe('$35.00');
    expect(heroFacts(show({ acceptsDayOfEntries: false }), DATA, []).fee?.dayOf).toBeNull();
  });

  it('says so when a class is priced apart from the show fee', () => {
    const priced = (entryFee: number) =>
      heroFacts(show({ trials: [{ classes: [{ entryFee }] }] }), DATA, []).fee?.classesDiffer;
    expect(priced(30)).toBe(false);
    expect(priced(40)).toBe(true);
  });

  it('keeps a typed venue address beside separate city and state columns', () => {
    const facts = heroFacts(
      show({ location: '100 Dog Show Lane, Tulsa, OK 74101', city: 'Tulsa', state: 'OK' }),
      DATA,
      []
    );
    expect(facts.venue).toBe('100 Dog Show Lane, Tulsa, OK 74101');
    expect(facts.mapsTarget).toBe('100 Dog Show Lane, Tulsa, OK 74101');
  });

  it('leads with the town when only the structured columns are filled', () => {
    const facts = heroFacts(
      show({
        venueName: 'Heartland Hall',
        address: '100 Dog Show Lane',
        city: 'Tulsa',
        state: 'OK',
      }),
      DATA,
      []
    );
    expect(facts.venue).toBe('Tulsa, OK');
    expect(facts.venueDetail).toEqual(['Heartland Hall', '100 Dog Show Lane']);
    expect(facts.mapsTarget).toContain('Heartland Hall');
  });

  it('names every confirmed judge of each trial', () => {
    const names = judgesByTrial([
      { id: 'a', name: 'Dana Whitfield', trials: [], elements: [], trialIds: ['t1', 't2'] },
      { id: 'b', name: 'Marcus Lee', trials: [], elements: [], trialIds: ['t2'] },
    ]);
    expect(names.get('t1')).toBe('Dana Whitfield');
    expect(names.get('t2')).toBe('Dana Whitfield, Marcus Lee');
  });
});
