/**
 * MYK9-2924: a hung first download settles as failed at its own deadline, so
 * Try again starts a fresh request instead of re-joining the hung one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { trialsSync, classesSync, entriesSync, armbandsSync } = vi.hoisted(() => ({
  trialsSync: vi.fn(async (..._args: unknown[]) => ({ success: true })),
  classesSync: vi.fn(async (..._args: unknown[]) => ({ success: true })),
  entriesSync: vi.fn(async (..._args: unknown[]) => ({ success: true })),
  armbandsSync: vi.fn(async (..._args: unknown[]) => ({ success: true })),
}));

vi.mock('@/services/replication', () => ({
  replicatedArmbandsTable: {
    getByShow: vi.fn(async () => []),
    sync: (...args: unknown[]) => armbandsSync(...args),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedTrialsTable: {
    sync: (...args: unknown[]) => trialsSync(...args),
    getTrialsByShow: async () => [{ id: 'trial-1' }],
  },
  replicatedClassesTable: { sync: (...args: unknown[]) => classesSync(...args) },
  replicatedEntriesTable: { sync: (...args: unknown[]) => entriesSync(...args) },
}));

import { isAbortSyncError } from '@/services/replication/syncErrorUtils';
import { AT_SHOW_SYNC_DEADLINE_MS, syncAtShowData } from './atShowDataAdapter';

function hung() {
  let resolve!: () => void;
  const promise = new Promise<{ success: boolean }>(res => {
    resolve = () => res({ success: true });
  });
  return { promise, resolve };
}

describe('syncAtShowData deadline', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const mock of [trialsSync, classesSync, entriesSync, armbandsSync]) {
      mock.mockReset().mockImplementation(async () => ({ success: true }));
    }
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fails a hung run at the deadline, as a failure and not a cancellation', async () => {
    const entries = hung();
    entriesSync.mockReturnValueOnce(entries.promise);
    const rejection = syncAtShowData('deadline-a').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(AT_SHOW_SYNC_DEADLINE_MS - 1);
    const signal = (entriesSync.mock.calls[0]?.[1] as { signal: AbortSignal }).signal;
    expect(signal.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);

    const error = await rejection;
    expect(error).toBeInstanceOf(Error);
    expect(isAbortSyncError(error)).toBe(false);
    expect(signal.aborted).toBe(true);
    entries.resolve();
  });

  it('Try again after the deadline sends a new request instead of joining the hung run', async () => {
    const entries = hung();
    entriesSync.mockReturnValueOnce(entries.promise);
    const first = syncAtShowData('deadline-b').catch(() => 'failed');
    await vi.advanceTimersByTimeAsync(AT_SHOW_SYNC_DEADLINE_MS);
    expect(await first).toBe('failed');

    await expect(syncAtShowData('deadline-b')).resolves.toEqual({ success: true });
    expect(entriesSync).toHaveBeenCalledTimes(2);
    entries.resolve();
  });

  it('a run that finishes in time leaves no deadline behind', async () => {
    await expect(syncAtShowData('deadline-c')).resolves.toEqual({ success: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a forced run queued behind a slow one gets its whole budget once it starts (MYK9-2933)', async () => {
    const slow = hung();
    entriesSync.mockReturnValueOnce(slow.promise);
    const initial = syncAtShowData('deadline-d');
    const forced = syncAtShowData('deadline-d', { forceFullSync: true }).catch(
      (error: unknown) => error
    );
    await vi.advanceTimersByTimeAsync(AT_SHOW_SYNC_DEADLINE_MS - 10_000);
    slow.resolve();
    await initial;
    // The forced run starts here. Counted from its own start it has the full budget left.
    const forcedEntries = hung();
    entriesSync.mockReturnValueOnce(forcedEntries.promise);
    await vi.advanceTimersByTimeAsync(AT_SHOW_SYNC_DEADLINE_MS - 1);
    expect(entriesSync).toHaveBeenCalledTimes(2);
    const signal = (entriesSync.mock.calls[1]?.[1] as { signal: AbortSignal }).signal;
    expect(signal.aborted).toBe(false);
    forcedEntries.resolve();
    await forced;
  });
});
