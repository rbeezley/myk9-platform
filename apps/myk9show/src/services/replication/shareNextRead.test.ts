import { afterEach, describe, expect, it, vi } from 'vitest';
import { shareNextRead } from './shareNextRead';

function controlled() {
  const pending: Array<{ resolve: (value: number) => void; reject: (error: Error) => void }> = [];
  const read = vi.fn(
    () => new Promise<number>((resolve, reject) => pending.push({ resolve, reject }))
  );
  return { read, pending };
}

describe('shareNextRead', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives callers that arrive mid-read one later read, never the one already running', async () => {
    const { read, pending } = controlled();
    const shared = shareNextRead(read);
    const first = shared();
    const second = shared();
    const third = shared();
    expect(read).toHaveBeenCalledTimes(1);

    pending[0]!.resolve(1);
    await expect(first).resolves.toBe(1);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    pending[1]!.resolve(2);

    await expect(second).resolves.toBe(2);
    await expect(third).resolves.toBe(2);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reads again after the running read fails', async () => {
    const { read, pending } = controlled();
    const shared = shareNextRead(read);
    const first = shared();
    const second = shared();

    pending[0]!.reject(new Error('unreadable'));
    await expect(first).rejects.toThrow('unreadable');
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    pending[1]!.resolve(2);
    await expect(second).resolves.toBe(2);
  });

  it('leaves a stuck read behind, along with anyone queued on it', () => {
    vi.useFakeTimers();
    const { read } = controlled();
    const shared = shareNextRead(read, 1000);
    void shared();
    const queuedOnStuck = shared();
    vi.advanceTimersByTime(1000);
    void shared();
    expect(read).toHaveBeenCalledTimes(2);
    // Joins a read behind the new one, not the one waiting on the stuck read.
    expect(shared()).not.toBe(queuedOnStuck);
  });
});
