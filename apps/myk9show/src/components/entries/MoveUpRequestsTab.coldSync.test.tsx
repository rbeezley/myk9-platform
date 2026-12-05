/**
 * MYK9-2668: a never-synced device's first read can lose the 3 s race against the
 * show's own sync. That is "still loading", not an error: the tab waits for the
 * sync and reads again by itself. A real failure keeps the error card.
 *
 * MYK9-2781: the error card is not the end. While it is up and the browser is
 * online, the tab re-reads quietly on a backoff, and at once when the browser
 * comes back online, so it recovers without a "Try again" press.
 */
import { onlineManager } from '@tanstack/react-query';
import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { COLD_SYNC_WAIT_MS } from './classChangeListData';
import { LIST_RECOVERY_DELAYS_MS } from './useListLoadRecovery';
import { MoveUpRequestsTab } from './MoveUpRequestsTab';

const REQUEST = {
  id: 'req-1',
  class_id: 'class-1',
  trial_id: 'trial-1',
  entry_status: 'move-up-requested',
  jump_height: null,
  special_requests: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  handler: 'Alice',
  armband: '1',
  dog: { id: 'dog-1', name: 'Fido', call_name: 'Fido' },
  class: { id: 'class-1', name: 'Novice A', class_number: '1', trial_id: 'trial-1' },
};
const NOT_LOADED = { name: 'DatabaseError', message: 'not finished loading' };

const mocks = vi.hoisted(() => ({
  pending: vi.fn(),
  synced: vi.fn(),
  sync: vi.fn(),
  details: vi.fn(),
}));

vi.mock('@/services/database/day-of-operations', () => ({
  getPendingMoveUpRequests: mocks.pending,
  getClassesWithCapacity: vi.fn().mockResolvedValue({ data: [], error: null }),
}));
vi.mock('@/services/database/trials', () => ({
  getTrialsByShow: vi.fn().mockResolvedValue({ data: [], error: null }),
}));
vi.mock('@/services/database/entries/classChangeRequests', async importActual => ({
  ...(await importActual<typeof import('@/services/database/entries/classChangeRequests')>()),
  getClassChangeRequestDetails: mocks.details,
  getRequestedClassesByIds: vi.fn().mockResolvedValue({}),
}));
vi.mock('@/services/replication/entriesShowSyncState', () => ({
  hasShowEntriesSynced: mocks.synced,
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: { sync: mocks.sync },
}));

beforeEach(() => {
  vi.clearAllMocks();
  onlineManager.setOnline(true);
  mocks.synced.mockResolvedValue(false);
  mocks.details.mockResolvedValue({
    'req-1': { entryId: 'req-1', targetClassId: null, reason: null, requestedAt: null },
  });
});

afterEach(() => {
  vi.useRealTimers();
  onlineManager.setOnline(true);
});

const ERROR_CARD = /Couldn.t load class changes/;

describe('MoveUpRequestsTab on a device that has never synced the show', () => {
  it('keeps loading while the show syncs, then reads again by itself', async () => {
    mocks.pending
      .mockResolvedValueOnce({ data: [], error: NOT_LOADED })
      .mockResolvedValue({ data: [REQUEST], error: null });
    mocks.sync.mockResolvedValue({ success: true });

    render(<MoveUpRequestsTab showId="show-1" />);

    expect(await screen.findByTestId('class-change-line')).toHaveTextContent('Novice A');
    expect(mocks.sync).toHaveBeenCalledWith('show-1');
    expect(mocks.pending).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Couldn.t load class changes/)).not.toBeInTheDocument();
  });

  it('reads again at once when the show finished syncing while the first read settled (MYK9-2781)', async () => {
    // Regression run 47470847433: the first read gave up on its 3 s sync wait, the
    // sync then finished, and the tab returned the failed read without reading again.
    mocks.synced.mockResolvedValueOnce(false).mockResolvedValue(true);
    mocks.pending
      .mockResolvedValueOnce({ data: [], error: NOT_LOADED })
      .mockResolvedValue({ data: [REQUEST], error: null });

    render(<MoveUpRequestsTab showId="show-1" />);

    expect(await screen.findByTestId('class-change-line')).toHaveTextContent('Novice A');
    expect(mocks.pending).toHaveBeenCalledTimes(2);
    expect(mocks.sync).not.toHaveBeenCalled();
    expect(screen.queryByText(ERROR_CARD)).not.toBeInTheDocument();
  });

  it('shows the error card with Try again when the sync itself fails', async () => {
    mocks.pending.mockResolvedValue({ data: [], error: NOT_LOADED });
    mocks.sync.mockResolvedValue({ success: false });

    render(<MoveUpRequestsTab showId="show-1" />);

    expect(await screen.findByText(/Couldn.t load class changes/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(mocks.pending).toHaveBeenCalledTimes(1);
  });

  it('gives up on a stalled sync after COLD_SYNC_WAIT_MS and shows the error card', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mocks.pending.mockResolvedValue({ data: [], error: NOT_LOADED });
      mocks.sync.mockReturnValue(new Promise(() => {}));

      render(<MoveUpRequestsTab showId="show-1" />);
      await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledWith('show-1'));
      expect(screen.queryByText(/Couldn.t load class changes/)).not.toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(COLD_SYNC_WAIT_MS);

      expect(await screen.findByText(/Couldn.t load class changes/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
      expect(mocks.pending).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the error card when the device is offline, without waiting on a sync', async () => {
    onlineManager.setOnline(false);
    mocks.pending.mockResolvedValue({ data: [], error: NOT_LOADED });

    render(<MoveUpRequestsTab showId="show-1" />);

    expect(await screen.findByText(/Couldn.t load class changes/)).toBeInTheDocument();
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it('shows the error card when the show already synced and the read still fails', async () => {
    mocks.synced.mockResolvedValue(true);
    mocks.pending.mockResolvedValue({ data: [], error: { name: 'DatabaseError', message: 'x' } });

    render(<MoveUpRequestsTab showId="show-1" />);

    expect(await screen.findByText(/Couldn.t load class changes/)).toBeInTheDocument();
    expect(mocks.sync).not.toHaveBeenCalled();
  });
});

describe('MoveUpRequestsTab recovers from the error card by itself (MYK9-2781)', () => {
  it('re-reads quietly after a fast sync failure and shows the list, with no Try again press', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.pending.mockResolvedValue({ data: [], error: NOT_LOADED });
    mocks.sync.mockResolvedValue({ success: false });

    render(<MoveUpRequestsTab showId="show-1" />);
    expect(await screen.findByText(ERROR_CARD)).toBeInTheDocument();
    expect(mocks.pending).toHaveBeenCalledTimes(1);

    // The show's data arrives later, by the tab's own next sync. Hold that sync
    // open to see what the secretary sees while the quiet re-read waits.
    let finishSync: (result: { success: boolean }) => void = () => {};
    mocks.sync.mockReturnValue(new Promise(resolve => (finishSync = resolve)));
    mocks.pending
      .mockResolvedValueOnce({ data: [], error: NOT_LOADED })
      .mockResolvedValue({ data: [REQUEST], error: null });
    await vi.advanceTimersByTimeAsync(LIST_RECOVERY_DELAYS_MS[0]);
    expect(mocks.sync).toHaveBeenCalledTimes(2);

    // While the re-read is waiting, the card and Try again stay, with no skeleton.
    expect(screen.getByText(ERROR_CARD)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading class changes' })).not.toBeInTheDocument();

    finishSync({ success: true });

    expect(await screen.findByTestId('class-change-line')).toHaveTextContent('Novice A');
    expect(screen.queryByText(ERROR_CARD)).not.toBeInTheDocument();
  });

  it('keeps the card and keeps trying, further apart, while reads still fail', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.synced.mockResolvedValue(true);
    mocks.pending.mockResolvedValue({ data: [], error: { name: 'DatabaseError', message: 'x' } });

    render(<MoveUpRequestsTab showId="show-1" />);
    expect(await screen.findByText(ERROR_CARD)).toBeInTheDocument();
    expect(mocks.pending).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(LIST_RECOVERY_DELAYS_MS[0]);
    expect(mocks.pending).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(LIST_RECOVERY_DELAYS_MS[1] - 100);
    expect(mocks.pending).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(100);
    expect(mocks.pending).toHaveBeenCalledTimes(3);

    expect(screen.getByText(ERROR_CARD)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('does not re-read while offline, and re-reads at once when the browser comes back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onlineManager.setOnline(false);
    mocks.pending.mockResolvedValue({ data: [], error: NOT_LOADED });

    render(<MoveUpRequestsTab showId="show-1" />);
    expect(await screen.findByText(ERROR_CARD)).toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(LIST_RECOVERY_DELAYS_MS[3] * 2);
    expect(mocks.pending).toHaveBeenCalledTimes(1);

    mocks.synced.mockResolvedValue(true);
    mocks.pending.mockResolvedValue({ data: [REQUEST], error: null });
    act(() => onlineManager.setOnline(true));

    expect(await screen.findByTestId('class-change-line')).toHaveTextContent('Novice A');
    expect(mocks.pending).toHaveBeenCalledTimes(2);
  });

  it('stops re-reading once the tab is closed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.synced.mockResolvedValue(true);
    mocks.pending.mockResolvedValue({ data: [], error: { name: 'DatabaseError', message: 'x' } });

    const { unmount } = render(<MoveUpRequestsTab showId="show-1" />);
    expect(await screen.findByText(ERROR_CARD)).toBeInTheDocument();
    unmount();

    await vi.advanceTimersByTimeAsync(LIST_RECOVERY_DELAYS_MS[3] * 3);
    expect(mocks.pending).toHaveBeenCalledTimes(1);
  });
});
