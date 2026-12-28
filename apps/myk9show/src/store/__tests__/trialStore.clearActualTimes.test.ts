import { describe, expect, it, vi } from 'vitest';
import { replicatedTrialsTable } from '@/services/replication';
import type { SyncableTrial } from '../trial-store-types';
import { useTrialStore } from '../trialStore';

// MYK9-1086: a cleared actual time arrives as ''. trials.actual_*_time are timestamptz, so the
// replicated update must carry an explicit undefined (written as NULL), never '' (rejected at sync).

vi.mock('@/services/replication', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/replication')>();
  return {
    ...actual,
    replicatedTrialsTable: {
      ...actual.replicatedTrialsTable,
      get: vi.fn(async () => ({ id: 't1', _version: 1 })),
      updateTrial: vi.fn(async () => 'm1'),
    },
  };
});

describe('trialStore.updateTrial actual times', () => {
  it('clears a blank actual start and finish instead of writing empty text', async () => {
    useTrialStore.setState({
      trials: [
        {
          id: 't1',
          name: 'Saturday',
          timeStarted: '2026-06-12T13:00:00.000Z',
          timeEnded: '2026-06-12T21:00:00.000Z',
        } as unknown as SyncableTrial,
      ],
    });

    await useTrialStore.getState().updateTrial('t1', { timeStarted: '', timeEnded: '' }, 'u1');

    const updates = vi.mocked(replicatedTrialsTable.updateTrial).mock.calls[0]?.[1];
    expect(updates).toHaveProperty('actualStartTime', undefined);
    expect(updates).toHaveProperty('actualEndTime', undefined);
  });

  it('sets and clears the entry limit, and leaves it alone when not sent (MYK9-3672)', async () => {
    const update = vi.mocked(replicatedTrialsTable.updateTrial);
    update.mockClear();
    useTrialStore.setState({
      trials: [{ id: 't1', name: 'Saturday', maxTotalEntries: 40 } as unknown as SyncableTrial],
    });
    const { updateTrial } = useTrialStore.getState();

    await updateTrial('t1', { maxTotalEntries: 60 }, 'u1');
    expect(useTrialStore.getState().trials[0]!.maxTotalEntries).toBe(60);
    await updateTrial('t1', { maxTotalEntries: null }, 'u1');
    expect(useTrialStore.getState().trials[0]!.maxTotalEntries).toBeNull();
    await updateTrial('t1', { name: 'Sunday' }, 'u1');

    const sent = update.mock.calls.map(([, updates]) => updates);
    expect(sent[0]).toHaveProperty('maxTotalEntries', 60);
    expect(sent[1]).toHaveProperty('maxTotalEntries', undefined);
    expect(sent[2]).not.toHaveProperty('maxTotalEntries');
  });
});
