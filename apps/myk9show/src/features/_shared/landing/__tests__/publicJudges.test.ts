import { describe, expect, it } from 'vitest';
import { everyClassHasJudge, judgedTrialsPhrase } from '../publicJudges';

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

  it('words the trial count only when nothing is left to announce', () => {
    expect(judgedTrialsPhrase(true, 4)).toBe('4 trials');
    expect(judgedTrialsPhrase(true, 1)).toBe('1 trial');
    expect(judgedTrialsPhrase(false, 4)).toBe('some classes to be announced');
  });
});
