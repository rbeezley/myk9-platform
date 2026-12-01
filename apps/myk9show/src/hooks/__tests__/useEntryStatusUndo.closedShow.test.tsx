import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { toast } from 'sonner';
import { EntryStatus } from '@/types/show-registration-types';
import { useEntryStatusUndo } from '../useEntryStatusUndo';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
const executeStatusUndo = vi.fn();
vi.mock('@/services/database/entries/statusUndo', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/entries/statusUndo')>()),
  executeStatusUndo: (...args: unknown[]) => executeStatusUndo(...args),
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
});
