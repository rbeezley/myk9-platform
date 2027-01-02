import { describe, expect, it } from 'vitest';
import { buildTrainingSuggestions, type SuggestionInput } from './trainingSuggestions';

const today = new Date(2027, 0, 20);
const base: SuggestionInput = {
  elements: ['Container', 'Interior', 'Exterior', 'Buried'],
  runs: [],
  upcoming: [],
  nearTitles: [],
  sessions: [],
  today,
};
const run = (element: string, date: string, qualified: boolean) => ({ element, date, qualified });
const session = (date: Date, ...skills: string[]) => ({ date, skills });

describe('buildTrainingSuggestions', () => {
  it('says nothing without data', () => {
    expect(buildTrainingSuggestions(base)).toEqual([]);
  });

  it('names an element that qualified half or less of its last four runs', () => {
    const runs = [
      run('Buried', '2026-01-01', true), // older than the last four
      run('Buried', '2026-06-01', true),
      run('Buried', '2026-07-01', false),
      run('Buried', '2026-08-01', false),
      run('Buried', '2026-09-01', false),
    ];
    expect(buildTrainingSuggestions({ ...base, runs })).toEqual([
      { element: 'Buried', text: 'Qualified 1 of the last 4 runs.' },
    ]);
  });

  it('needs three runs and a low rate', () => {
    const two = [run('Buried', '2026-01-01', false), run('Buried', '2026-02-01', false)];
    const strong = ['01', '02', '03'].map(m => run('Interior', `2026-${m}-01`, true));
    expect(buildTrainingSuggestions({ ...base, runs: [...two, ...strong] })).toEqual([]);
  });

  it('names a reason the judges recorded twice', () => {
    const missed = (date: string) => ({
      ...run('Interior', date, false),
      reason: 'Incorrect Call',
    });
    const strong = ['01', '02'].map(m => run('Interior', `2026-${m}-01`, true));
    expect(buildTrainingSuggestions({ ...base, runs: [...strong, missed('2026-03-01')] })).toEqual(
      []
    );
    expect(
      buildTrainingSuggestions({
        ...base,
        runs: [missed('2026-03-01'), missed('2026-04-01'), run('Interior', '2026-05-01', true)],
      })
    ).toEqual([
      {
        element: 'Interior',
        text: 'Qualified 1 of the last 3 runs. Judges recorded "Incorrect Call" on 2 recent runs.',
      },
    ]);
  });

  it('flags an upcoming element not practiced for more than two weeks', () => {
    const result = buildTrainingSuggestions({
      ...base,
      upcoming: [
        { className: 'Exterior Novice A', date: '2027-02-14' },
        { className: 'Container Novice A', date: '2027-02-14' },
      ],
      sessions: [
        session(new Date(2026, 11, 28), 'Exterior'),
        session(new Date(2027, 0, 10), 'Container'),
      ],
    });
    expect(result).toEqual([
      { element: 'Exterior', text: 'Entered Feb 14. Last practiced 23 days ago.' },
    ]);
  });

  it('flags an upcoming element never practiced, only once the journal names elements', () => {
    const upcoming = [{ className: 'Buried Novice A', date: '2027-02-14' }];
    expect(buildTrainingSuggestions({ ...base, upcoming, sessions: [session(today)] })).toEqual([]);
    expect(
      buildTrainingSuggestions({ ...base, upcoming, sessions: [session(today, 'Interior')] })
    ).toEqual([
      { element: 'Buried', text: 'Entered Feb 14. No Buried session in your journal yet.' },
    ]);
  });

  it('says one line per element, at most three, upcoming entries first', () => {
    const low = (element: string) =>
      ['01', '02', '03'].map(m => run(element, `2026-${m}-01`, false));
    const result = buildTrainingSuggestions({
      ...base,
      runs: [...low('Container'), ...low('Interior'), ...low('Exterior')],
      upcoming: [{ className: 'Buried Novice A', date: '2027-02-14' }],
      sessions: [session(today, 'Interior')],
      nearTitles: [{ element: 'Buried', abbreviation: 'SBN' }],
    });
    expect(result.map(s => s.element)).toEqual(['Buried', 'Container', 'Interior']);
  });

  it('names a title one run away', () => {
    expect(
      buildTrainingSuggestions({
        ...base,
        nearTitles: [{ element: 'Interior', abbreviation: 'SIA' }],
      })
    ).toEqual([{ element: 'Interior', text: 'One more qualifying run earns SIA.' }]);
  });
});
