import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useClassJudgeAssignment } from './useClassJudgeAssignment';

const state = vi.hoisted(() => ({
  judges: { data: undefined as unknown, isError: false, fetchStatus: 'idle' as string },
  copy: undefined as unknown,
  show: { data: { organization: 'AKC' } as unknown, isError: false, fetchStatus: 'idle' as string },
  replicaShow: null as unknown,
  holdReplicaRead: false,
}));

vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowQuery: () => state.show,
}));
vi.mock('@/hooks/queries/useJudgesWithQualifications', () => ({
  useJudgesWithQualifications: () => state.judges,
}));
vi.mock('@/features/judges/judgeListDeviceCopy', () => ({
  judgeListCopyKey: () => 'key',
  recallJudgeList: () => state.copy,
}));
vi.mock('@/services/replication', () => ({
  replicatedShowsTable: {
    getShowById: () =>
      state.holdReplicaRead ? new Promise(() => undefined) : Promise.resolve(state.replicaShow),
  },
}));
vi.mock('@/services/database/judges', () => ({ upsertClassJudgeAssignment: vi.fn() }));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

const copied = [
  {
    id: 'judge-1',
    firstName: 'Pat',
    lastName: 'Judge',
    judgeQualifications: [{ status: 'Active', organization: 'AKC' }],
  },
  {
    id: 'judge-2',
    firstName: 'Sam',
    lastName: 'Other',
    judgeQualifications: [{ status: 'Active', organization: 'UKC' }],
  },
];

describe('class judge picker with no connection (MYK9-3139)', () => {
  beforeEach(() => {
    state.judges = { data: undefined, isError: false, fetchStatus: 'paused' };
    state.copy = undefined;
    state.show = { data: { organization: 'AKC' }, isError: false, fetchStatus: 'idle' };
    state.replicaShow = null;
    state.holdReplicaRead = false;
  });

  it('uses the device copy when the live list is unavailable, still limited to the show registry', () => {
    state.copy = copied;
    const { result } = renderHook(() => useClassJudgeAssignment('show-1', true), { wrapper });

    expect(result.current.judgeListStatus).toBe('ready');
    expect(result.current.availableJudges).toEqual([{ id: 'judge-1', name: 'Pat Judge' }]);
    expect(result.current.judgeNamesFor('judge-1')).toEqual({
      name: 'Pat Judge',
      firstName: 'Pat',
      lastName: 'Judge',
    });
  });

  it('still says the list could not load when there is no copy', () => {
    const { result } = renderHook(() => useClassJudgeAssignment('show-1', true), { wrapper });
    expect(result.current.judgeListStatus).toBe('error');
  });

  it('prefers the live list over the copy', () => {
    state.copy = copied;
    state.judges = {
      data: [
        {
          id: 'judge-9',
          firstName: 'Live',
          lastName: 'Judge',
          judgeQualifications: [{ status: 'Active', organization: 'AKC' }],
        },
      ],
      isError: false,
      fetchStatus: 'idle',
    };
    const { result } = renderHook(() => useClassJudgeAssignment('show-1', true), { wrapper });
    expect(result.current.availableJudges.map(j => j.id)).toEqual(['judge-9']);
  });

  it('after a reload with no signal, takes the registry from the show copy on the device', async () => {
    state.copy = copied;
    state.show = { data: undefined, isError: false, fetchStatus: 'paused' };
    state.replicaShow = { organization: 'AKC' };
    const { result } = renderHook(() => useClassJudgeAssignment('show-1', true), { wrapper });

    await waitFor(() => expect(result.current.judgeListStatus).toBe('ready'));
    expect(result.current.availableJudges).toEqual([{ id: 'judge-1', name: 'Pat Judge' }]);
    expect(result.current.showOrganization).toBe('AKC');
  });

  it('keeps the picker, and the judge name on save, while a reconnect read is on its way', () => {
    state.copy = copied;
    state.judges = { data: undefined, isError: false, fetchStatus: 'fetching' };
    const { result } = renderHook(() => useClassJudgeAssignment('show-1', true), { wrapper });

    expect(result.current.judgeListStatus).toBe('ready');
    expect(result.current.judgeNamesFor('judge-1')?.name).toBe('Pat Judge');
  });

  it('reads as loading, not as an error, while the device copy of the show is still being read', () => {
    state.copy = copied;
    state.show = { data: undefined, isError: false, fetchStatus: 'paused' };
    state.holdReplicaRead = true;
    const { result } = renderHook(() => useClassJudgeAssignment('show-1', true), { wrapper });

    expect(result.current.judgeListStatus).toBe('loading');
  });

  it('turns the loading read into an error once the device holds no copy of the show', async () => {
    state.copy = copied;
    state.show = { data: undefined, isError: false, fetchStatus: 'paused' };
    state.replicaShow = null;
    const { result } = renderHook(() => useClassJudgeAssignment('show-1', true), { wrapper });

    expect(result.current.judgeListStatus).toBe('loading');
    await waitFor(() => expect(result.current.judgeListStatus).toBe('error'));
  });
});
