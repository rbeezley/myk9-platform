import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { QUEUE_MAX_SIZE, QUEUE_WARNING_THRESHOLD } from '@myk9/replication';
import {
  QUEUE_BACKLOG_MESSAGE,
  QUEUE_BACKLOG_TOAST_ID,
  useQueueBacklogNotice,
} from './useQueueBacklogNotice';

vi.mock('sonner', () => ({ toast: { info: vi.fn(), dismiss: vi.fn() } }));

describe('useQueueBacklogNotice', () => {
  let count = 0;
  const readCount = () => Promise.resolve(count);
  const change = async (next: number) => {
    count = next;
    await act(async () => {
      window.dispatchEvent(new CustomEvent('replication:mutation-queued'));
    });
  };

  beforeEach(() => {
    count = 0;
    vi.mocked(toast.info).mockClear();
    vi.mocked(toast.dismiss).mockClear();
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('shows the plain-words note once when the count passes the line, not again while above it', async () => {
    renderHook(() => useQueueBacklogNotice(readCount, 10_000_000));
    await change(QUEUE_WARNING_THRESHOLD - 1);
    expect(toast.info).not.toHaveBeenCalled();
    // Several saves commit together and jump well past the line: still one note.
    await change(QUEUE_WARNING_THRESHOLD + 40);
    await change(QUEUE_WARNING_THRESHOLD + 41);
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(toast.info).toHaveBeenCalledWith(
      QUEUE_BACKLOG_MESSAGE,
      expect.objectContaining({ id: QUEUE_BACKLOG_TOAST_ID })
    );
  });

  it('comes back after the list drains below the line and grows again', async () => {
    renderHook(() => useQueueBacklogNotice(readCount, 10_000_000));
    await change(QUEUE_WARNING_THRESHOLD + 1);
    await change(QUEUE_WARNING_THRESHOLD - 500); // a partial upload
    await change(QUEUE_WARNING_THRESHOLD + 10);
    expect(toast.info).toHaveBeenCalledTimes(2);
  });

  it('shows the note on mount when the device already holds a backlog', async () => {
    count = QUEUE_WARNING_THRESHOLD + 5;
    await act(async () => {
      renderHook(() => useQueueBacklogNotice(readCount, 10_000_000));
    });
    expect(toast.info).toHaveBeenCalledTimes(1);
  });

  it('steps aside at the limit, where the louder overflow notice owns the screen', async () => {
    renderHook(() => useQueueBacklogNotice(readCount, 10_000_000));
    await change(QUEUE_MAX_SIZE);
    expect(toast.info).not.toHaveBeenCalled();
    await change(QUEUE_MAX_SIZE - 1);
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('keeps the last band when a read fails', async () => {
    let fail = false;
    const flaky = () => (fail ? Promise.reject(new Error('idb')) : Promise.resolve(count));
    renderHook(() => useQueueBacklogNotice(flaky, 10_000_000));
    await change(QUEUE_WARNING_THRESHOLD + 1);
    fail = true;
    await change(QUEUE_WARNING_THRESHOLD + 2);
    fail = false;
    await change(QUEUE_WARNING_THRESHOLD + 3);
    expect(toast.info).toHaveBeenCalledTimes(1);
  });
});
