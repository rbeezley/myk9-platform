import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { toast } from 'sonner';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { EntryStatus } from '@/types/show-registration-types';
import { useEntryStatusUndo } from '../useEntryStatusUndo';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
const executeStatusUndo = vi.fn();
const executeBulkStatusUndo = vi.fn();
vi.mock('@/services/database/entries/statusUndo', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/entries/statusUndo')>()),
  executeStatusUndo: (...args: unknown[]) => executeStatusUndo(...args),
  executeBulkStatusUndo: (...args: unknown[]) => executeBulkStatusUndo(...args),
}));

describe('status undo on a closed show (MYK9-2622)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const setup = (isShowClosed: boolean) =>
    renderHook(() =>
      useEntryStatusUndo({ entriesRef: { current: [] }, setEntries: vi.fn(), isShowClosed })
    ).result.current;

  it('refuses an undo back to accepted with the reason and writes nothing', async () => {
    await setup(true).runSingleUndo('e1', EntryStatus.ACCEPTED, EntryStatus.SCRATCHED);
    expect(toast.error).toHaveBeenCalledWith('Reopen the show to accept entries. Not undone.');
    expect(executeStatusUndo).not.toHaveBeenCalled();
  });

  it('still undoes a change back to a status that removes the dog', async () => {
    executeStatusUndo.mockResolvedValue('reverted');
    await setup(true).runSingleUndo('e1', EntryStatus.SCRATCHED, EntryStatus.ACCEPTED);
    expect(executeStatusUndo).toHaveBeenCalled();
  });

  it('undoes to accepted on an open show', async () => {
    executeStatusUndo.mockResolvedValue('reverted');
    await setup(false).runSingleUndo('e1', EntryStatus.ACCEPTED, EntryStatus.SCRATCHED);
    expect(executeStatusUndo).toHaveBeenCalled();
  });

  it('bulk undo skips the refused entries and says once how many and why', async () => {
    executeBulkStatusUndo.mockResolvedValue({ reverted: 1, queued: 0, superseded: 0, failed: 0 });
    const entry = (id: string) => ({ id }) as EntryManagementEntry;
    const priors = new Map<string, EntryStatus>([
      ['a', EntryStatus.ACCEPTED],
      ['b', EntryStatus.PENDING],
      ['c', EntryStatus.REJECTED],
    ]);
    await setup(true).runBulkUndo(
      [entry('a'), entry('b'), entry('c')],
      priors,
      EntryStatus.SCRATCHED
    );
    expect(executeBulkStatusUndo).toHaveBeenCalledWith(
      [{ entryId: 'c', priorStatus: EntryStatus.REJECTED }],
      EntryStatus.SCRATCHED,
      expect.anything()
    );
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      "Undid 1 change. 2 not undone: Reopen the show to accept entries. Reopen the show to change an entry's status."
    );
  });
});
