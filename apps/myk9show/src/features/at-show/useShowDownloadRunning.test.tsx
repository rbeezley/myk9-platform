import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const syncAtShowData = vi.hoisted(() => vi.fn());
vi.mock('./atShowDataAdapter', () => ({ syncAtShowData }));

import { useShowDownloadRunning } from './useShowDownloadRunning';

describe('useShowDownloadRunning (MYK9-2917)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('runs until the download settles, then stops', async () => {
    let release: (() => void) | undefined;
    syncAtShowData.mockReturnValue(
      new Promise<void>(resolve => {
        release = resolve;
      })
    );
    const onSettled = vi.fn();
    const { result } = renderHook(() => useShowDownloadRunning('show-1', onSettled));
    expect(result.current).toBe(true);

    await act(async () => release?.());
    expect(result.current).toBe(false);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('keeps running until the post-download re-read finishes', async () => {
    syncAtShowData.mockResolvedValue(undefined);
    let finishReRead: (() => void) | undefined;
    const onSettled = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finishReRead = resolve;
        })
    );
    const { result } = renderHook(() => useShowDownloadRunning('show-1', onSettled));
    await act(async () => {});
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(true);

    await act(async () => finishReRead?.());
    expect(result.current).toBe(false);
  });

  it('stops on failure too, and still re-reads', async () => {
    syncAtShowData.mockRejectedValue(new Error('offline'));
    const onSettled = vi.fn();
    const { result } = renderHook(() => useShowDownloadRunning('show-1', onSettled));
    await act(async () => {});
    expect(result.current).toBe(false);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('starts again on a fresh mount (the persisted proof, not this hook, remembers)', async () => {
    syncAtShowData.mockResolvedValue(undefined);
    const first = renderHook(() => useShowDownloadRunning('show-1', vi.fn()));
    await act(async () => {});
    first.unmount();

    syncAtShowData.mockReturnValue(new Promise(() => {}));
    const second = renderHook(() => useShowDownloadRunning('show-1', vi.fn()));
    expect(second.result.current).toBe(true);
  });

  it('is never running without a show', () => {
    expect(renderHook(() => useShowDownloadRunning(undefined, vi.fn())).result.current).toBe(false);
  });
});
