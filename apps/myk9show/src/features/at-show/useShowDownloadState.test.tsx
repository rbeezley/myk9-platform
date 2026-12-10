import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const syncAtShowData = vi.hoisted(() => vi.fn());
vi.mock('./atShowDataAdapter', () => ({ syncAtShowData }));

import {
  resetShowDownloadSettled,
  SHOW_DOWNLOAD_PENDING_MAX_MS,
  useShowDownloadState,
} from './useShowDownloadState';

describe('useShowDownloadState (MYK9-2917)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetShowDownloadSettled();
  });

  it('is pending until the first download succeeds, then ok', async () => {
    let release: ((outcome: { success: boolean }) => void) | undefined;
    syncAtShowData.mockReturnValue(
      new Promise(resolve => {
        release = resolve;
      })
    );
    const onSettled = vi.fn();
    const { result } = renderHook(() => useShowDownloadState('show-1', onSettled));
    expect(result.current.state).toBe('pending');

    await act(async () => release?.({ success: true }));
    expect(result.current.state).toBe('ok');
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['rejects', () => syncAtShowData.mockRejectedValue(new Error('offline'))],
    ['reports success:false', () => syncAtShowData.mockResolvedValue({ success: false })],
  ])('is unconfirmed, not empty, when the download %s', async (_name, arrange) => {
    arrange();
    const { result } = renderHook(() => useShowDownloadState('show-1', vi.fn()));
    await act(async () => {});
    expect(result.current.state).toBe('unconfirmed');
  });

  it('treats a download that stayed short of the count as ok', async () => {
    syncAtShowData.mockResolvedValue({ success: false, shortOnly: true });
    const { result } = renderHook(() => useShowDownloadState('show-1', vi.fn()));
    await act(async () => {});
    expect(result.current.state).toBe('ok');
  });

  it('does not bring the skeleton back on remount or a later sync', async () => {
    syncAtShowData.mockResolvedValue({ success: true });
    const first = renderHook(() => useShowDownloadState('show-1', vi.fn()));
    await act(async () => {});
    first.unmount();

    syncAtShowData.mockReturnValue(new Promise(() => {}));
    const second = renderHook(() => useShowDownloadState('show-1', vi.fn()));
    expect(second.result.current.state).toBe('ok');
  });

  it('goes unconfirmed after the max wait, stays so on remount, and upgrades when it lands', async () => {
    vi.useFakeTimers();
    try {
      let release: ((outcome: { success: boolean }) => void) | undefined;
      syncAtShowData.mockReturnValue(
        new Promise(resolve => {
          release = resolve;
        })
      );
      const first = renderHook(() => useShowDownloadState('show-1', vi.fn()));
      expect(first.result.current.state).toBe('pending');
      act(() => {
        vi.advanceTimersByTime(SHOW_DOWNLOAD_PENDING_MAX_MS);
      });
      expect(first.result.current.state).toBe('unconfirmed');
      first.unmount();

      const second = renderHook(() => useShowDownloadState('show-1', vi.fn()));
      expect(second.result.current.state).toBe('unconfirmed');

      await act(async () => release?.({ success: true }));
      expect(second.result.current.state).toBe('ok');
    } finally {
      vi.useRealTimers();
    }
  });

  it('tracks each show separately and is never pending without a show', () => {
    syncAtShowData.mockReturnValue(new Promise(() => {}));
    expect(renderHook(() => useShowDownloadState(undefined, vi.fn())).result.current.state).toBe(
      'ok'
    );
    expect(renderHook(() => useShowDownloadState('show-2', vi.fn())).result.current.state).toBe(
      'pending'
    );
  });

  it('keeps the same deadline when remounted while still pending', () => {
    vi.useFakeTimers();
    try {
      syncAtShowData.mockReturnValue(new Promise(() => {}));
      const first = renderHook(() => useShowDownloadState('show-1', vi.fn()));
      act(() => {
        vi.advanceTimersByTime(SHOW_DOWNLOAD_PENDING_MAX_MS - 5000);
      });
      first.unmount();
      const second = renderHook(() => useShowDownloadState('show-1', vi.fn()));
      expect(second.result.current.state).toBe('pending');
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(second.result.current.state).toBe('unconfirmed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('never downgrades ok when a later run fails', async () => {
    syncAtShowData.mockResolvedValue({ success: true });
    const first = renderHook(() => useShowDownloadState('show-1', vi.fn()));
    await act(async () => {});
    first.unmount();

    syncAtShowData.mockResolvedValue({ success: false });
    const second = renderHook(() => useShowDownloadState('show-1', vi.fn()));
    await act(async () => {});
    expect(second.result.current.state).toBe('ok');
  });

  it('retry downloads again after an unconfirmed result', async () => {
    syncAtShowData.mockResolvedValue({ success: false });
    const { result } = renderHook(() => useShowDownloadState('show-1', vi.fn()));
    await act(async () => {});
    expect(result.current.state).toBe('unconfirmed');

    syncAtShowData.mockResolvedValue({ success: true });
    await act(async () => result.current.retry());
    expect(syncAtShowData).toHaveBeenCalledTimes(2);
    expect(result.current.state).toBe('ok');
  });
});
