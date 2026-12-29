import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useAssignJudgesData } from './useAssignJudgesData';

const cls = (id: string, name: string, overrides: Record<string, unknown> = {}) => ({
  id,
  name,
  element: 'Interior',
  level: 'Advanced',
  section: null,
  status: 'scheduled',
  ...overrides,
});

const schedule = vi.hoisted(() => ({
  trials: [] as unknown[],
  trialClasses: {} as Record<string, unknown[]>,
}));

vi.mock('@/pages/secretary/useShowDeskScheduleRead', () => ({
  useShowDeskScheduleRead: () => ({
    ...schedule,
    hasConfirmedSnapshot: true,
    readFailed: false,
    retry: vi.fn(),
  }),
}));
vi.mock('@/pages/secretary/associateShowTrials', () => ({
  associateShowTrials: (trials: unknown[]) => trials,
}));
const entries = vi.hoisted(() => [] as unknown[]);
vi.mock('@/hooks/queries/useEntriesDatabase', () => ({
  useSecretaryShowEntriesQuery: () => ({ data: entries }),
}));
const lifecycles = vi.hoisted(() => new Map());
vi.mock('@/features/placements/useLaptopClassLifecycles', () => ({
  useLaptopClassLifecycles: () => lifecycles,
}));

describe('useAssignJudgesData (MYK9-3698)', () => {
  it('reads a stored "TBD" as no judge, and tells same-level classes apart by name', () => {
    schedule.trials = [{ id: 't1', trialDate: '2027-02-11', trialNumber: '1' }];
    schedule.trialClasses = {
      t1: [
        cls('a', 'Interior Advanced', { judgeId: 'TBD', judgeName: 'TBD' }),
        cls('b', 'Interior Advanced Preliminary'),
      ],
    };

    const { result } = renderHook(() => useAssignJudgesData('show-1'));
    const [first, second] = result.current.trials[0]!.classes;

    expect(first).toMatchObject({ judgeId: null, judgeName: null, name: 'Interior Advanced' });
    expect(second!.name).toContain('Preliminary');
  });
});
