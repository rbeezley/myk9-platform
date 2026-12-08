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
  it('keeps each entered show once, and skips shows that are over', () => {
    const rows = [
      row('a', '2026-12-10'),
      row('a', '2026-12-10'),
      row('b', '2026-12-08'),
      row('old', '2026-11-30'),
      row('nodate'),
      row(null, '2027-01-01'),
    ];
    expect(pickShowsToSaveOffline(rows, '2026-12-08')).toEqual(['a', 'b', 'nodate']);
  });

  it('caps the number of shows', () => {
    const rows = Array.from({ length: 20 }, (_, i) => row(`s${i}`, '2027-01-01'));
    expect(pickShowsToSaveOffline(rows, '2026-12-08')).toHaveLength(MAX_SHOWS_SAVED_OFFLINE);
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
