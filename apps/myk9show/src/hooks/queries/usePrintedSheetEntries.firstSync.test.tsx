/**
 * MYK9-3643: while a show's first sync is running, the printed-sheet read waits for it instead of
 * downloading the whole show on every replica notice.
 */
import { act, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { replicatedEntriesTable } from '@/services/replication';
import { render } from '@/test/utils/testUtils';
import { usePrintedSheetEntries } from './usePrintedSheetEntries';

const mocks = vi.hoisted(() => ({ read: vi.fn(), synced: vi.fn() }));

vi.mock('@/services/database/entries', () => ({
  getEntriesByShowFromReplication: mocks.read,
}));
vi.mock('@/services/replication/entriesShowSyncState', () => ({
  hasShowEntriesSynced: mocks.synced,
}));
vi.mock('@/services/database/trials', () => ({
  getTrialsByShow: async () => ({ data: [], error: null }),
}));

function Probe() {
  usePrintedSheetEntries('show-1');
  return null;
}

describe('printed-sheet read during a first sync', () => {
  let finishSync: () => void;
  let notices: Array<() => void>;

  beforeEach(() => {
    notices = [];
    mocks.read.mockReset().mockResolvedValue({ data: [], error: null });
    mocks.synced.mockReset().mockResolvedValue(false);
    const sync = new Promise<void>(resolve => (finishSync = resolve));
    vi.spyOn(replicatedEntriesTable, 'whenShowSyncSettles').mockReturnValue(sync);
    vi.spyOn(replicatedEntriesTable, 'subscribe').mockImplementation(listener => {
      notices.push(listener as () => void);
      return () => undefined;
    });
  });

  afterEach(() => {
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
  });

  const notify = async () => {
    await act(async () => {
      notices.forEach(notice => notice());
      await new Promise(resolve => setTimeout(resolve, 600));
    });
  };

  it('reads once, after the sync, however many notices arrive meanwhile', async () => {
    render(<Probe />);
    await notify();
    await notify();
    expect(mocks.read).not.toHaveBeenCalled();

    await act(async () => finishSync());

    await waitFor(() => expect(mocks.read).toHaveBeenCalled());
    expect(mocks.read).toHaveBeenCalledTimes(1);
  });

  it('after a first answer, later notices during the sync add one read, not one each', async () => {
    vi.mocked(replicatedEntriesTable.whenShowSyncSettles).mockReturnValueOnce(null);
    render(<Probe />);
    await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(1));

    await notify();
    await notify();
    await notify();
    expect(mocks.read).toHaveBeenCalledTimes(1);

    await act(async () => finishSync());

    await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(2));
  });

  // MYK9-3643: Safari 14.1 to 15.3 has AbortSignal but not throwIfAborted.
  it('reads on a browser without AbortSignal.throwIfAborted', async () => {
    const original = AbortSignal.prototype.throwIfAborted;
    Reflect.deleteProperty(AbortSignal.prototype, 'throwIfAborted');
    try {
      vi.mocked(replicatedEntriesTable.whenShowSyncSettles).mockReturnValue(null);
      render(<Probe />);
      await waitFor(() => expect(mocks.read).toHaveBeenCalledWith('show-1'));
    } finally {
      AbortSignal.prototype.throwIfAborted = original;
    }
  });

  it.each([
    ['the show has synced before', () => mocks.synced.mockResolvedValue(true)],
    ['the device is offline', () => onlineManager.setOnline(false)],
  ])('does not wait when %s', async (_name, arrange) => {
    arrange();
    render(<Probe />);
    await waitFor(() => expect(mocks.read).toHaveBeenCalledWith('show-1'));
  });
});
