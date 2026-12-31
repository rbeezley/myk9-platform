import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ownership: vi.fn(),
  unsaved: vi.fn(),
  serverRead: vi.fn(),
  hydrate: vi.fn(),
  reachable: vi.fn(),
}));

vi.mock('@/services/replication/scopeAccountStamp', () => ({ getScopeOwnership: h.ownership }));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {},
}));
vi.mock('@/services/replication/entriesShowSyncState', () => ({
  hasUnsavedLocalEntryWrites: h.unsaved,
}));
vi.mock('@/lib/serverReachability', () => ({ isServerReachableNow: h.reachable }));
vi.mock('./secretaryPostgrest', () => ({ postgrestGetSecretaryEntriesForShow: h.serverRead }));
vi.mock('./secretaryReadHydration', () => ({ hydrateSecretaryEntriesForShow: h.hydrate }));

import { readServerEntriesWhileSaving } from './secretaryServerFirst';

const ROWS = [{ id: 'entry-1' }];
const SAVED_ROWS = [{ id: 'entry-1', from: 'device' }];
const never = () => new Promise<never>(() => {});
// Each test uses its own show: one save per show runs at a time, module-wide.
let show = 0;
const nextShow = () => `show-${++show}`;
const read = (showId: string, onSaved = vi.fn()) =>
  readServerEntriesWhileSaving(showId, 0, onSaved);

beforeEach(() => {
  vi.resetAllMocks();
  h.ownership.mockResolvedValue('never-synced');
  h.unsaved.mockResolvedValue(false);
  h.serverRead.mockResolvedValue({ data: ROWS, error: null });
  h.hydrate.mockImplementation(never);
  h.reachable.mockReturnValue(true);
});

describe('readServerEntriesWhileSaving (MYK9-3860)', () => {
  it('answers with the server rows without waiting for the save, then says it landed', async () => {
    let finishSave!: () => void;
    h.hydrate.mockReturnValue(new Promise(resolve => (finishSave = () => resolve(SAVED_ROWS))));
    const onSaved = vi.fn();
    const showId = nextShow();

    await expect(read(showId, onSaved)).resolves.toEqual(ROWS);
    expect(h.hydrate).toHaveBeenCalledWith(showId, 0);
    expect(onSaved).not.toHaveBeenCalled();

    finishSave();
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it('does not wait for a slow server once the device copy is complete', async () => {
    h.serverRead.mockImplementation(never);
    h.hydrate.mockResolvedValue(SAVED_ROWS);
    const onSaved = vi.fn();
    await expect(read(nextShow(), onSaved)).resolves.toEqual(SAVED_ROWS);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('keeps answering from the server while a part-saved show is still saving', async () => {
    h.hydrate.mockImplementation(never);
    const showId = nextShow();
    await read(showId);
    // The entries landed; their trials and classes have not.
    h.ownership.mockResolvedValue('owned');
    await expect(read(showId)).resolves.toEqual(ROWS);
    expect(h.hydrate).toHaveBeenCalledTimes(1);
  });

  it('retries a failed save a few times, then reads the normal way', async () => {
    h.hydrate.mockResolvedValue(null);
    const onSaved = vi.fn();
    const showId = nextShow();
    const settled = () => new Promise(resolve => setTimeout(resolve, 0));
    await expect(read(showId, onSaved)).resolves.toEqual(ROWS);
    await settled();
    h.ownership.mockResolvedValue('owned');
    await expect(read(showId, onSaved)).resolves.toEqual(ROWS);
    await settled();
    await expect(read(showId, onSaved)).resolves.toEqual(ROWS);
    await settled();
    await expect(read(showId, onSaved)).resolves.toBeNull();
    expect(h.hydrate).toHaveBeenCalledTimes(3);
    expect(onSaved).not.toHaveBeenCalled();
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
    h.hydrate.mockImplementation(never);
    h.serverRead.mockImplementation(async () => {
      h.unsaved.mockResolvedValue(true);
      return { data: ROWS, error: null };
    });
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
