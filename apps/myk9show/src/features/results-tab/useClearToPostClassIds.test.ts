/**
 * MYK9-3595: the post gate's reads are coalesced, never overlap, and only held classes are retried.
 */
import { fromAny } from '@total-typescript/shoehorn';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ResultsClassRow } from './buildResultsClassRows';
import {
  HELD_POST_NOTICE_MS,
  HELD_POST_RECHECK_MS,
  useClearToPostClassIds,
} from './useClearToPostClassIds';

const mocks = vi.hoisted(() => ({
  unsynced: vi.fn(),
  online: true,
  listeners: new Set<() => void>(),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => mocks.online }));
vi.mock('./useClassUnsyncedScores', () => ({
  classHasUnsyncedScores: (id: string) => mocks.unsynced(id),
}));
vi.mock('./useClassRowSyncState', () => ({ readClassRowSyncState: async () => 'settled' }));
vi.mock('@/services/replication', () => {
  const table = {
    subscribe: (listener: () => void) => {
      mocks.listeners.add(listener);
      return () => mocks.listeners.delete(listener);
    },
  };
  return { replicatedEntriesTable: table, replicatedClassesTable: table };
});

const ROWS = ['a', 'b'].map(id =>
  fromAny<ResultsClassRow, unknown>({ id, phase: 'ready-to-release' })
);
const notice = () => mocks.listeners.forEach(listener => listener());
const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
const reads = () => mocks.unsynced.mock.calls.map(call => call[0]);

beforeEach(() => {
  vi.useFakeTimers();
  mocks.online = true;
  mocks.unsynced.mockReset().mockImplementation(async (id: string) => id === 'b');
});
afterEach(() => {
  vi.useRealTimers();
  mocks.listeners.clear();
});

describe('useClearToPostClassIds', () => {
  it('reads each class once, then retries only the held one', async () => {
    const { result } = renderHook(() => useClearToPostClassIds(ROWS));
    await wait(0);
    expect([...result.current]).toEqual(['a']);
    expect(reads()).toEqual(['a', 'b']);

    await wait(HELD_POST_RECHECK_MS);
    expect(reads()).toEqual(['a', 'b', 'b']);
  });

  it('forgets what it read while offline, and reads again before clearing anything', async () => {
    const { result, rerender } = renderHook(() => useClearToPostClassIds(ROWS));
    await wait(0);
    expect([...result.current]).toEqual(['a']);

    mocks.online = false;
    rerender();
    expect([...result.current]).toEqual([]);

    mocks.unsynced.mockImplementation(() => new Promise<boolean>(() => {}));
    mocks.online = true;
    rerender();
    expect([...result.current]).toEqual([]);
  });

  it('takes a burst of notices as one re-read of every class', async () => {
    renderHook(() => useClearToPostClassIds(ROWS));
    await wait(0);
    mocks.unsynced.mockClear();

    for (let i = 0; i < 20; i += 1) notice();
    await wait(HELD_POST_NOTICE_MS);
    expect(reads()).toEqual(['a', 'b']);
  });

  it('never runs two scans at once, and takes up a notice that lands during one', async () => {
    const pending: ((unsynced: boolean) => void)[] = [];
    mocks.unsynced.mockImplementation(() => new Promise<boolean>(done => pending.push(done)));
    renderHook(() => useClearToPostClassIds(ROWS));
    notice();
    await wait(HELD_POST_NOTICE_MS * 3);
    expect(reads()).toEqual(['a']);

    await act(async () => pending[0]?.(false));
    await act(async () => pending[1]?.(false));
    await wait(HELD_POST_NOTICE_MS);
    expect(reads()).toEqual(['a', 'b', 'a']);
  });
});
