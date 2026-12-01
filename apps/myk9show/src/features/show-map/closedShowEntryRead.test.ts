import { describe, expect, it, vi } from 'vitest';
import { assertShowOpenForRestore } from './closedShowEntryRead';

const get = vi.fn();
vi.mock('@/services/replication', () => ({
  replicatedShowsTable: { get: (id: string) => get(id) },
}));

describe('assertShowOpenForRestore (MYK9-2622)', () => {
  it('refuses putting a dog back on a closed show with the worded reason', async () => {
    get.mockResolvedValue({ status: 'completed' });
    await expect(assertShowOpenForRestore('s1', 'accepted', ' Not undone.')).rejects.toThrow(
      'Reopen the show to accept entries. Not undone.'
    );
    await expect(assertShowOpenForRestore('s1', 'pending')).rejects.toThrow(
      "Reopen the show to change an entry's status."
    );
  });

  it('lets a restore to a removed status through on a closed show', async () => {
    get.mockResolvedValue({ status: 'completed' });
    await expect(assertShowOpenForRestore('s1', 'rejected')).resolves.toBeUndefined();
  });

  it('lets any restore through on an open or unknown show', async () => {
    get.mockResolvedValue({ status: 'in_progress' });
    await expect(assertShowOpenForRestore('s1', 'accepted')).resolves.toBeUndefined();
    get.mockResolvedValue(undefined);
    await expect(assertShowOpenForRestore('s1', 'accepted')).resolves.toBeUndefined();
  });
});
