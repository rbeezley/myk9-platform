import { afterEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import {
  discardFailedWrites,
  settleFailedWriteNotice,
  tryAgainFailedWrites,
} from './failedWriteActions';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

/** MYK9-2359: offline past sign-in expiry the notice stays honest about what each action did. */
function makeQueue() {
  return {
    retryFailedMutation: vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined),
    discardFailedMutation: vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined),
  };
}

/** The queue refuses the given ids and accepts the rest. */
function refusing(fn: (id: string) => Promise<void>, refused: string[]) {
  return vi.fn(async (id: string) => {
    if (refused.includes(id)) throw new Error('refused');
    return fn(id);
  });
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

  it('Try again with the device offline answers at once, without a session lookup', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const queue = makeQueue();
    const close = vi.fn();

    const outcome = await tryAgainFailedWrites(queue, ['m1']);
    settleFailedWriteNotice(outcome, close, 'sync-failed:m1');

    // retryFailedMutation is what asks supabase for the session, and offline that waits out a
    // token refresh with backoff, so a known-offline app never calls it.
    expect(queue.retryFailedMutation).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      ok: false,
      message: "You're offline. Try again when you're back online.",
      remainingIds: ['m1'],
      resolvedIds: [],
    });
    expect(close).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("You're offline. Try again when you're back online.", {
      id: 'sync-failed:m1:why',
    });
  });

  it('Try again online with a failed sign-in still says to check the sign-in', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const queue = makeQueue();
    queue.retryFailedMutation.mockRejectedValue(new Error('no live session'));

    const outcome = await tryAgainFailedWrites(queue, ['m1']);

    expect(queue.retryFailedMutation).toHaveBeenCalledWith('m1');
    expect(outcome).toEqual({
      ok: false,
      message:
        'This change could not be sent again. Check your sign-in and connection, then try again.',
      remainingIds: ['m1'],
      resolvedIds: [],
    });
  });

  it('Try again online asks the queue', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const queue = makeQueue();

    const outcome = await tryAgainFailedWrites(queue, ['m1']);

    expect(queue.retryFailedMutation).toHaveBeenCalledWith('m1');
    expect(outcome).toEqual({ ok: true });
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

describe('failed write notice that groups several writes', () => {
  it('a partial Try again narrows the notice to the writes still failed', async () => {
    const queue = makeQueue();
    queue.retryFailedMutation = refusing(async () => undefined, ['m2', 'm3']);
    const close = vi.fn();
    const narrow = vi.fn();

    const outcome = await tryAgainFailedWrites(queue, ['m1', 'm2', 'm3']);
    settleFailedWriteNotice(outcome, close, 'sync-failed:m1', narrow);

    expect(narrow).toHaveBeenCalledWith(['m2', 'm3']);
    expect(close).not.toHaveBeenCalled();
  });

  it('a partial Discard narrows the notice to the writes still failed', async () => {
    const queue = makeQueue();
    queue.discardFailedMutation = refusing(async () => undefined, ['m3']);
    const close = vi.fn();
    const narrow = vi.fn();

    const outcome = await discardFailedWrites(queue, ['m1', 'm2', 'm3']);
    settleFailedWriteNotice(outcome, close, 'sync-failed:m1', narrow);

    expect(narrow).toHaveBeenCalledWith(['m3']);
    expect(close).not.toHaveBeenCalled();
  });

  it('when nothing worked the notice is left as it is', async () => {
    const queue = makeQueue();
    queue.discardFailedMutation = refusing(async () => undefined, ['m1', 'm2']);
    const narrow = vi.fn();

    settleFailedWriteNotice(
      await discardFailedWrites(queue, ['m1', 'm2']),
      vi.fn(),
      'sync-failed:m1',
      narrow
    );

    expect(narrow).not.toHaveBeenCalled();
  });
});
