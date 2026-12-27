import { beforeEach, describe, expect, it, vi } from 'vitest';
import { noteArmbandCatchUp, takeArmbandCatchUp } from '@/services/database/entries/armbandCatchUp';
import { syncAtShowData } from '@/features/at-show/atShowDataAdapter';
import {
  MAX_SHOWS_SAVED_OFFLINE,
  RETRY_DELAYS_MS,
  SAVED_SHOW_FRESH_MS,
  pickShowsToSaveOffline,
  resetSavedShowsForTests,
  saveEnteredShowsOffline,
} from './saveEnteredShowsOffline';

const { armbandsSync, account, entriesSynced } = vi.hoisted(() => ({
  armbandsSync: vi.fn(),
  account: { id: 'acct-1' as string | null },
  entriesSynced: vi.fn(),
}));

vi.mock('@/features/at-show/atShowDataAdapter', () => ({ syncAtShowData: vi.fn() }));
vi.mock('@/services/replication', () => ({
  replicatedArmbandsTable: { sync: armbandsSync },
  // The show row is on the device; saveEnteredShowsOffline.structure.test.ts covers when it is not.
  replicatedShowsTable: { getShowById: async (id: string) => ({ id }), pullShowById: vi.fn() },
}));
vi.mock('@/features/offline-readiness/showStructureScopes', () => ({
  gatherShowStructureScopes: async () => ({
    show: { hydrated: true },
    trials: { hydrated: true },
    classes: { hydrated: true },
  }),
}));
vi.mock('@/services/replication/attendedShowsFilter', () => ({
  getSyncAccountId: () => account.id,
}));
vi.mock('@/services/LoggingService', () => ({ logger: { warn: vi.fn() } }));
vi.mock('@/services/replication/entriesShowSyncState', () => ({
  hasShowEntriesSynced: entriesSynced,
}));

// File-level, so a shuffled run of the describe blocks never inherits a saved mark or account.
beforeEach(() => {
  vi.useRealTimers();
  account.id = 'acct-1';
  resetSavedShowsForTests();
  localStorage.clear();
  entriesSynced.mockReset();
  entriesSynced.mockResolvedValue(true);
});

const row = (showId: unknown, endDate?: string | null) => ({
  show_id: showId,
  show: endDate === undefined ? null : { end_date: endDate },
});

describe('pickShowsToSaveOffline', () => {
  it('keeps each entered show once, nearest first, and skips shows that are over', () => {
    const rows = [
      row('late', '2026-12-20'),
      row('a', '2026-12-10'),
      row('a', '2026-12-10'),
      row('b', '2026-12-08'),
      row('old', '2026-11-30'),
      row('nodate', null),
      row(null, '2027-01-01'),
    ];
    expect(pickShowsToSaveOffline(rows, '2026-12-08')).toEqual(['b', 'nodate', 'a', 'late']);
  });

  // MYK9-3357: production's demo exhibitor had 14 deleted or draft shows. Ranked as "running
  // now", they filled every slot, and no published show was saved.
  it('never lets a show the account cannot read take a slot from one it can', () => {
    const unreadable = Array.from({ length: MAX_SHOWS_SAVED_OFFLINE }, (_, i) => row(`gone${i}`));
    const rows = [...unreadable, row('today', '2026-12-27'), row('next', '2027-02-06')];
    const picked = pickShowsToSaveOffline(rows, '2026-12-21');
    expect(picked.slice(0, 2)).toEqual(['today', 'next']);
    expect(picked).toHaveLength(MAX_SHOWS_SAVED_OFFLINE);
  });

  it('keeps the nearest shows when the cap bites, whatever order the rows arrive in', () => {
    const rows = Array.from({ length: 10 }, (_, i) => row(`s${i}`, `2027-01-${20 - i}`));
    const picked = pickShowsToSaveOffline(rows, '2026-12-08');
    expect(picked).toHaveLength(MAX_SHOWS_SAVED_OFFLINE);
    expect(picked[0]).toBe('s9');
    expect(picked).not.toContain('s0');
  });

  it('ranks a deleted or draft show with a live entry ahead of one with only removed entries', () => {
    const rows = [
      { show_id: 'removed', show: null, deleted_at: '2026-12-01T00:00:00Z' },
      { show_id: 'deleted', show: { end_date: '2027-01-01', deleted_at: '2026-12-01' } },
      row('draft'),
      row('live', '2027-02-06'),
    ];
    const picked = pickShowsToSaveOffline(rows, '2026-12-21');
    expect(picked[0]).toBe('live');
    expect(picked[picked.length - 1]).toBe('removed');
  });
});

describe('saveEnteredShowsOffline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    armbandsSync.mockResolvedValue({ success: true });
  });

  it('syncs each picked show through the at-show sync', async () => {
    (syncAtShowData as ReturnType<typeof vi.fn>).mockResolvedValue({});
    saveEnteredShowsOffline(
      [row('a', '2026-12-10'), row('b', '2026-12-09')],
      new Date('2026-12-08')
    );
    await vi.waitFor(() => expect(syncAtShowData).toHaveBeenCalledTimes(2));
    expect(syncAtShowData).toHaveBeenCalledWith('a', { skipArmbands: true });
    expect(syncAtShowData).toHaveBeenCalledWith('b', { skipArmbands: true });
  });

  it('refreshes the account armbands once for six shows, after the last one', async () => {
    (syncAtShowData as ReturnType<typeof vi.fn>).mockResolvedValue({});
    saveEnteredShowsOffline(
      Array.from({ length: 6 }, (_, i) => row(`s${i}`, `2026-12-${10 + i}`)),
      new Date('2026-12-08')
    );
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    expect(syncAtShowData).toHaveBeenCalledTimes(6);
    expect(
      Math.max(...(syncAtShowData as ReturnType<typeof vi.fn>).mock.invocationCallOrder)
    ).toBeLessThan(armbandsSync.mock.invocationCallOrder[0] as number);
  });

  it('reuses the armband catch-up the same read started instead of a second refresh (MYK9-3216)', async () => {
    (syncAtShowData as ReturnType<typeof vi.fn>).mockResolvedValue({});
    noteArmbandCatchUp(Promise.resolve(true), 'acct-1', ['a']);
    saveEnteredShowsOffline([row('a', '2026-12-10')], new Date('2026-12-08'));
    await vi.waitFor(() => expect(syncAtShowData).toHaveBeenCalledTimes(1));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(armbandsSync).not.toHaveBeenCalled();
  });

  it('retries the armbands itself when the catch-up failed', async () => {
    (syncAtShowData as ReturnType<typeof vi.fn>).mockResolvedValue({});
    noteArmbandCatchUp(Promise.resolve(false), 'acct-1', ['a']);
    saveEnteredShowsOffline([row('a', '2026-12-10')], new Date('2026-12-08'));
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
  });

  it('does not reuse a catch-up from another account or one that missed a show', async () => {
    (syncAtShowData as ReturnType<typeof vi.fn>).mockResolvedValue({});
    noteArmbandCatchUp(Promise.resolve(true), 'acct-2', ['a']);
    saveEnteredShowsOffline([row('a', '2026-12-10')], new Date('2026-12-08'));
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    armbandsSync.mockClear();
    noteArmbandCatchUp(Promise.resolve(true), 'acct-1', ['a']);
    saveEnteredShowsOffline(
      [row('a', '2026-12-10'), row('b', '2026-12-11')],
      new Date('2026-12-08')
    );
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
  });

  it('drops the handle even when no show qualifies', async () => {
    noteArmbandCatchUp(Promise.resolve(true), 'acct-1', ['a']);
    saveEnteredShowsOffline([], new Date('2026-12-08'));
    expect(takeArmbandCatchUp('acct-1', ['a'])).toBeNull();
  });

  it('does not reuse a catch-up from an earlier read', async () => {
    (syncAtShowData as ReturnType<typeof vi.fn>).mockResolvedValue({});
    noteArmbandCatchUp(Promise.resolve(true), 'acct-1', ['a'], Date.now() - 60_000);
    saveEnteredShowsOffline([row('a', '2026-12-10')], new Date('2026-12-08'));
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
  });

  it('still refreshes the armbands when a show fails, and never when no show qualifies', async () => {
    (syncAtShowData as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('offline'));
    saveEnteredShowsOffline([row('a', '2026-12-10')], new Date('2026-12-08'));
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    armbandsSync.mockClear();
    saveEnteredShowsOffline([row('old', '2026-11-01')], new Date('2026-12-08'));
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(armbandsSync).not.toHaveBeenCalled();
  });

  it('never throws when a sync rejects', async () => {
    (syncAtShowData as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('offline'));
    expect(() => saveEnteredShowsOffline([row('a')], new Date('2026-12-08'))).not.toThrow();
    await vi.waitFor(() => expect(syncAtShowData).toHaveBeenCalledTimes(1));
  });
});

describe("saveEnteredShowsOffline on a show's last day", () => {
  it('still saves a show that ends today at a US venue, though UTC is already tomorrow', async () => {
    (syncAtShowData as ReturnType<typeof vi.fn>).mockResolvedValue({});
    // 8pm Central on Dec 8 is 02:00 UTC on Dec 9.
    saveEnteredShowsOffline([row('last-day', '2026-12-08')], new Date('2026-12-09T02:00:00Z'));
    await vi.waitFor(() =>
      expect(syncAtShowData).toHaveBeenCalledWith('last-day', { skipArmbands: true })
    );
  });
});

describe('saveEnteredShowsOffline ordering', () => {
  it('starts each show only after the one before has settled', async () => {
    let finishFirst: (value: unknown) => void = () => {};
    (syncAtShowData as ReturnType<typeof vi.fn>)
      .mockReturnValueOnce(new Promise(resolve => (finishFirst = resolve)))
      .mockResolvedValue({});
    saveEnteredShowsOffline(
      [row('a', '2026-12-10'), row('b', '2026-12-11')],
      new Date('2026-12-08')
    );
    await vi.waitFor(() => expect(syncAtShowData).toHaveBeenCalledTimes(1));
    expect(syncAtShowData).toHaveBeenCalledWith('a', { skipArmbands: true });
    finishFirst({});
    await vi.waitFor(() =>
      expect(syncAtShowData).toHaveBeenCalledWith('b', { skipArmbands: true })
    );
  });
});

describe('saveEnteredShowsOffline skips a show saved moments ago (MYK9-3275)', () => {
  const sync = syncAtShowData as ReturnType<typeof vi.fn>;
  const showDay = new Date('2026-12-08');

  beforeEach(() => {
    vi.clearAllMocks();
    armbandsSync.mockResolvedValue({ success: true });
  });

  it('does not save a show again on the next read once it fully arrived', async () => {
    sync.mockResolvedValue({ success: true });
    saveEnteredShowsOffline([row('a', '2026-12-10'), row('b', '2026-12-11')], showDay);
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    sync.mockClear();
    armbandsSync.mockClear();

    saveEnteredShowsOffline([row('a', '2026-12-10'), row('b', '2026-12-11')], showDay);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(sync).not.toHaveBeenCalled();
    expect(armbandsSync).not.toHaveBeenCalled();
  });

  it('remembers the save across a reload (storage), not only in memory', async () => {
    sync.mockResolvedValue({ success: true });
    saveEnteredShowsOffline([row('a', '2026-12-10')], showDay);
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    resetSavedShowsForTests();
    sync.mockClear();

    saveEnteredShowsOffline([row('a', '2026-12-10')], showDay);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(sync).not.toHaveBeenCalled();
  });

  it('saves a show again at once when its entries are no longer on the device (cleared cache)', async () => {
    sync.mockResolvedValue({ success: true });
    saveEnteredShowsOffline([row('a', '2026-12-10')], showDay);
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    sync.mockClear();

    entriesSynced.mockResolvedValue(false);
    saveEnteredShowsOffline([row('a', '2026-12-10')], showDay);
    await vi.waitFor(() => expect(sync).toHaveBeenCalledWith('a', { skipArmbands: true }));
    expect(entriesSynced).toHaveBeenCalledWith('a');
  });

  it('saves only the shows that were not saved, e.g. a newly entered one', async () => {
    sync.mockResolvedValue({ success: true });
    saveEnteredShowsOffline([row('a', '2026-12-10')], showDay);
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    sync.mockClear();

    saveEnteredShowsOffline([row('a', '2026-12-10'), row('new', '2026-12-12')], showDay);
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
    expect(sync).toHaveBeenCalledWith('new', { skipArmbands: true });
  });

  it('saves a saved show again when the server rows for it changed (new, edited or gone entry)', async () => {
    const entry = (id: string, updatedAt: string, status = 'confirmed') => ({
      ...row('a', '2026-12-10'),
      id,
      updated_at: updatedAt,
      entry_status: status,
      class_id: 'c1',
    });
    const reads = [
      [entry('e1', 't1')],
      [entry('e1', 't1'), entry('e2', 't1')],
      [entry('e1', 't2'), entry('e2', 't1')],
      [entry('e1', 't2', 'withdrawn'), entry('e2', 't1')],
      [entry('e2', 't1')],
    ];
    sync.mockResolvedValue({ success: true });
    for (const [n, rows] of reads.entries()) {
      sync.mockClear();
      saveEnteredShowsOffline(rows, showDay);
      await vi.waitFor(() =>
        expect(sync, `read ${n}`).toHaveBeenCalledWith('a', { skipArmbands: true })
      );
      await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(n + 1));
    }

    // The same rows again, in another order: nothing changed, so no save.
    sync.mockClear();
    saveEnteredShowsOffline([entry('e2', 't1')], showDay);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(sync).not.toHaveBeenCalled();
  });

  it('saves again a show whose save failed, fell short or threw', async () => {
    sync
      .mockResolvedValueOnce({ success: false })
      .mockResolvedValueOnce({ success: false, shortOnly: true })
      .mockRejectedValueOnce(new Error('offline'));
    saveEnteredShowsOffline(
      [row('a', '2026-12-10'), row('b', '2026-12-11'), row('c', '2026-12-12')],
      showDay
    );
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    sync.mockClear();
    sync.mockResolvedValue({ success: true });

    saveEnteredShowsOffline(
      [row('a', '2026-12-10'), row('b', '2026-12-11'), row('c', '2026-12-12')],
      showDay
    );
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(3));
  });

  it('saves the show again once the mark is older than the fresh window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
    sync.mockResolvedValue({ success: true });
    saveEnteredShowsOffline([row('a', '2026-12-10')], showDay);
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    sync.mockClear();

    vi.setSystemTime(new Date(Date.now() + SAVED_SHOW_FRESH_MS));
    saveEnteredShowsOffline([row('a', '2026-12-10')], showDay);
    await vi.waitFor(() => expect(sync).toHaveBeenCalledWith('a', { skipArmbands: true }));
    vi.useRealTimers();
  });

  it('never skips for another account, and records nothing when the account is unknown', async () => {
    sync.mockResolvedValue({ success: true });
    saveEnteredShowsOffline([row('a', '2026-12-10')], showDay);
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    sync.mockClear();

    account.id = 'acct-2';
    saveEnteredShowsOffline([row('a', '2026-12-10')], showDay);
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(1));

    account.id = null;
    sync.mockClear();
    saveEnteredShowsOffline([row('b', '2026-12-11')], showDay);
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
    sync.mockClear();
    saveEnteredShowsOffline([row('b', '2026-12-11')], showDay);
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
  });

  it('does not mark a show saved when the account changed while it saved', async () => {
    let finish: (value: unknown) => void = () => {};
    sync.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
    saveEnteredShowsOffline([row('a', '2026-12-10')], showDay);
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
    account.id = 'acct-2';
    finish({ success: true });
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));

    account.id = 'acct-1';
    sync.mockClear();
    sync.mockResolvedValue({ success: true });
    saveEnteredShowsOffline([row('a', '2026-12-10')], showDay);
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
  });
});

// MYK9-3636: on a busy device the first show's sync can fail, and an exhibitor who opens My Shows
// once and then loses signal has no later read to try it again.
describe('saveEnteredShowsOffline tries a failed show again while the page stays open', () => {
  const sync = syncAtShowData as ReturnType<typeof vi.fn>;
  const rows = [row('a', '2026-12-10'), row('b', '2026-12-11')];
  const now = new Date('2026-12-08');
  const callsFor = (id: string) => sync.mock.calls.filter(([showId]) => showId === id).length;
  /** Past any one wait, jitter included. */
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms * 1.5);
  const failFirst = () =>
    sync.mockImplementation(async (id: string) => ({
      success: id !== 'a' || callsFor('a') > 1,
    }));

  beforeEach(() => {
    vi.clearAllMocks();
    armbandsSync.mockResolvedValue({ success: true });
    vi.useFakeTimers();
  });

  it('retries only the show that did not arrive, then stops once it has', async () => {
    failFirst();
    saveEnteredShowsOffline(rows, now);
    await pass(RETRY_DELAYS_MS[0]!);
    expect(callsFor('a')).toBe(2);
    expect(callsFor('b')).toBe(1);
    await pass(60 * 60 * 1000);
    expect(sync).toHaveBeenCalledTimes(3);
  });

  it('gives up after the last wait when the show keeps failing', async () => {
    sync.mockRejectedValue(new Error('offline'));
    saveEnteredShowsOffline([rows[0]!], now);
    await pass(60 * 60 * 1000);
    expect(sync).toHaveBeenCalledTimes(1 + RETRY_DELAYS_MS.length);
  });

  it('drops the retry when another account has signed in', async () => {
    failFirst();
    saveEnteredShowsOffline(rows, now);
    await vi.advanceTimersByTimeAsync(0);
    account.id = 'acct-2';
    await pass(60 * 60 * 1000);
    expect(callsFor('a')).toBe(1);
  });

  it('lets a newer read replace the retry, so a show is not tried twice over', async () => {
    failFirst();
    saveEnteredShowsOffline(rows, now);
    await vi.advanceTimersByTimeAsync(0);
    saveEnteredShowsOffline(rows, now);
    await pass(60 * 60 * 1000);
    expect(callsFor('a')).toBe(2);
    expect(callsFor('b')).toBe(1);
  });
});
