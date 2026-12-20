import { beforeEach, describe, expect, it, vi } from 'vitest';
import { noteArmbandCatchUp, takeArmbandCatchUp } from '@/services/database/entries/armbandCatchUp';
import { syncAtShowData } from '@/features/at-show/atShowDataAdapter';
import {
  MAX_SHOWS_SAVED_OFFLINE,
  pickShowsToSaveOffline,
  saveEnteredShowsOffline,
} from './saveEnteredShowsOffline';

const { armbandsSync } = vi.hoisted(() => ({ armbandsSync: vi.fn() }));

vi.mock('@/features/at-show/atShowDataAdapter', () => ({ syncAtShowData: vi.fn() }));
vi.mock('@/services/replication', () => ({
  replicatedArmbandsTable: { sync: armbandsSync },
}));
vi.mock('@/services/replication/attendedShowsFilter', () => ({ getSyncAccountId: () => 'acct-1' }));
vi.mock('@/services/LoggingService', () => ({ logger: { warn: vi.fn() } }));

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
      row('nodate'),
      row(null, '2027-01-01'),
    ];
    expect(pickShowsToSaveOffline(rows, '2026-12-08')).toEqual(['b', 'nodate', 'a', 'late']);
  });

  it('keeps the nearest shows when the cap bites, whatever order the rows arrive in', () => {
    const rows = Array.from({ length: 10 }, (_, i) => row(`s${i}`, `2027-01-${20 - i}`));
    const picked = pickShowsToSaveOffline(rows, '2026-12-08');
    expect(picked).toHaveLength(MAX_SHOWS_SAVED_OFFLINE);
    expect(picked[0]).toBe('s9');
    expect(picked).not.toContain('s0');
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
