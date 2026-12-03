/**
 * MYK9-2695: the wizard's handler default reads the dog's other entries on this show from the
 * device's replica, once the show's entries have synced. Mabel's other entry is handled by Dan
 * Fox, so Dan Fox is her handler here. The hook answers `null` until the read settles, which is
 * what the wizard waits on so the owner is never written first.
 */
import { renderHook, waitFor } from '@/test/utils/testUtils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useShowHandlersByDog } from './useShowHandlersByDog';

const { getByShowWithStatus, ensureShowEntriesSynced } = vi.hoisted(() => ({
  getByShowWithStatus: vi.fn(),
  ensureShowEntriesSynced: vi.fn(),
}));

vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: { getByShowWithStatus },
}));
vi.mock('@/services/database/entries/requireShowEntriesSynced', () => ({
  ensureShowEntriesSynced,
}));

const danFoxRows = {
  ok: true,
  rows: [{ dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' }],
};

describe('useShowHandlersByDog (MYK9-2695)', () => {
  beforeEach(() => {
    getByShowWithStatus.mockReset();
    ensureShowEntriesSynced.mockReset();
    ensureShowEntriesSynced.mockResolvedValue(true);
  });

  it("names Dan Fox as Mabel's handler, from her other entry on this show", async () => {
    getByShowWithStatus.mockResolvedValue(danFoxRows);

    const { result } = renderHook(() => useShowHandlersByDog('show-1', true));

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(ensureShowEntriesSynced).toHaveBeenCalledWith('show-1');
    expect(getByShowWithStatus).toHaveBeenCalledWith('show-1');
    expect(result.current?.get('mabel')).toEqual({ handlerId: 'dan', handlerName: 'Dan Fox' });
  });

  it('answers null while the read is in flight', async () => {
    let resolveRead: (value: unknown) => void = () => {};
    getByShowWithStatus.mockReturnValue(
      new Promise(resolve => {
        resolveRead = resolve;
      })
    );

    const { result } = renderHook(() => useShowHandlersByDog('show-1', true));

    expect(result.current).toBeNull();
    resolveRead(danFoxRows);
    await waitFor(() => expect(result.current?.get('mabel')?.handlerId).toBe('dan'));
  });

  it('infers nothing from a show whose entries have not synced on this device (owner default)', async () => {
    ensureShowEntriesSynced.mockResolvedValue(false);
    getByShowWithStatus.mockResolvedValue(danFoxRows);

    const { result } = renderHook(() => useShowHandlersByDog('show-1', true));

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.size).toBe(0);
    expect(getByShowWithStatus).not.toHaveBeenCalled();
  });

  it('answers an empty map (owner default) when the device cannot read the entries', async () => {
    getByShowWithStatus.mockResolvedValue({ ok: false, rows: [] });

    const { result } = renderHook(() => useShowHandlersByDog('show-1', true));

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.size).toBe(0);
  });

  it('answers an empty map (owner default) when the read throws', async () => {
    getByShowWithStatus.mockRejectedValue(new Error('IndexedDB closed'));

    const { result } = renderHook(() => useShowHandlersByDog('show-1', true));

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.size).toBe(0);
  });

  it('reads nothing and answers an empty map at once when disabled (exhibitor self-service)', async () => {
    const { result } = renderHook(() => useShowHandlersByDog('show-1', false));

    expect(result.current?.size).toBe(0);
    await Promise.resolve();
    expect(ensureShowEntriesSynced).not.toHaveBeenCalled();
    expect(getByShowWithStatus).not.toHaveBeenCalled();
  });

  it("never answers with another show's handlers after the show changes", async () => {
    getByShowWithStatus.mockResolvedValueOnce(danFoxRows);
    let resolveSecond: (value: unknown) => void = () => {};
    getByShowWithStatus.mockReturnValueOnce(
      new Promise(resolve => {
        resolveSecond = resolve;
      })
    );

    const { result, rerender } = renderHook(({ showId }) => useShowHandlersByDog(showId, true), {
      initialProps: { showId: 'show-1' },
    });
    await waitFor(() => expect(result.current).not.toBeNull());

    rerender({ showId: 'show-2' });
    expect(result.current).toBeNull();
    resolveSecond({ ok: true, rows: [] });
    await waitFor(() => expect(result.current?.size).toBe(0));
  });
});
