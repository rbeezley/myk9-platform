import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const syncAtShowData = vi.hoisted(() => vi.fn());
vi.mock('./atShowDataAdapter', () => ({ syncAtShowData }));

import { useShowDownloadRunning } from './useShowDownloadRunning';

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const strictWrapper = ({ children }: { children: ReactNode }) => (
  <StrictMode>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  </StrictMode>
);

describe('useShowDownloadRunning (MYK9-2917)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client = new QueryClient();
  });

  it('runs until the download settles, then stops', async () => {
    let release: (() => void) | undefined;
    syncAtShowData.mockReturnValue(
      new Promise<void>(resolve => {
        release = resolve;
      })
    );
    const onSettled = vi.fn();
    const { result } = renderHook(() => useShowDownloadRunning('show-1', onSettled), { wrapper });
    expect(result.current.running).toBe(true);

    await act(async () => release?.());
    expect(result.current.running).toBe(false);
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
    const { result } = renderHook(() => useShowDownloadRunning('show-1', onSettled), { wrapper });
    await act(async () => {});
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(result.current.running).toBe(true);

    await act(async () => finishReRead?.());
    expect(result.current.running).toBe(false);
  });

  it('stops on failure too, and still re-reads', async () => {
    syncAtShowData.mockRejectedValue(new Error('offline'));
    const onSettled = vi.fn();
    const { result } = renderHook(() => useShowDownloadRunning('show-1', onSettled), { wrapper });
    await act(async () => {});
    expect(result.current.running).toBe(false);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('rerun downloads again and reports running until it settles', async () => {
    syncAtShowData.mockResolvedValue(undefined);
    const { result } = renderHook(() => useShowDownloadRunning('show-1', vi.fn()), { wrapper });
    await act(async () => {});
    expect(result.current.running).toBe(false);

    let release: (() => void) | undefined;
    syncAtShowData.mockReturnValue(
      new Promise<void>(resolve => {
        release = resolve;
      })
    );
    await act(async () => result.current.rerun());
    expect(syncAtShowData).toHaveBeenCalledTimes(2);
    expect(result.current.running).toBe(true);

    await act(async () => release?.());
    expect(result.current.running).toBe(false);
  });

  it('re-downloads on a revisit but does not block on it (MYK9-2940)', async () => {
    syncAtShowData.mockResolvedValue(undefined);
    const first = renderHook(() => useShowDownloadRunning('show-1', vi.fn()), { wrapper });
    expect(first.result.current.running).toBe(true);
    await act(async () => {});
    expect(first.result.current.running).toBe(false);
    first.unmount();

    syncAtShowData.mockReturnValue(new Promise(() => {}));
    const second = renderHook(() => useShowDownloadRunning('show-1', vi.fn()), { wrapper });
    await act(async () => {});
    expect(syncAtShowData).toHaveBeenCalledTimes(2);
    expect(second.result.current.running).toBe(false);
  });

  it('still blocks a revisit when the first attempt never finished', async () => {
    syncAtShowData.mockReturnValue(new Promise(() => {}));
    const first = renderHook(() => useShowDownloadRunning('show-1', vi.fn()), { wrapper });
    first.unmount();
    const second = renderHook(() => useShowDownloadRunning('show-1', vi.fn()), { wrapper });
    expect(second.result.current.running).toBe(true);
  });

  it('blocks again on an explicit Try again after a settled visit', async () => {
    syncAtShowData.mockRejectedValue(new Error('offline'));
    const first = renderHook(() => useShowDownloadRunning('show-1', vi.fn()), { wrapper });
    await act(async () => {});
    first.unmount();

    syncAtShowData.mockReturnValue(new Promise(() => {}));
    const second = renderHook(() => useShowDownloadRunning('show-1', vi.fn()), { wrapper });
    expect(second.result.current.running).toBe(false);
    await act(async () => second.result.current.rerun());
    expect(second.result.current.running).toBe(true);
  });

  it('a Try again run for a show the picker left does not re-read the new show', async () => {
    syncAtShowData.mockResolvedValueOnce(undefined);
    const onSettled = vi.fn();
    const { result, rerender } = renderHook(({ id }) => useShowDownloadRunning(id, onSettled), {
      wrapper,
      initialProps: { id: 'show-1' },
    });
    await act(async () => {});
    expect(onSettled).toHaveBeenCalledTimes(1);

    let release: (() => void) | undefined;
    syncAtShowData.mockReturnValueOnce(
      new Promise<void>(resolve => {
        release = resolve;
      })
    );
    syncAtShowData.mockReturnValue(new Promise(() => {}));
    await act(async () => result.current.rerun());
    rerender({ id: 'show-2' });
    await act(async () => release?.());
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('a run skipped because the picker left does not end the first-attempt wait', async () => {
    let release: (() => void) | undefined;
    syncAtShowData.mockReturnValueOnce(
      new Promise<void>(resolve => {
        release = resolve;
      })
    );
    const first = renderHook(() => useShowDownloadRunning('show-1', vi.fn()), { wrapper });
    first.unmount();
    await act(async () => release?.());

    syncAtShowData.mockReturnValue(new Promise(() => {}));
    const second = renderHook(() => useShowDownloadRunning('show-1', vi.fn()), { wrapper });
    expect(second.result.current.running).toBe(true);
  });

  it('a StrictMode double mount keeps blocking until the live run re-reads', async () => {
    syncAtShowData.mockResolvedValue(undefined);
    let finishReRead: (() => void) | undefined;
    const onSettled = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finishReRead = resolve;
        })
    );
    const { result } = renderHook(() => useShowDownloadRunning('show-1', onSettled), {
      wrapper: strictWrapper,
    });
    await act(async () => {});
    expect(result.current.running).toBe(true);
    await act(async () => finishReRead?.());
    expect(result.current.running).toBe(false);
  });

  it('is never running without a show', () => {
    expect(
      renderHook(() => useShowDownloadRunning(undefined, vi.fn()), { wrapper }).result.current
        .running
    ).toBe(false);
  });
});
