import { describe, it, expect } from 'vitest';
import { changedJudgeNotes, placeJudges, type ClassJudgeState } from './judgePlacement';

const pat = { key: 'p', name: 'Pat Donovan' };
const lee = { key: 'l', name: 'Lee Ortiz' };
const judges =
  (map: Record<string, ClassJudgeState>) =>
  (id: string): ClassJudgeState =>
    map[id];
const elements = [
  { element: 'Container', classIds: ['c1', 'c2'] },
  { element: 'Interior', classIds: ['i1', 'i2'] },
];

describe('placeJudges', () => {
  it('names one judge once for the whole trial', () => {
    const placed = placeJudges(elements, judges({ c1: pat, c2: pat, i1: pat, i2: pat }));
    expect(placed.trialLine).toBe('Judge Pat Donovan, all classes');
    expect(placed.elementLines.size).toBe(0);
    expect(placed.classes.get('i2')).toEqual({
      text: 'Judge Pat Donovan, all classes',
      onRow: false,
    });
  });

  it('says once that a trial has no judges yet', () => {
    const placed = placeJudges(elements, judges({ c1: null, c2: null, i1: null, i2: null }));
    expect(placed.trialLine).toBe('Judge to be announced');
  });

  it('names a judge once per element, and per class only where an element differs', () => {
    const placed = placeJudges(elements, judges({ c1: pat, c2: lee, i1: lee, i2: lee }));
    expect(placed.trialLine).toBeNull();
    expect([...placed.elementLines]).toEqual([
      ['Interior', 'Judge Lee Ortiz, all Interior classes'],
    ]);
    expect(placed.classes.get('c1')).toEqual({ text: 'Judge Pat Donovan', onRow: true });
    expect(placed.classes.get('c2')).toEqual({ text: 'Judge Lee Ortiz', onRow: true });
    expect(placed.summary).toBe('Pat Donovan, Lee Ortiz');
  });

  it('keeps two judges who share a name apart', () => {
    const other = { key: 'p2', name: 'Pat Donovan' };
    const placed = placeJudges(elements, judges({ c1: pat, c2: other, i1: pat, i2: pat }));
    expect(placed.trialLine).toBeNull();
    expect(placed.classes.get('c2')?.onRow).toBe(true);
  });

  it('claims nothing about a class whose judge could not be read', () => {
    const placed = placeJudges(elements, judges({ c1: pat, i1: pat, i2: pat }));
    expect(placed.trialLine).toBeNull();
    expect(placed.classes.has('c2')).toBe(false);
    expect(placed.summary).toBeNull();
  });

  it('notes when a closed trial still has a class without a judge', () => {
    const placed = placeJudges(elements, judges({ c1: pat, c2: pat, i1: null, i2: null }));
    expect(placed.summary).toBe('Pat Donovan, some to be announced');
    expect(placed.elementLines.get('Interior')).toBe('Judge to be announced, all Interior classes');
  });
});

describe('changedJudgeNotes', () => {
  const copied = [{ sourceClassId: 'a', classId: 'b', where: 'Container Novice A in Trial 2' }];

  it('names the other judge', () => {
    expect(changedJudgeNotes(copied, judges({ a: pat, b: lee }))).toEqual([
      'Container Novice A in Trial 2 has a different judge: Lee Ortiz.',
    ]);
  });

  it('does not call it different when the picked class had none', () => {
    expect(changedJudgeNotes(copied, judges({ a: null, b: lee }))).toEqual([
      'Container Novice A in Trial 2 is judged by Lee Ortiz.',
    ]);
  });

  it('says when the copied class has no judge yet', () => {
    expect(changedJudgeNotes(copied, judges({ a: pat, b: null }))).toEqual([
      'Container Novice A in Trial 2 does not have a judge announced yet.',
    ]);
  });

  it('stays quiet for the same judge or an unread one', () => {
    expect(changedJudgeNotes(copied, judges({ a: pat, b: pat }))).toEqual([]);
    expect(changedJudgeNotes(copied, judges({ a: pat }))).toEqual([]);
  });
});
