import { describe, expect, it } from 'vitest';
import { everyClassHasJudge, judgedTrialsPhrase, trialJudgeLines } from '../publicJudges';

const assignment = (trialId: string, classId: string | null) => ({
  personId: 'p1',
  firstName: 'Pat',
  lastName: 'Donovan',
  trialId,
  classId,
});

describe('everyClassHasJudge (MYK9-3493)', () => {
  const trials = [
    { id: 't1', classIds: ['a', 'b'] },
    { id: 't2', classIds: [] },
  ];

  it('needs every listed class, and one assignment on a trial that lists none', () => {
    const all = [assignment('t1', 'a'), assignment('t1', 'b'), assignment('t2', null)];
    expect(everyClassHasJudge(trials, all)).toBe(true);
    expect(everyClassHasJudge(trials, all.slice(1))).toBe(false);
    expect(everyClassHasJudge(trials, all.slice(0, 2))).toBe(false);
  });

  it('writes each trial line from its classes, not from a trial-level assignment', () => {
    expect([
      ...trialJudgeLines(
        [
          { id: 't1', classIds: ['a', 'b'] },
          { id: 't2', classIds: ['c'] },
        ],
        [assignment('t1', 'a'), assignment('t2', null)]
      ),
    ]).toEqual([
      ['t1', 'Pat Donovan, some to be announced'],
      ['t2', 'Judge to be announced'],
    ]);
  });

  it('names every judge of a trial together', () => {
    const lines = trialJudgeLines(
      [{ id: 't1', classIds: ['a', 'b'] }],
      [
        assignment('t1', 'a'),
        { ...assignment('t1', 'b'), personId: 'p2', firstName: 'Lee', lastName: 'Ortiz' },
      ]
    );
    expect(lines.get('t1')).toBe('Pat Donovan, Lee Ortiz');
  });

  it('words the trial count only when nothing is left to announce', () => {
    expect(judgedTrialsPhrase(true, 4)).toBe('4 trials');
    expect(judgedTrialsPhrase(true, 1)).toBe('1 trial');
    expect(judgedTrialsPhrase(false, 4)).toBe('some classes to be announced');
  });
});
