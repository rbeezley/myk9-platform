import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { FIRST_SYNC_WAIT_MS, waitForFirstShowSync } from './waitForFirstShowSync';

vi.mock('@/services/replication/entriesShowSyncState', () => ({
  hasShowEntriesSynced: async () => false,
}));

describe('waitForFirstShowSync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('gives every read of one stalled sync the same deadline', async () => {
    vi.spyOn(replicatedEntriesTable, 'whenShowSyncSettles').mockReturnValue(
      new Promise<void>(() => undefined)
    );
    const done: string[] = [];
    void waitForFirstShowSync('show-stalled').then(() => done.push('first'));
    await vi.advanceTimersByTimeAsync(FIRST_SYNC_WAIT_MS - 1000);
    void waitForFirstShowSync('show-stalled').then(() => done.push('replacement'));

    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toEqual(['first', 'replacement']);

    void waitForFirstShowSync('show-stalled').then(() => done.push('later'));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toContain('later');
  });

  it('waits again for a new sync after the earlier one settled', async () => {
    let finishFirst: () => void = () => undefined;
    const spy = vi
      .spyOn(replicatedEntriesTable, 'whenShowSyncSettles')
      .mockReturnValue(new Promise<void>(resolve => (finishFirst = resolve)));
    const first = waitForFirstShowSync('show-again');
    await vi.advanceTimersByTimeAsync(0);
    finishFirst();
    await first;

    spy.mockReturnValue(new Promise<void>(() => undefined));
    let secondDone = false;
    void waitForFirstShowSync('show-again').then(() => (secondDone = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(secondDone).toBe(false);
  });
});
