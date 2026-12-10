import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const syncAtShowData = vi.hoisted(() => vi.fn());
vi.mock('./atShowDataAdapter', () => ({ syncAtShowData }));

import { resetShowDownloadSettled, useShowDownloadPending } from './useShowDownloadPending';

describe('useShowDownloadPending (MYK9-2917)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetShowDownloadSettled();
  });

  it('is pending until the first download settles, then stays settled', async () => {
    let release: (() => void) | undefined;
    syncAtShowData.mockReturnValue(
      new Promise<void>(resolve => {
        release = resolve;
      })
    );
    const onSettled = vi.fn();
    const { result } = renderHook(() => useShowDownloadPending('show-1', onSettled));
    expect(result.current).toBe(true);

    await act(async () => release?.());
    expect(result.current).toBe(false);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('stays pending until the post-download re-read finishes', async () => {
    syncAtShowData.mockResolvedValue(undefined);
    let finishReRead: (() => void) | undefined;
    const onSettled = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finishReRead = resolve;
        })
    );
    const { result } = renderHook(() => useShowDownloadPending('show-1', onSettled));
    await act(async () => {});
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(true);

    await act(async () => finishReRead?.());
    expect(result.current).toBe(false);
  });

  it('settles on failure too', async () => {
    syncAtShowData.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useShowDownloadPending('show-1', vi.fn()));
    await act(async () => {});
    expect(result.current).toBe(false);
  });

  it('does not bring the pending state back on remount or a later sync', async () => {
    syncAtShowData.mockResolvedValue(undefined);
    const first = renderHook(() => useShowDownloadPending('show-1', vi.fn()));
    await act(async () => {});
    first.unmount();

    syncAtShowData.mockReturnValue(new Promise(() => {}));
    const second = renderHook(() => useShowDownloadPending('show-1', vi.fn()));
    expect(second.result.current).toBe(false);
  });

  it('tracks each show separately and is never pending without a show', () => {
    syncAtShowData.mockReturnValue(new Promise(() => {}));
    expect(renderHook(() => useShowDownloadPending(undefined, vi.fn())).result.current).toBe(false);
    expect(renderHook(() => useShowDownloadPending('show-2', vi.fn())).result.current).toBe(true);
  });
});
