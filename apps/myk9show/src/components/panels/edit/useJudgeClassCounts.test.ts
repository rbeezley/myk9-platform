import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useJudgeClassCounts } from './useJudgeClassCounts';

const hoisted = vi.hoisted(() => ({
  trials: { isSuccess: true, data: [{ id: 't1' }] as Array<{ id: string }> | undefined },
  classes: {
    isSuccess: true,
    data: undefined as Array<Record<string, unknown>> | undefined,
  },
}));

vi.mock('@/hooks/queries/useShowTrials', () => ({ useShowTrials: () => hoisted.trials }));
vi.mock('@/hooks/queries/useShowClassRows', () => ({ useShowClassRows: () => hoisted.classes }));

const judged = (personId: string, status = 'confirmed') => ({
  judge_assignments: [{ person_id: personId, status }],
});

describe('useJudgeClassCounts (MYK9-3661)', () => {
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
    const { result } = renderHook(() => useJudgeClassCounts('show-1'));
    expect(result.current).toEqual(
      new Map([
        ['a', 2],
        ['b', 1],
      ])
    );
  });

  it('is unknown, not zero, while the classes or trials have not been read', () => {
    hoisted.classes = { isSuccess: false, data: undefined };
    expect(renderHook(() => useJudgeClassCounts('show-1')).result.current).toBeNull();
    // A failed re-read still holds the last rows.
    hoisted.classes.data = [judged('a')];
    expect(renderHook(() => useJudgeClassCounts('show-1')).result.current).toBeNull();
    hoisted.classes = { isSuccess: true, data: [] };
    hoisted.trials = { isSuccess: false, data: undefined };
    expect(renderHook(() => useJudgeClassCounts('show-1')).result.current).toBeNull();
  });
});
