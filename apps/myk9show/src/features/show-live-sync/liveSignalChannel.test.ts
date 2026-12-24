import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const channel = { on: vi.fn(), subscribe: vi.fn() };
  channel.on.mockReturnValue(channel);
  return {
    channel,
    setAuth: vi.fn(),
    getChannels: vi.fn(),
    create: vi.fn(),
    remove: vi.fn(),
  };
});

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    realtime: { setAuth: mocks.setAuth, isConnected: () => true, isDisconnecting: () => false },
    getChannels: mocks.getChannels,
    channel: mocks.create,
    removeChannel: mocks.remove,
  },
}));

import {
  LIVE_SIGNAL_DENIED_BASE_MS,
  LIVE_SIGNAL_DENIED_MAX_MS,
  LIVE_SIGNAL_LEAVE_GRACE_MS,
  LIVE_SIGNAL_RETRY_BASE_MS,
  LIVE_SIGNAL_RETRY_MAX_MS,
  liveSignalRetryDelayMs,
  announcementChangesTopic,
  parseIdSignal,
  subscribeToLiveSignal,
} from './liveSignalChannel';
import { RECONNECT_REJOIN_JITTER_MS } from './reconnectJitter';

const flush = () =>
  Promise.resolve()
    .then(() => Promise.resolve())
    .then(() => Promise.resolve());

describe('liveSignalChannel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mocks.channel.on.mockReturnValue(mocks.channel);
    mocks.setAuth.mockResolvedValue(undefined);
    mocks.create.mockReturnValue(mocks.channel);
    mocks.getChannels.mockReturnValue([]);
    mocks.remove.mockResolvedValue('ok');
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('joins one private channel per topic after auth, shared by every listener', async () => {
    const stopA = subscribeToLiveSignal('shows:changes', 'show_change', vi.fn());
    const stopB = subscribeToLiveSignal('shows:changes', 'show_change', vi.fn());
    await flush();

    expect(mocks.setAuth).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith('shows:changes', { config: { private: true } });
    expect(mocks.channel.on).toHaveBeenCalledWith(
      'broadcast',
      { event: 'show_change' },
      expect.any(Function)
    );

    stopA();
    expect(mocks.remove).not.toHaveBeenCalled();
    stopB();
    expect(mocks.remove).not.toHaveBeenCalled();
    vi.advanceTimersByTime(LIVE_SIGNAL_LEAVE_GRACE_MS);
    expect(mocks.remove).toHaveBeenCalledWith(mocks.channel);
  });

  it('keeps the channel when a listener returns within the grace period', async () => {
    const stop = subscribeToLiveSignal('t:regrace', 'e', vi.fn());
    await flush();
    stop();
    vi.advanceTimersByTime(LIVE_SIGNAL_LEAVE_GRACE_MS - 1);
    const stopAgain = subscribeToLiveSignal('t:regrace', 'e', vi.fn());
    vi.advanceTimersByTime(LIVE_SIGNAL_LEAVE_GRACE_MS * 2);

    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.remove).not.toHaveBeenCalled();
    stopAgain();
    vi.advanceTimersByTime(LIVE_SIGNAL_LEAVE_GRACE_MS);
    expect(mocks.remove).toHaveBeenCalledOnce();
  });

  it('does not reuse a channel that failed before its listener returned', async () => {
    const stop = subscribeToLiveSignal('t:failed', 'e', vi.fn());
    await flush();
    const status = mocks.channel.subscribe.mock.calls[0]?.[0] as (s: string) => void;
    status('CHANNEL_ERROR');
    stop();
    expect(mocks.remove).toHaveBeenCalledOnce();

    const stopAgain = subscribeToLiveSignal('t:failed', 'e', vi.fn());
    await flush();
    // A fresh entry, but it still honours the backoff of the failure it follows.
    expect(mocks.create).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_RETRY_MAX_MS);
    await flush();
    expect(mocks.create).toHaveBeenCalledTimes(2);
    stopAgain();
  });

  it('drops a channel that fails while held in the grace period', async () => {
    const stop = subscribeToLiveSignal('t:failgrace', 'e', vi.fn());
    await flush();
    const status = mocks.channel.subscribe.mock.calls[0]?.[0] as (s: string) => void;
    stop();
    status('TIMED_OUT');

    const stopAgain = subscribeToLiveSignal('t:failgrace', 'e', vi.fn());
    await flush();
    expect(mocks.remove).toHaveBeenCalledOnce();
    expect(mocks.create).toHaveBeenCalledTimes(2);
    stopAgain();
  });

  it('removes the channel once even when removal reports CLOSED', async () => {
    const stop = subscribeToLiveSignal('t:closed', 'e', vi.fn());
    await flush();
    const status = mocks.channel.subscribe.mock.calls[0]?.[0] as (s: string) => void;
    mocks.remove.mockImplementation(async () => {
      status('CLOSED');
      return 'ok';
    });
    stop();
    vi.advanceTimersByTime(LIVE_SIGNAL_LEAVE_GRACE_MS);

    expect(mocks.remove).toHaveBeenCalledOnce();
  });

  it('passes each payload to every listener', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = subscribeToLiveSignal('t:payload', 'e', first);
    const stopSecond = subscribeToLiveSignal('t:payload', 'e', second);
    await flush();

    const handler = mocks.channel.on.mock.calls[0]?.[2] as (m: { payload: unknown }) => void;
    handler({ payload: { id: 'x', op: 'INSERT' } });

    expect(first).toHaveBeenCalledWith({ id: 'x', op: 'INSERT' });
    expect(second).toHaveBeenCalledWith({ id: 'x', op: 'INSERT' });
    stopFirst();
    stopSecond();
  });

  it('never joins when every listener left and the grace period ended while auth was resolving', async () => {
    subscribeToLiveSignal('t:early', 'e', vi.fn())();
    vi.advanceTimersByTime(LIVE_SIGNAL_LEAVE_GRACE_MS);
    await flush();

    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('reports CHANNEL_ERROR when auth fails', async () => {
    mocks.setAuth.mockRejectedValue(new Error('no session'));
    const status = vi.fn();
    const stop = subscribeToLiveSignal('t:auth', 'e', vi.fn(), status);
    await flush();

    expect(status).toHaveBeenCalledWith('CHANNEL_ERROR');
    stop();
  });

  it('removes a stale same-topic channel before joining', async () => {
    const stale = { topic: 'realtime:t:stale' };
    mocks.getChannels.mockReturnValue([stale]);
    const stop = subscribeToLiveSignal('t:stale', 'e', vi.fn());
    await flush();

    expect(mocks.remove).toHaveBeenCalledWith(stale);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    stop();
  });

  it('backs off after an auth failure and joins once the wait is over', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    mocks.setAuth.mockRejectedValueOnce(new Error('offline'));
    const status = vi.fn();
    const first = subscribeToLiveSignal('t:retry', 'e', vi.fn(), status);
    await flush();
    const late = vi.fn();
    const second = subscribeToLiveSignal('t:retry', 'e', vi.fn(), late);
    expect(late).toHaveBeenCalledWith('CHANNEL_ERROR');
    expect(mocks.create).toHaveBeenCalledTimes(0);

    await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_RETRY_BASE_MS);
    await flush();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    first();
    second();
  });

  describe('failed joins (MYK9-3230)', () => {
    const failJoin = (call: number, message?: string) => {
      const status = mocks.channel.subscribe.mock.calls[call]?.[0] as (
        s: string,
        e?: Error
      ) => void;
      status('CHANNEL_ERROR', message ? new Error(message) : undefined);
    };

    it('removes the failed channel so the client stops its own 13 s rejoin loop', async () => {
      const stop = subscribeToLiveSignal('t:denied', 'e', vi.fn());
      await flush();
      failJoin(0, 'Unauthorized: You do not have permissions to read from this Channel topic');

      expect(mocks.remove).toHaveBeenCalledWith(mocks.channel);
      stop();
    });

    it('re-joins a refused topic only after a long, growing wait', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const stop = subscribeToLiveSignal('t:denied2', 'e', vi.fn());
      await flush();
      failJoin(0, 'Unauthorized');

      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_DENIED_BASE_MS - 1);
      expect(mocks.create).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(mocks.create).toHaveBeenCalledTimes(2);

      failJoin(1, 'Unauthorized');
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_DENIED_BASE_MS * 2 - 1);
      expect(mocks.create).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(mocks.create).toHaveBeenCalledTimes(3);
      stop();
    });

    it('retries other failures sooner, and a successful join resets the wait', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const stop = subscribeToLiveSignal('t:flaky', 'e', vi.fn());
      await flush();
      failJoin(0);
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_RETRY_BASE_MS);
      await flush();
      expect(mocks.create).toHaveBeenCalledTimes(2);

      (mocks.channel.subscribe.mock.calls[1]?.[0] as (s: string) => void)('SUBSCRIBED');
      failJoin(1);
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_RETRY_BASE_MS);
      await flush();
      expect(mocks.create).toHaveBeenCalledTimes(3);
      stop();
    });

    it('stops retrying once the last listener leaves', async () => {
      const stop = subscribeToLiveSignal('t:leave', 'e', vi.fn());
      await flush();
      failJoin(0, 'Unauthorized');
      stop();
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_DENIED_MAX_MS * 2);
      await flush();

      expect(mocks.create).toHaveBeenCalledTimes(1);
    });

    it('keeps the wait when a refused topic is unsubscribed and subscribed again', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const stop = subscribeToLiveSignal('t:churn', 'e', vi.fn());
      await flush();
      failJoin(0, 'Unauthorized: You do not have permissions');
      stop();

      const again = subscribeToLiveSignal('t:churn', 'e', vi.fn());
      await flush();
      expect(mocks.create).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_DENIED_BASE_MS);
      await flush();
      expect(mocks.create).toHaveBeenCalledTimes(2);
      again();
    });

    it("joins backed-off topics after this device's share of the spread once online", async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const share = RECONNECT_REJOIN_JITTER_MS / 2;
      const stop = subscribeToLiveSignal('t:online', 'e', vi.fn());
      await flush();
      failJoin(0, 'Unauthorized');
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(share - 1);
      expect(mocks.create).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(mocks.create).toHaveBeenCalledTimes(2);
      stop();
    });

    it('keeps backing off when auth fails on a re-join', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const stop = subscribeToLiveSignal('t:authretry', 'e', vi.fn());
      await flush();
      failJoin(0);
      mocks.setAuth.mockRejectedValueOnce(new Error('offline'));
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_RETRY_BASE_MS);
      await flush();
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_RETRY_BASE_MS * 2);
      await flush();
      expect(mocks.create).toHaveBeenCalledTimes(2);
      stop();
    });

    it('keeps backing off when auth fails right after an online reset', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const stop = subscribeToLiveSignal('t:onlineauth', 'e', vi.fn());
      await flush();
      failJoin(0);
      mocks.setAuth.mockRejectedValueOnce(new Error('offline'));
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(RECONNECT_REJOIN_JITTER_MS / 2);
      await flush();
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_RETRY_BASE_MS);
      await flush();
      expect(mocks.create).toHaveBeenCalledTimes(2);
      stop();
    });

    it('does not leave a dead entry when a listener returns after an idle retry fired', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const first = subscribeToLiveSignal('t:idle', 'e', vi.fn());
      await flush();
      failJoin(0, 'Unauthorized');
      first();
      const second = subscribeToLiveSignal('t:idle', 'e', vi.fn());
      await flush();
      const third = subscribeToLiveSignal('t:idle', 'e', vi.fn());
      second();
      third();
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_DENIED_BASE_MS);
      const back = subscribeToLiveSignal('t:idle', 'e', vi.fn());
      await flush();
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_DENIED_MAX_MS);
      await flush();
      expect(mocks.create.mock.calls.length).toBeGreaterThanOrEqual(2);
      back();
    });

    it('keeps backing off when a remounted refused topic fails to authenticate on its re-join', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const first = subscribeToLiveSignal('t:remountauth', 'e', vi.fn());
      await flush();
      failJoin(0, 'Unauthorized');
      first();
      const again = subscribeToLiveSignal('t:remountauth', 'e', vi.fn());
      mocks.setAuth.mockRejectedValueOnce(new Error('offline'));
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_DENIED_BASE_MS);
      await flush();
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_RETRY_BASE_MS * 2);
      await flush();
      await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_DENIED_MAX_MS);
      await flush();
      expect(mocks.create).toHaveBeenCalledTimes(2);
      again();
    });

    it('never exceeds the cap after jitter', () => {
      expect(liveSignalRetryDelayMs(50, false, 1)).toBe(LIVE_SIGNAL_RETRY_MAX_MS);
      expect(liveSignalRetryDelayMs(50, true, 1)).toBe(LIVE_SIGNAL_DENIED_MAX_MS);
    });

    it('caps the wait and never retries a refused topic faster than a normal failure', () => {
      expect(liveSignalRetryDelayMs(50, false, 0.5)).toBe(LIVE_SIGNAL_RETRY_MAX_MS);
      expect(liveSignalRetryDelayMs(50, true, 0.5)).toBe(LIVE_SIGNAL_DENIED_MAX_MS);
      expect(liveSignalRetryDelayMs(1, true, 0)).toBeGreaterThan(
        liveSignalRetryDelayMs(1, false, 1)
      );
    });
  });

  it('builds the per-show announcement topic', () => {
    expect(announcementChangesTopic('abc')).toBe('show:abc:announcements');
  });

  it('parses only id signals', () => {
    expect(parseIdSignal({ id: 'a', op: 'DELETE' })).toEqual({ id: 'a', op: 'DELETE' });
    expect(parseIdSignal({ id: 'a' })).toEqual({ id: 'a', op: 'UPDATE' });
    expect(parseIdSignal({ op: 'DELETE' })).toBeNull();
    expect(parseIdSignal({ id: '' })).toBeNull();
    expect(parseIdSignal(null)).toBeNull();
    expect(parseIdSignal([])).toBeNull();
  });
});
