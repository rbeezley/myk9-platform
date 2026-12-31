import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ownership: vi.fn(),
  unsaved: vi.fn(),
  serverRead: vi.fn(),
  reachable: vi.fn(),
}));

vi.mock('@/services/replication/scopeAccountStamp', () => ({ getScopeOwnership: h.ownership }));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({ replicatedEntriesTable: {} }));
vi.mock('@/services/replication/entriesShowSyncState', () => ({
  hasUnsavedLocalEntryWrites: h.unsaved,
}));
vi.mock('@/lib/serverReachability', () => ({ isServerReachableNow: h.reachable }));
vi.mock('./secretaryPostgrest', () => ({ postgrestGetSecretaryEntriesForShow: h.serverRead }));

import { readFirstOpenEntries } from './secretaryServerFirst';

const ROWS = [{ id: 'entry-1' }];

beforeEach(() => {
  vi.resetAllMocks();
  h.ownership.mockResolvedValue('never-synced');
  h.unsaved.mockResolvedValue(false);
  h.serverRead.mockResolvedValue({ data: ROWS, error: null });
  h.reachable.mockReturnValue(true);
});

describe('readFirstOpenEntries (MYK9-3860)', () => {
  it('gives the server rows for a show this device has never saved', async () => {
    await expect(readFirstOpenEntries('show-1')).resolves.toEqual(ROWS);
  });

  it.each(['owned', 'foreign', 'unreadable'])(
    'previews nothing when the device copy is %s',
    async ownership => {
      h.ownership.mockResolvedValue(ownership);
      await expect(readFirstOpenEntries('show-1')).resolves.toBeNull();
      expect(h.serverRead).not.toHaveBeenCalled();
    }
  );

  it('keeps the preview on screen when a write reached the device meanwhile', async () => {
    h.serverRead.mockImplementation(async () => {
      h.unsaved.mockResolvedValue(true);
      return { data: ROWS, error: null };
    });
    await expect(readFirstOpenEntries('show-1')).rejects.toThrow('unsaved entry change');
  });

  it('does not preview an empty show', async () => {
    h.serverRead.mockResolvedValue({ data: [], error: null });
    await expect(readFirstOpenEntries('show-1')).resolves.toBeNull();
  });

  it('previews nothing when the server cannot be reached', async () => {
    h.reachable.mockReturnValue(false);
    await expect(readFirstOpenEntries('show-1')).resolves.toBeNull();
    expect(h.serverRead).not.toHaveBeenCalled();
  });

  it('marks a replaced expired offer, as the normal read does', async () => {
    h.serverRead.mockResolvedValue({
      data: [
        { id: 'offer', dog_id: 'dog-1', class_id: 'class-1', entry_status: 'promotion-expired' },
        { id: 'entry', dog_id: 'dog-1', class_id: 'class-1', entry_status: 'confirmed' },
      ],
      error: null,
    });
    const rows = await readFirstOpenEntries('show-1');
    expect(rows?.[0]).toMatchObject({ id: 'offer', superseded_offer: true });
  });
});
