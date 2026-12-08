import { beforeEach, describe, expect, it, vi } from 'vitest';
import { syncAtShowData } from '@/features/at-show/atShowDataAdapter';
import {
  MAX_SHOWS_SAVED_OFFLINE,
  pickShowsToSaveOffline,
  saveEnteredShowsOffline,
} from './saveEnteredShowsOffline';

vi.mock('@/features/at-show/atShowDataAdapter', () => ({ syncAtShowData: vi.fn() }));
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
  });

  it('syncs each picked show through the at-show sync', async () => {
    (syncAtShowData as ReturnType<typeof vi.fn>).mockResolvedValue({});
    saveEnteredShowsOffline(
      [row('a', '2026-12-10'), row('b', '2026-12-09')],
      new Date('2026-12-08')
    );
    await vi.waitFor(() => expect(syncAtShowData).toHaveBeenCalledTimes(2));
    expect(syncAtShowData).toHaveBeenCalledWith('a');
    expect(syncAtShowData).toHaveBeenCalledWith('b');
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
    await vi.waitFor(() => expect(syncAtShowData).toHaveBeenCalledWith('last-day'));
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
    expect(syncAtShowData).toHaveBeenCalledWith('a');
    finishFirst({});
    await vi.waitFor(() => expect(syncAtShowData).toHaveBeenCalledWith('b'));
  });
});
