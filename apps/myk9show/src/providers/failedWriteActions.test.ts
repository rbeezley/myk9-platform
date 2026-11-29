import { afterEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import {
  discardFailedWrites,
  settleFailedWriteNotice,
  tryAgainFailedWrites,
  TRY_AGAIN_NEEDS_SESSION_MESSAGE,
} from './failedWriteActions';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

/** MYK9-2359: offline past sign-in expiry the notice stays honest about what each action did. */
function makeQueue() {
  return {
    retryFailedMutation: vi.fn(async () => undefined),
    discardFailedMutation: vi.fn(async () => undefined),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('failed write notice offline past expiry', () => {
  it('Discard works offline and the notice closes', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const queue = makeQueue();
    const close = vi.fn();

    const outcome = await discardFailedWrites(queue, ['m1', 'm2']);
    settleFailedWriteNotice(outcome, close, 'sync-failed:m1');

    expect(queue.discardFailedMutation).toHaveBeenCalledTimes(2);
    expect(outcome).toEqual({ ok: true });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('Try again offline says it needs a live sign-in and keeps the notice open', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const queue = makeQueue();
    queue.retryFailedMutation.mockRejectedValue(new Error('no session'));
    const close = vi.fn();

    const outcome = await tryAgainFailedWrites(queue, ['m1']);
    settleFailedWriteNotice(outcome, close, 'sync-failed:m1');

    expect(outcome).toEqual({ ok: false, message: TRY_AGAIN_NEEDS_SESSION_MESSAGE });
    expect(close).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(TRY_AGAIN_NEEDS_SESSION_MESSAGE, {
      id: 'sync-failed:m1:why',
    });
  });

  it('a Discard that fails keeps the notice open', async () => {
    const queue = makeQueue();
    queue.discardFailedMutation.mockRejectedValue(new Error('db'));
    const close = vi.fn();

    settleFailedWriteNotice(await discardFailedWrites(queue, ['m1']), close, 'sync-failed:m1');

    expect(close).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it('Try again that works closes the notice', async () => {
    const queue = makeQueue();
    const close = vi.fn();

    settleFailedWriteNotice(await tryAgainFailedWrites(queue, ['m1']), close, 'sync-failed:m1');

    expect(queue.retryFailedMutation).toHaveBeenCalledWith('m1');
    expect(close).toHaveBeenCalledTimes(1);
  });
});
