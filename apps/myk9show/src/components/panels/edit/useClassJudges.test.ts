import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  draftTrialJudges,
  judgeClassCounts,
  useClassJudges,
  withClassJudges,
} from './useClassJudges';

const hoisted = vi.hoisted(() => ({
  trials: { isSuccess: true, data: [{ id: 't1' }] as Array<{ id: string }> | undefined },
  classes: {
    isSuccess: true,
    data: undefined as Array<Record<string, unknown>> | undefined,
    isFetching: false,
    isFetchedAfterMount: true,
  } as {
    isSuccess: boolean;
    data: Array<Record<string, unknown>> | undefined;
    isFetching?: boolean;
    isFetchedAfterMount?: boolean;
  },
}));

vi.mock('@/hooks/queries/useShowTrials', () => ({ useShowTrials: () => hoisted.trials }));
vi.mock('@/hooks/queries/useShowClassRows', () => ({ useShowClassRows: () => hoisted.classes }));

const useCounts = () => judgeClassCounts(useClassJudges('show-1').judges);

const judged = (personId: string, status = 'confirmed') => ({
  judge_assignments: [{ person_id: personId, status }],
});

describe('class judges (MYK9-3661)', () => {
  beforeEach(() => {
    hoisted.trials = { isSuccess: true, data: [{ id: 't1' }] };
    hoisted.classes = { isSuccess: true, data: undefined };
  });

  it('counts each judge’s classes by their confirmed assignment', () => {
    hoisted.classes.data = [
      judged('a'),
      judged('a'),
      judged('b'),
      judged('b', 'declined'),
      { judge_assignments: [] },
    ];
    const { result } = renderHook(() => useCounts());
    expect(result.current).toEqual(
      new Map([
        ['a', 2],
        ['b', 1],
      ])
    );
  });

  it('is unknown, not zero, while the classes or trials have not been read', () => {
    hoisted.classes = { isSuccess: false, data: undefined };
    expect(renderHook(() => useCounts()).result.current).toBeNull();
    // A failed re-read still holds the last rows.
    hoisted.classes.data = [judged('a')];
    expect(renderHook(() => useCounts()).result.current).toBeNull();
    hoisted.classes = { isSuccess: true, data: [] };
    hoisted.trials = { isSuccess: false, data: undefined };
    expect(renderHook(() => useCounts()).result.current).toBeNull();
  });
});

describe('withClassJudges (MYK9-3721)', () => {
  const rostered = {
    judgeId: 'a',
    judgeName: 'Ann Ames',
    assignedDate: '2026-01-01',
    hasShowLevelAssignment: true,
  };

  it('adds a class judge the show list has not caught up with', () => {
    hoisted.trials = { isSuccess: true, data: [{ id: 't1' }] };
    hoisted.classes = {
      isSuccess: true,
      data: [
        {
          id: 'c1',
          judge_assignments: [
            {
              person_id: 'b',
              status: 'confirmed',
              people: { first_name: 'Bo', last_name: 'van Dyke' },
            },
          ],
        },
        { id: 'c2', judge_assignments: [{ person_id: 'a', status: 'confirmed' }] },
      ],
    };
    const { result } = renderHook(() => useClassJudges('show-1'));
    const assigned = [rostered];

    expect(withClassJudges(assigned, result.current.judges)).toEqual([
      { ...rostered, assignedClasses: ['c2'] },
      {
        judgeId: 'b',
        judgeName: 'Bo van Dyke',
        assignedDate: '',
        assignedClasses: ['c1'],
        hasShowLevelAssignment: false,
      },
    ]);
    // What Edit show saves is the caller's own list, which this never touches.
    expect(assigned).toEqual([rostered]);
  });

  it('takes a missing name from the class, and keeps a judge nothing can name yet', () => {
    const pick = (id: string) => ({
      id,
      trialId: 't1',
      element: 'Interior',
      level: 'Novice',
      section: null,
      name: null,
      cancelled: false,
    });
    const judges = new Map([
      ['a', { name: 'Ann Ames', classes: [pick('c1')] }],
      ['b', { name: '', classes: [pick('c2')] }],
    ]);
    const merged = withClassJudges([{ ...rostered, judgeName: 'Unknown Judge' }], judges);
    expect(merged.map(judge => [judge.judgeId, judge.judgeName])).toEqual([
      ['a', 'Ann Ames'],
      ['b', 'Unknown Judge'],
    ]);
    // The printed draft names nobody it cannot name.
    expect(
      draftTrialJudges([], judges, 't1', new Set(['t1'])).map(judge => judge.judgeName)
    ).toEqual(['Ann Ames']);
  });

  it('drafts a show-level judge on every trial, and drops one whose class went to another', () => {
    const replaced = { ...rostered, judgeId: 'z', judgeName: 'Zed', assignedClasses: ['c1'] };
    const names = draftTrialJudges(
      [rostered, { ...replaced, hasShowLevelAssignment: false }],
      new Map(),
      't1',
      new Set(['t1'])
    ).map(judge => judge.judgeName);
    expect(names).toEqual(['Ann Ames']);
  });

  it('is not settled until the rows cached from an earlier visit are read again', () => {
    hoisted.trials = { isSuccess: true, data: [{ id: 't1' }] };
    hoisted.classes = { isSuccess: true, data: [], isFetching: true, isFetchedAfterMount: false };
    expect(renderHook(() => useClassJudges('show-1')).result.current.loading).toBe(true);
    hoisted.classes = { isSuccess: true, data: [], isFetching: false, isFetchedAfterMount: true };
    expect(renderHook(() => useClassJudges('show-1')).result.current.loading).toBe(false);
  });

  it('is the show list alone while the classes are unknown', () => {
    expect(withClassJudges([rostered], null)).toEqual([rostered]);
  });
});
