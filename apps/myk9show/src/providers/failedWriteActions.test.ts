import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiscardResult } from '@myk9/replication';
import { isNoticeBusy, runDiscard, runTryAgain } from './noticeBusy';
import { toast } from 'sonner';
import {
  DISCARD_ALREADY_SENT_MESSAGE,
  DISCARD_FAILED_MESSAGE,
  DISCARD_SOME_ALREADY_SENT_MESSAGE,
  TRY_AGAIN_TIMEOUT_MS,
  TRY_AGAIN_UNREACHABLE_MESSAGE,
  discardFailedWrites,
  settleFailedWriteNotice,
  tryAgainFailedWrites,
} from './failedWriteActions';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), info: vi.fn() } }));

/** MYK9-2359: offline past sign-in expiry the notice stays honest about what each action did. */
function makeQueue() {
  return {
    retryFailedMutation: vi
      .fn<(id: string, signal?: AbortSignal) => Promise<void>>()
      .mockResolvedValue(undefined),
    discardFailedMutation: vi
      .fn<(id: string) => Promise<DiscardResult>>()
      .mockResolvedValue('discarded'),
  };
}

/** The queue refuses the given ids and accepts the rest. */
function refusing<T>(fn: (id: string) => Promise<T>, refused: string[]) {
  return vi.fn(async (id: string) => {
    if (refused.includes(id)) throw new Error('refused');
    return fn(id);
  });
}

afterEach(() => {
  vi.useRealTimers();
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

    expect(queue.retryFailedMutation).toHaveBeenCalledWith('m1', expect.any(AbortSignal));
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

    expect(queue.retryFailedMutation).toHaveBeenCalledWith('m1', expect.any(AbortSignal));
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

    expect(queue.retryFailedMutation).toHaveBeenCalledWith('m1', expect.any(AbortSignal));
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
    queue.discardFailedMutation = refusing(async (): Promise<DiscardResult> => 'discarded', ['m3']);
    const close = vi.fn();
    const narrow = vi.fn();

    const outcome = await discardFailedWrites(queue, ['m1', 'm2', 'm3']);
    settleFailedWriteNotice(outcome, close, 'sync-failed:m1', narrow);

    expect(narrow).toHaveBeenCalledWith(['m3']);
    expect(close).not.toHaveBeenCalled();
  });

  it('when nothing worked the notice is left as it is', async () => {
    const queue = makeQueue();
    queue.discardFailedMutation = refusing(
      async (): Promise<DiscardResult> => 'discarded',
      ['m1', 'm2']
    );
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

describe('Try again online with no uplink (MYK9-2609)', () => {
  /** A retry stuck on the sign-in refresh that stops only when cancelled, like the real queue. */
  const stalledUntilCancelled = (_id: string, signal?: AbortSignal) =>
    new Promise<void>((_resolve, reject) => {
      if (signal?.aborted) reject(signal.reason);
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });

  it('answers within the bound, cancels the retry, and keeps Discard on throughout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: true });
    const queue = makeQueue();
    queue.retryFailedMutation.mockImplementation(stalledUntilCancelled);
    const close = vi.fn();

    const run = runTryAgain('sync-failed:m1', cancel =>
      tryAgainFailedWrites(queue, ['m1'], cancel).then(outcome =>
        settleFailedWriteNotice(outcome, close, 'sync-failed:m1')
      )
    );
    expect(isNoticeBusy('sync-failed:m1', 'action')).toBe(true);
    expect(isNoticeBusy('sync-failed:m1', 'cancel')).toBe(false);

    await vi.advanceTimersByTimeAsync(TRY_AGAIN_TIMEOUT_MS);
    await run;

    const retrySignal = queue.retryFailedMutation.mock.calls[0]?.[1];
    expect(retrySignal?.aborted).toBe(true);
    expect(isNoticeBusy('sync-failed:m1', 'action')).toBe(false);
    expect(close).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(TRY_AGAIN_UNREACHABLE_MESSAGE, {
      id: 'sync-failed:m1:why',
    });
    expect(TRY_AGAIN_UNREACHABLE_MESSAGE).not.toContain('\u2014');
    expect(TRY_AGAIN_TIMEOUT_MS).toBeLessThanOrEqual(10000);
  });

  it('Discard pressed during a pending Try again cancels it and closes the notice at once', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: true });
    const queue = makeQueue();
    queue.retryFailedMutation.mockImplementation(stalledUntilCancelled);
    const close = vi.fn();
    const tryAgainSettled = vi.fn();

    const tryAgain = runTryAgain('sync-failed:m2', cancel =>
      tryAgainFailedWrites(queue, ['m2'], cancel).then(outcome => {
        if (cancel.aborted) return;
        tryAgainSettled(outcome);
      })
    );
    const discard = runDiscard('sync-failed:m2', () =>
      discardFailedWrites(queue, ['m2']).then(outcome =>
        settleFailedWriteNotice(outcome, close, 'sync-failed:m2')
      )
    );
    expect(isNoticeBusy('sync-failed:m2', 'cancel')).toBe(true);
    await Promise.all([tryAgain, discard]);

    // No timer had to run out: Discard was never held by the stalled Try again.
    expect(queue.retryFailedMutation.mock.calls[0]?.[1]?.aborted).toBe(true);
    expect(queue.discardFailedMutation).toHaveBeenCalledWith('m2');
    expect(tryAgainSettled).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(isNoticeBusy('sync-failed:m2', 'action')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a Discard that finds the write already requeued closes the notice and says it will still be sent', async () => {
    const queue = makeQueue();
    queue.discardFailedMutation.mockResolvedValue('queued');
    const close = vi.fn();

    settleFailedWriteNotice(await discardFailedWrites(queue, ['m1']), close, 'sync-failed:m1');

    expect(close).toHaveBeenCalledTimes(1);
    expect(toast.info).toHaveBeenCalledWith(DISCARD_ALREADY_SENT_MESSAGE, {
      id: 'sync-failed:m1:why',
    });
  });

  it('a Discard that finds nothing left to remove closes the notice quietly', async () => {
    const queue = makeQueue();
    queue.discardFailedMutation.mockResolvedValue('gone');

    expect(await discardFailedWrites(queue, ['m1'])).toEqual({ ok: true });
  });

  it('a Discard that removed only some writes says the others will still be sent', async () => {
    const queue = makeQueue();
    queue.discardFailedMutation.mockImplementation(async id =>
      id === 'm2' ? 'queued' : 'discarded'
    );

    expect(await discardFailedWrites(queue, ['m1', 'm2'])).toEqual({
      ok: true,
      note: DISCARD_SOME_ALREADY_SENT_MESSAGE,
    });
  });

  it('a Discard that partly fails still says which edits will be sent', async () => {
    const queue = makeQueue();
    queue.discardFailedMutation.mockImplementation(async id => {
      if (id === 'm3') throw new Error('db');
      return id === 'm2' ? 'queued' : 'discarded';
    });

    const outcome = await discardFailedWrites(queue, ['m1', 'm2', 'm3']);

    expect(outcome).toEqual({
      ok: false,
      message: `${DISCARD_FAILED_MESSAGE} ${DISCARD_SOME_ALREADY_SENT_MESSAGE}`,
      remainingIds: ['m3'],
      resolvedIds: ['m1', 'm2'],
    });
  });

  it('a Try again that sent some writes before the bound counts them as sent', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: true });
    const queue = makeQueue();
    queue.retryFailedMutation.mockImplementation(async (id, signal) =>
      id === 'm1' ? undefined : stalledUntilCancelled(id, signal)
    );

    const run = tryAgainFailedWrites(queue, ['m1', 'm2']);
    await vi.advanceTimersByTimeAsync(TRY_AGAIN_TIMEOUT_MS);

    expect(await run).toEqual({
      ok: false,
      message: TRY_AGAIN_UNREACHABLE_MESSAGE,
      remainingIds: ['m2'],
      resolvedIds: ['m1'],
    });
  });

  it('leaves no pending timer and no stuck flag (the action holds no component state to unmount)', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: true });
    const queue = makeQueue();
    queue.retryFailedMutation.mockImplementation(stalledUntilCancelled);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // The notice lives in the global toaster, so "navigating away" is the page unmounting while
    // the action is pending; the action holds no component state and must still settle.
    const run = runTryAgain('sync-failed:m9', async cancel => {
      await tryAgainFailedWrites(queue, ['m9'], cancel);
    });
    await vi.advanceTimersByTimeAsync(TRY_AGAIN_TIMEOUT_MS);
    await run;

    expect(isNoticeBusy('sync-failed:m9', 'action')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('a later Try again works once the connection returns, with no reload', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: true });
    const queue = makeQueue();
    queue.retryFailedMutation.mockImplementationOnce(stalledUntilCancelled);

    const first = tryAgainFailedWrites(queue, ['m1']);
    await vi.advanceTimersByTimeAsync(TRY_AGAIN_TIMEOUT_MS);
    expect((await first).ok).toBe(false);

    const second = await tryAgainFailedWrites(queue, ['m1']);

    expect(second).toEqual({ ok: true });
    expect(queue.retryFailedMutation).toHaveBeenCalledTimes(2);
  });

  it('a Try again that answers in time clears its timer', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: true });

    await tryAgainFailedWrites(makeQueue(), ['m1']);

    expect(vi.getTimerCount()).toBe(0);
  });
});
