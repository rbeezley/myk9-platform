import { describe, expect, it } from 'vitest';
import { dogsAskedForAlert } from './dogsAskedForAlert';

const trials = [
  { id: 'ukc', registryId: 'UKC' },
  { id: 'akc', registryId: 'AKC' },
];
const levels = new Map([
  ['master', { level: 'Master' }],
  ['elite', { level: ' elite ' }],
  ['novice', { level: 'Novice' }],
]);
const pick = (dogId: string, trialId: string, ...classIds: string[]) => ({
  dogId,
  trialId,
  selectedClasses: classIds.map(classId => ({ classId })),
});

describe('dogsAskedForAlert (MYK9-3828)', () => {
  it('asks once for a dog in a UKC Master or Elite class', () => {
    const selections = [pick('a', 'ukc', 'master'), pick('a', 'ukc', 'elite')];
    expect(dogsAskedForAlert(selections, trials, levels)).toEqual(['a']);
  });

  it('does not ask below Master, or for another registry', () => {
    const selections = [pick('a', 'ukc', 'novice'), pick('b', 'akc', 'master')];
    expect(dogsAskedForAlert(selections, trials, levels)).toEqual([]);
  });
});
