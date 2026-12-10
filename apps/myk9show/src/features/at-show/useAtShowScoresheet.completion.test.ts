import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScoreResultRefusedError } from '@/hooks/scoreResultRefusedError';
import {
  SCORE_NOT_SAVED_MESSAGE,
  SCORE_RESULT_REFUSED_MESSAGE,
  useAtShowScoresheet,
} from './useAtShowScoresheet';

interface SubmitOptions {
  classId: string;
  onSuccess?: () => void;
  onError?: (error: Error) => void;
}

const mocks = vi.hoisted(() => ({
  submitScoreOptimistically: vi.fn(),
  getClassById: vi.fn(),
  syncClasses: vi.fn(),
  getEntriesByClass: vi.fn(),
  syncEntries: vi.fn(),
  getDog: vi.fn(),
  syncTrials: vi.fn(),
  getTrialsByShow: vi.fn(),
  getTrialById: vi.fn(),
  transitionToInRing: vi.fn(),
  transitionToCompleted: vi.fn(),
  restoreFromInRing: vi.fn(),
  isCurrentFinalPendingEntry: vi.fn(),
  recordCompletionIntentIfConfirmed: vi.fn(),
}));

vi.mock('@/hooks/useOptimisticScoring', () => ({
  useOptimisticScoring: () => ({
    submitScoreOptimistically: mocks.submitScoreOptimistically,
    isSyncing: false,
    hasError: false,
  }),
}));

vi.mock('@/hooks/useReplicationSync', () => ({
  useReplicationSync: () => ({ status: {} }),
}));

vi.mock('@/utils/replicationSyncEmptyState', () => ({
  areReplicationTablesPendingFirstSync: () => false,
}));

vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: {
    getClassById: mocks.getClassById,
    sync: mocks.syncClasses,
    whenEnrichmentSettled: vi.fn(async () => undefined),
    subscribe: vi.fn(() => () => {}),
  },
}));

vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    getEntriesByClass: mocks.getEntriesByClass,
    sync: mocks.syncEntries,
  },
}));

vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: { get: mocks.getDog },
}));

vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: {
    sync: mocks.syncTrials,
    getTrialsByShow: mocks.getTrialsByShow,
    getTrialById: mocks.getTrialById,
  },
}));

vi.mock('@/utils/checkInTransitions', () => ({
  transitionToInRing: mocks.transitionToInRing,
  transitionToCompleted: mocks.transitionToCompleted,
  restoreFromInRing: mocks.restoreFromInRing,
}));

vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), warn: vi.fn() },
}));

vi.mock('@myk9/scoring-ui', () => ({
  buildResolvedClassRules: () => ({}),
}));

vi.mock('@/pages/scoring/types', () => ({
  toScoringEntry: () => ({
    entryId: 'entry-1',
    classId: 'canonical-class',
    armband: 105,
    callName: 'Rex',
    handler: 'Handler',
    breed: 'Beagle',
    status: 'in-ring',
    inRing: true,
    isScored: false,
    exhibitorOrder: 1,
  }),
  toClassInfo: () => ({
    id: 'canonical-class',
    name: 'Container Novice',
    entryCount: 1,
  }),
  resolveSportTypeForClass: () => Promise.resolve('scent-work'),
  toOptimisticScorePayload: () => ({ resultText: 'Qualified' }),
}));

vi.mock('./atShowClassCompletion', () => ({
  isCurrentFinalPendingEntry: mocks.isCurrentFinalPendingEntry,
  recordCompletionIntentIfConfirmed: mocks.recordCompletionIntentIfConfirmed,
}));

// The stalled-sync promises below never settle, so a hook that awaited them
// would never leave loading at ANY deadline. The deadline therefore only needs
// to outlast scheduler jitter in a loaded full-suite run (MYK9-1252: 100 ms was
// missed once under load); it does not define "fast".
const STALLED_SYNC_DEADLINE_MS = 5_000;

describe('useAtShowScoresheet completion wiring', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getTrialsByShow.mockResolvedValue([{ id: 'trial-1' }]);
    mocks.getTrialById.mockResolvedValue({
      id: 'trial-1',
      date: '2026-07-24',
      trialNumber: '1',
    });
    mocks.getClassById.mockResolvedValue({
      id: 'canonical-class',
      trialId: 'trial-1',
    });
    mocks.getEntriesByClass.mockResolvedValue([
      {
        id: 'entry-1',
        dogId: 'dog-1',
        checkInStatus: 'checked-in',
      },
    ]);
    mocks.getDog.mockResolvedValue({ id: 'dog-1', name: 'Rex' });
    mocks.isCurrentFinalPendingEntry.mockResolvedValue(true);
    mocks.recordCompletionIntentIfConfirmed.mockResolvedValue(undefined);
  });

  function renderScoresheet(onScored: () => void) {
    return renderHook(() =>
      useAtShowScoresheet({
        showId: 'show-1',
        classId: 'route-class',
        entryId: 'entry-1',
        onScored,
      })
    );
  }

  it('records confirmed completion before transitioning and navigating after success', async () => {
    const onScored = vi.fn();
    mocks.submitScoreOptimistically.mockImplementation(async (options: SubmitOptions) => {
      options.onSuccess?.();
    });
    const { result } = renderScoresheet(onScored);
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.submit({ resultText: 'Qualified' } as never);
    });

    expect(mocks.isCurrentFinalPendingEntry).toHaveBeenCalledWith('canonical-class', 'entry-1');
    expect(mocks.submitScoreOptimistically).toHaveBeenCalledWith(
      expect.objectContaining({ classId: 'canonical-class', entryId: 'entry-1' })
    );
    expect(mocks.recordCompletionIntentIfConfirmed).toHaveBeenCalledWith('canonical-class', true);
    expect(mocks.transitionToCompleted).toHaveBeenCalledWith('entry-1');
    expect(onScored).toHaveBeenCalledTimes(1);
    expect(mocks.recordCompletionIntentIfConfirmed.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.transitionToCompleted.mock.invocationCallOrder[0]
    );
    expect(mocks.transitionToCompleted.mock.invocationCallOrder[0]).toBeLessThan(
      onScored.mock.invocationCallOrder[0]
    );
  });

  it('opens a cached scoresheet without waiting for stalled network sync', async () => {
    mocks.syncTrials.mockReturnValueOnce(new Promise(() => undefined));
    mocks.syncClasses.mockReturnValueOnce(new Promise(() => undefined));
    mocks.syncEntries.mockReturnValueOnce(new Promise(() => undefined));
    const { result } = renderScoresheet(vi.fn());

    await waitFor(() => expect(result.current.isLoading).toBe(false), {
      timeout: STALLED_SYNC_DEADLINE_MS,
    });
    expect(result.current.entry?.entryId).toBe('entry-1');
    expect(result.current.error).toBeNull();
    expect(mocks.syncTrials).not.toHaveBeenCalled();
    expect(mocks.syncClasses).toHaveBeenCalledWith('trial-1');
    expect(mocks.syncEntries).toHaveBeenCalledWith('show-1');
  });

  it('keeps a cached sheet usable when its background refresh rejects', async () => {
    mocks.syncClasses.mockRejectedValue(new Error('offline'));
    const { result } = renderScoresheet(vi.fn());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.entry?.entryId).toBe('entry-1');
    expect(result.current.error).toBeNull();
  });

  it('does not carry an explicit correction refresh into the next cached entry', async () => {
    const { result, rerender } = renderHook(
      ({ entryId }) =>
        useAtShowScoresheet({
          showId: 'show-1',
          classId: 'route-class',
          entryId,
          onScored: vi.fn(),
        }),
      { initialProps: { entryId: 'entry-1' } }
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mocks.syncTrials).toHaveBeenCalledTimes(1);

    mocks.getEntriesByClass.mockResolvedValue([
      { id: 'entry-2', dogId: 'dog-1', checkInStatus: 'checked-in' },
    ]);
    mocks.syncTrials.mockReturnValue(new Promise(() => undefined));
    mocks.syncClasses.mockReturnValue(new Promise(() => undefined));
    mocks.syncEntries.mockReturnValue(new Promise(() => undefined));
    rerender({ entryId: 'entry-2' });

    await waitFor(() => expect(result.current.loadedEntryId).toBe('entry-2'), {
      timeout: STALLED_SYNC_DEADLINE_MS,
    });
    expect(result.current.isLoading).toBe(false);
    expect(mocks.syncTrials).toHaveBeenCalledTimes(1);
  });

  it('hydrates a missing entry before opening instead of treating a partial cache as complete', async () => {
    mocks.getEntriesByClass.mockResolvedValueOnce([]);
    const { result } = renderScoresheet(vi.fn());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.entry?.entryId).toBe('entry-1');
    expect(mocks.syncTrials).toHaveBeenCalledWith(
      'show-1',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(mocks.syncEntries).toHaveBeenCalledWith(
      'show-1',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(mocks.transitionToInRing).not.toHaveBeenCalled();
  });

  it("passes the entry's own status and ring entry time to the in-ring transition (MYK9-1169)", async () => {
    mocks.getEntriesByClass.mockResolvedValue([
      {
        id: 'entry-1',
        dogId: 'dog-1',
        checkInStatus: 'in-ring',
        ring_entry_time: '2026-10-14T18:00:00.000Z',
      },
    ]);
    const { result } = renderScoresheet(vi.fn());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => result.current.startRun());
    expect(mocks.transitionToInRing).toHaveBeenCalledWith('entry-1');
  });

  it('tells the judge to choose the result again when the result was refused, never blaming signal', async () => {
    mocks.submitScoreOptimistically.mockImplementation(async (options: SubmitOptions) => {
      options.onError?.(new ScoreResultRefusedError('Mystery'));
    });
    const { result } = renderScoresheet(vi.fn());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => {
      await expect(result.current.submit({ resultText: 'Mystery' } as never)).rejects.toThrow();
    });
    expect(result.current.submitError).toBe(SCORE_RESULT_REFUSED_MESSAGE);
    expect(result.current.submitError).not.toMatch(/signal|connection|online/i);
  });

  it('does not record completion, transition, or navigate when score submission fails', async () => {
    const onScored = vi.fn();
    mocks.submitScoreOptimistically.mockImplementation(async (options: SubmitOptions) => {
      options.onError?.(new Error('offline queue unavailable'));
    });
    const { result } = renderScoresheet(onScored);
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await expect(result.current.submit({ resultText: 'Qualified' } as never)).rejects.toThrow(
        /score was not saved/i
      );
    });

    expect(result.current.submitError).toBe(SCORE_NOT_SAVED_MESSAGE);
    expect(result.current.submitError).not.toMatch(/signal|connection|online/i);
    expect(mocks.recordCompletionIntentIfConfirmed).not.toHaveBeenCalled();
    expect(mocks.transitionToCompleted).not.toHaveBeenCalled();
    expect(onScored).not.toHaveBeenCalled();
  });

  // MYK9-1762: leaving a started run without a saved score restores its status.
  describe('leaving the sheet', () => {
    const move = {
      entryId: 'entry-1',
      previousStatus: 'checked-in',
    };

    it('puts the dog back when the sheet is left without a score', async () => {
      mocks.transitionToInRing.mockReturnValue(move);
      const { result, unmount } = renderScoresheet(vi.fn());
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      act(() => result.current.startRun());

      unmount();

      expect(mocks.restoreFromInRing).toHaveBeenCalledExactlyOnceWith(move);
    });

    it('does not put a scored dog back', async () => {
      mocks.transitionToInRing.mockReturnValue(move);
      mocks.submitScoreOptimistically.mockImplementation(async (options: SubmitOptions) => {
        options.onSuccess?.();
      });
      const { result, unmount } = renderScoresheet(vi.fn());
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      act(() => result.current.startRun());
      await act(async () => {
        await result.current.submit({ resultText: 'Qualified' } as never);
      });

      unmount();

      expect(mocks.restoreFromInRing).not.toHaveBeenCalled();
    });

    it('does nothing when starting a resumed run moved nothing (Resume)', async () => {
      mocks.transitionToInRing.mockReturnValue(null);
      const { result, unmount } = renderScoresheet(vi.fn());
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      act(() => result.current.startRun());

      unmount();

      expect(mocks.restoreFromInRing).not.toHaveBeenCalled();
    });
  });
});
