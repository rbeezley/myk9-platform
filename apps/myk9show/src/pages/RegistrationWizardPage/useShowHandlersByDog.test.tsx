/**
 * MYK9-2695: the wizard's handler default reads the dog's other entries on this show from the
 * device's replica. Mabel's other entry is handled by Dan Fox, so Dan Fox is her handler here.
 * The hook answers `null` until the read settles, which is what the wizard waits on so the owner
 * is never written first.
 */
import { renderHook, waitFor } from '@/test/utils/testUtils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useShowHandlersByDog } from './useShowHandlersByDog';

const { getByShowWithStatus } = vi.hoisted(() => ({ getByShowWithStatus: vi.fn() }));

vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: { getByShowWithStatus },
}));

const danFoxRows = {
  ok: true,
  rows: [{ dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' }],
};

describe('useShowHandlersByDog (MYK9-2695)', () => {
  beforeEach(() => {
    getByShowWithStatus.mockReset();
  });

  it("names Dan Fox as Mabel's handler, from her other entry on this show", async () => {
    getByShowWithStatus.mockResolvedValue(danFoxRows);

    const { result } = renderHook(() => useShowHandlersByDog('show-1', true));

    await waitFor(() => expect(result.current).not.toBeNull());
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

  it('reads nothing when the workflow does not auto-assign handlers', async () => {
    const { result } = renderHook(() => useShowHandlersByDog('show-1', false));

    await Promise.resolve();
    expect(getByShowWithStatus).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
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
