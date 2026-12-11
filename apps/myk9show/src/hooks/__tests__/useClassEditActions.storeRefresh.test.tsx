import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useClassEditActions } from '../useClassEditActions';
import { useTrialStore } from '@/store/trialStore';
import type { SyncableTrialClass } from '@/store/trial-store-types';

// MYK9-900: Setup's rows come from trialStore.trialClasses, not React Query. After a successful
// save the replica and the store refresh. (Delete is the shared dialog; its purge is tested in
// features/delete/deletePurge.test.ts.)

const replicatedDelete = vi.hoisted(() => vi.fn());
const replicatedSync = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useConnectionHint', () => ({ useConnectionHint: () => undefined }));
const upsertJudge = vi.hoisted(() => vi.fn());
vi.mock('@/services/database/judges', () => ({ upsertClassJudgeAssignment: upsertJudge }));
vi.mock('@/services/replication/refreshClassScopes', () => ({
  refreshClassScopes: replicatedSync,
}));
vi.mock('@/services/replication', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/replication')>();
  return {
    ...actual,
    replicatedClassesTable: {
      ...actual.replicatedClassesTable,
      delete: replicatedDelete,
    },
  };
});

const cls = (id: string): SyncableTrialClass => ({
  id,
  element: 'Containers',
  level: 'Novice',
  section: 'A',
  judgeId: 'j1',
  startTime: '2026-05-09T09:00:00',
  status: 'Upcoming',
  _version: 1,
  _lastModified: new Date('2026-05-01T00:00:00Z'),
  _lastModifiedBy: 'u1',
  _syncStatus: 'synced',
});

describe('useClassEditActions store refresh', () => {
  beforeEach(() => {
    replicatedDelete.mockReset().mockResolvedValue(undefined);
    replicatedSync.mockReset().mockResolvedValue(undefined);
    // The reload from the (stale) replica still returns the deleted class, as it would before
    // background sync; the row must be gone anyway.
    useTrialStore.setState({
      trialClasses: { t1: [cls('c1'), cls('c2')] },
      loadTrialClasses: async () => undefined,
    });
  });

  it('refreshes the replica and the store after a successful save', async () => {
    const loadTrialClasses = vi.fn().mockResolvedValue(undefined);
    useTrialStore.setState({ loadTrialClasses });
    const { result } = renderHook(() =>
      useClassEditActions({
        showId: 's1',
        updateClass: vi.fn().mockResolvedValue(undefined),
      })
    );

    await result.current.saveClass('c1', { id: 'c1' } as never, 't1');

    expect(replicatedSync).toHaveBeenCalled();
    expect(loadTrialClasses).toHaveBeenCalled();
  });

  describe('judge assignment on save (data-loss guard)', () => {
    const save = async (data: Record<string, unknown>, original: string | null | undefined) => {
      const { result } = renderHook(() =>
        useClassEditActions({
          showId: 's1',
          updateClass: vi.fn().mockResolvedValue(undefined),
        })
      );
      await result.current.saveClass('c1', data as never, 't1', original);
    };

    beforeEach(() => {
      upsertJudge.mockReset().mockResolvedValue(undefined);
    });

    it('a status-only save with an UNKNOWN original judge does not touch the assignment', async () => {
      // A read that carries no assignments maps the judge to ''. That is not a removal.
      await save({ id: 'c1', status: 'Completed', judgeId: '' }, '');
      await save({ id: 'c1', status: 'Completed', judgeId: '' }, undefined);
      expect(upsertJudge).not.toHaveBeenCalled();
    });

    it('a status-only save with the judge unchanged does not rewrite the assignment', async () => {
      await save({ id: 'c1', status: 'Completed', judgeId: 'j1' }, 'j1');
      expect(upsertJudge).not.toHaveBeenCalled();
    });

    it('an empty judge never becomes a delete, even when the original judge was real', async () => {
      await save({ id: 'c1', judgeId: '' }, 'j1');
      expect(upsertJudge).not.toHaveBeenCalled();
    });

    it('a real judge change writes the new assignment', async () => {
      await save({ id: 'c1', judgeId: 'j2' }, 'j1');
      expect(upsertJudge).toHaveBeenCalledWith('s1', 'c1', 'j2', undefined);
    });

    it('an explicit move to TBD is still honoured', async () => {
      await save({ id: 'c1', judgeId: 'TBD' }, 'j1');
      expect(upsertJudge).toHaveBeenCalledWith('s1', 'c1', 'TBD', undefined);
    });
  });
});
