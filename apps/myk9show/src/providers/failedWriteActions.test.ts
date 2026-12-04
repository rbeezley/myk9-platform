import { afterEach, describe, expect, it, vi } from 'vitest';
import { isNoticeBusy, noticeDiscardCount, runNoticeAction } from './noticeBusy';
import { toast } from 'sonner';
import {
  TRY_AGAIN_TIMEOUT_MS,
  TRY_AGAIN_UNREACHABLE_MESSAGE,
  discardFailedWrites,
  settleFailedWriteNotice,
  tryAgainFailedWrites,
} from './failedWriteActions';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

/** MYK9-2359: offline past sign-in expiry the notice stays honest about what each action did. */
function makeQueue() {
  return {
    retryFailedMutation: vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined),
    discardFailedMutation: vi.fn<(id: string) => Promise<boolean>>().mockResolvedValue(true),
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
    expect(outcome).toEqual({ ok: true, discardedCount: 2 });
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
    queue.discardFailedMutation = refusing(async () => true, ['m3']);
    const close = vi.fn();
    const narrow = vi.fn();

    const outcome = await discardFailedWrites(queue, ['m1', 'm2', 'm3']);
    settleFailedWriteNotice(outcome, close, 'sync-failed:m1', narrow);

    expect(narrow).toHaveBeenCalledWith(['m3']);
    expect(close).not.toHaveBeenCalled();
  });

  it('when nothing worked the notice is left as it is', async () => {
    const queue = makeQueue();
    queue.discardFailedMutation = refusing(async () => true, ['m1', 'm2']);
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
  const neverResolves = () => new Promise<void>(() => undefined);

  it('answers within the bound and frees both buttons while the lookup is still pending', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: true });
    const queue = makeQueue();
    queue.retryFailedMutation.mockImplementation(neverResolves);
    const close = vi.fn();

    const run = runNoticeAction('sync-failed:m1', 'action', () =>
      tryAgainFailedWrites(queue, ['m1']).then(outcome =>
        settleFailedWriteNotice(outcome, close, 'sync-failed:m1')
      )
    );
    expect(isNoticeBusy('sync-failed:m1', 'action')).toBe(true);
    expect(isNoticeBusy('sync-failed:m1', 'cancel')).toBe(false);

    await vi.advanceTimersByTimeAsync(TRY_AGAIN_TIMEOUT_MS);
    await run;

    expect(isNoticeBusy('sync-failed:m1', 'action')).toBe(false);
    expect(close).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(TRY_AGAIN_UNREACHABLE_MESSAGE, {
      id: 'sync-failed:m1:why',
    });
    expect(TRY_AGAIN_UNREACHABLE_MESSAGE).not.toContain('\u2014');
    expect(TRY_AGAIN_TIMEOUT_MS).toBeLessThanOrEqual(10000);
  });

  it('discardFailedWrites does not wait on a pending Try again (the notice still runs one action at a time)', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const queue = makeQueue();
    queue.retryFailedMutation.mockImplementation(neverResolves);

    void tryAgainFailedWrites(queue, ['m1']);
    const outcome = await discardFailedWrites(queue, ['m1']);

    expect(outcome).toEqual({ ok: true, discardedCount: 1 });
    expect(queue.discardFailedMutation).toHaveBeenCalledWith('m1');
  });

  it('leaves no pending timer and no stuck flag (the action holds no component state to unmount)', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: true });
    const queue = makeQueue();
    queue.retryFailedMutation.mockImplementation(neverResolves);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // The notice lives in the global toaster, so "navigating away" is the page unmounting while
    // the action is pending; the action holds no component state and must still settle.
    const run = runNoticeAction('sync-failed:m9', 'action', async () => {
      await tryAgainFailedWrites(queue, ['m9']);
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
    queue.retryFailedMutation.mockImplementationOnce(neverResolves);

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

  it('a Try again waiting on a dead connection turns off only itself, so Discard still runs', async () => {
    let release: () => void = () => undefined;
    const retry = runNoticeAction(
      'sync-failed:d1',
      'action',
      () => new Promise<void>(resolve => (release = resolve))
    );
    expect(isNoticeBusy('sync-failed:d1', 'action')).toBe(true);
    expect(isNoticeBusy('sync-failed:d1', 'cancel')).toBe(false);

    const discarded = vi.fn();
    let finishDiscard: () => void = () => undefined;
    const discard = runNoticeAction('sync-failed:d1', 'cancel', () => {
      discarded();
      return new Promise<void>(resolve => (finishDiscard = resolve));
    });
    expect(discarded).toHaveBeenCalledTimes(1);
    expect(noticeDiscardCount('sync-failed:d1')).toBe(1);
    // A running Discard turns off both buttons.
    expect(isNoticeBusy('sync-failed:d1', 'cancel')).toBe(true);
    expect(isNoticeBusy('sync-failed:d1', 'action')).toBe(true);

    finishDiscard();
    release();
    await Promise.all([retry, discard]);
    expect(isNoticeBusy('sync-failed:d1', 'cancel')).toBe(false);
    expect(isNoticeBusy('sync-failed:d1', 'action')).toBe(false);
  });

  it('Try again cannot start while a Discard runs', async () => {
    let finish: () => void = () => undefined;
    const discard = runNoticeAction(
      'sync-failed:d3',
      'cancel',
      () => new Promise<void>(resolve => (finish = resolve))
    );
    const work = vi.fn();

    await runNoticeAction('sync-failed:d3', 'action', async () => work());

    expect(work).not.toHaveBeenCalled();
    finish();
    await discard;
  });
});

describe('Discard after Try again requeued some writes (MYK9-2609)', () => {
  it('counts only the writes it removed and closes when the rest were requeued', async () => {
    const queue = makeQueue();
    queue.discardFailedMutation.mockImplementation(async id => id === 'm1');
    const close = vi.fn();
    const narrow = vi.fn();

    const outcome = await discardFailedWrites(queue, ['m1', 'm2']);
    settleFailedWriteNotice(outcome, close, 'sync-failed:m1', narrow);

    expect(outcome).toEqual({ ok: true, discardedCount: 1 });
    expect(close).toHaveBeenCalledTimes(1);
    expect(narrow).not.toHaveBeenCalled();
  });

  it('with one write requeued and one still stalled in Try again, Discard reports one removal', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const queue = makeQueue();
    queue.retryFailedMutation.mockImplementation(() => new Promise<void>(() => undefined));
    queue.discardFailedMutation.mockImplementation(async id => id === 'm2');

    void tryAgainFailedWrites(queue, ['m1', 'm2']);
    const outcome = await discardFailedWrites(queue, ['m1', 'm2']);

    expect(outcome).toEqual({ ok: true, discardedCount: 1 });
  });

  it('does not count a write that was requeued when another discard failed outright', async () => {
    const queue = makeQueue();
    queue.discardFailedMutation.mockImplementation(async id => {
      if (id === 'm3') throw new Error('db');
      return id === 'm1';
    });

    const outcome = await discardFailedWrites(queue, ['m1', 'm2', 'm3']);

    expect(outcome).toMatchObject({ ok: false, remainingIds: ['m3'], discardedCount: 1 });
  });
});

describe('notice counters are released (MYK9-2609)', () => {
  it('forgets the Discard count once the last action settles', async () => {
    await runNoticeAction('sync-failed:c1', 'cancel', async () => {
      expect(noticeDiscardCount('sync-failed:c1')).toBe(1);
    });
    expect(noticeDiscardCount('sync-failed:c1')).toBe(0);
  });

  it('keeps the count while a Try again is still pending, then releases it', async () => {
    let release: () => void = () => undefined;
    const retry = runNoticeAction(
      'sync-failed:c2',
      'action',
      () => new Promise<void>(resolve => (release = resolve))
    );
    await runNoticeAction('sync-failed:c2', 'cancel', async () => undefined);
    expect(noticeDiscardCount('sync-failed:c2')).toBe(1);

    release();
    await retry;
    expect(noticeDiscardCount('sync-failed:c2')).toBe(0);
  });
});
