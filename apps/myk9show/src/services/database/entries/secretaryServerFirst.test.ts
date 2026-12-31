import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ownership: vi.fn(),
  rows: vi.fn(),
  pending: vi.fn(),
  synced: vi.fn(),
  serverRead: vi.fn(),
  hydrate: vi.fn(),
  reachable: vi.fn(),
}));

vi.mock('@/services/replication/scopeAccountStamp', () => ({ getScopeOwnership: h.ownership }));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: { getEntriesByShow: h.rows, hasPendingWritesForShow: h.pending },
}));
vi.mock('@/services/replication/entriesShowSyncState', () => ({ hasShowEntriesSynced: h.synced }));
vi.mock('@/lib/serverReachability', () => ({ isServerReachableNow: h.reachable }));
vi.mock('./secretaryPostgrest', () => ({ postgrestGetSecretaryEntriesForShow: h.serverRead }));
vi.mock('./secretaryReadHydration', () => ({ hydrateSecretaryEntriesForShow: h.hydrate }));

import { readServerEntriesWhileSaving } from './secretaryServerFirst';

const ROWS = [{ id: 'entry-1' }];
// Each test uses its own show: one save per show runs at a time, module-wide.
let show = 0;
const nextShow = () => `show-${++show}`;
const read = (showId: string, onSaved = vi.fn()) =>
  readServerEntriesWhileSaving(showId, 0, onSaved);

beforeEach(() => {
  vi.resetAllMocks();
  h.ownership.mockResolvedValue('never-synced');
  h.rows.mockResolvedValue([]);
  h.pending.mockResolvedValue(false);
  h.synced.mockResolvedValue(true);
  h.serverRead.mockResolvedValue({ data: ROWS, error: null });
  h.hydrate.mockResolvedValue(ROWS);
  h.reachable.mockReturnValue(true);
});

describe('readServerEntriesWhileSaving (MYK9-3860)', () => {
  it('answers with the server rows without waiting for the save, then says it landed', async () => {
    let finishSave!: () => void;
    h.hydrate.mockReturnValue(new Promise<void>(resolve => (finishSave = resolve)));
    const onSaved = vi.fn();
    const showId = nextShow();

    await expect(read(showId, onSaved)).resolves.toEqual(ROWS);
    expect(h.hydrate).toHaveBeenCalledWith(showId, 0);
    expect(onSaved).not.toHaveBeenCalled();

    finishSave();
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it('stays quiet when the save fails, so the screen does not read in a loop', async () => {
    h.synced.mockResolvedValue(false);
    const onSaved = vi.fn();
    await read(nextShow(), onSaved);
    await vi.waitFor(() => expect(h.synced).toHaveBeenCalled());
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('runs one save per show while reads repeat', async () => {
    h.hydrate.mockReturnValue(new Promise(() => {}));
    const showId = nextShow();
    await read(showId);
    await read(showId);
    expect(h.hydrate).toHaveBeenCalledTimes(1);
  });

  it.each(['owned', 'foreign', 'unreadable'])(
    'reads the normal way when the device copy is %s',
    async ownership => {
      h.ownership.mockResolvedValue(ownership);
      await expect(read(nextShow())).resolves.toBeNull();
      expect(h.serverRead).not.toHaveBeenCalled();
    }
  );

  it('drops the server answer when a write reached the device while it was on its way', async () => {
    h.serverRead.mockImplementation(async () => {
      h.rows.mockResolvedValue([{ id: 'entry-1', check_in_status: 'checked-in' }]);
      return { data: ROWS, error: null };
    });
    await expect(read(nextShow())).resolves.toBeNull();
  });

  it('drops the server answer when a delete is waiting to upload', async () => {
    h.pending.mockResolvedValue(true);
    await expect(read(nextShow())).resolves.toBeNull();
  });

  it('does not treat an empty server answer as an empty show', async () => {
    h.serverRead.mockResolvedValue({ data: [], error: null });
    await expect(read(nextShow())).resolves.toBeNull();
  });

  it('reads the normal way when the server read fails', async () => {
    h.serverRead.mockRejectedValue(new Error('network'));
    await expect(read(nextShow())).resolves.toBeNull();
  });

  it('does nothing when the server cannot be reached', async () => {
    h.reachable.mockReturnValue(false);
    await expect(read(nextShow())).resolves.toBeNull();
    expect(h.serverRead).not.toHaveBeenCalled();
    expect(h.hydrate).not.toHaveBeenCalled();
  });
});
