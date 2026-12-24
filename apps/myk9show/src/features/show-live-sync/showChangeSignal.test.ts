import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeChannel } from '@supabase/supabase-js';

const client = vi.hoisted(() => ({
  channel: vi.fn(),
  removeChannel: vi.fn(),
  getChannels: vi.fn(() => []),
  realtime: { setAuth: vi.fn(), isConnected: vi.fn(() => true), isDisconnecting: () => false },
}));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: client }));

import { LIVE_SIGNAL_RETRY_BASE_MS } from './liveSignalChannel';
import {
  SHOW_CHANGE_LEAVE_GRACE_MS,
  showChangesTopic,
  subscribeToShowChanges,
  type ShowChangeSignal,
} from './showChangeSignal';

type BroadcastHandler = (message: { payload: unknown }) => void;
type StatusHandler = (status: string) => void;

interface FakeChannel {
  on: ReturnType<typeof vi.fn>;
  subscribe: ReturnType<typeof vi.fn>;
  emit: (payload: unknown) => void;
  setStatus: (status: string) => void;
}

function createClient() {
  const channels: FakeChannel[] = [];
  client.channel.mockReset().mockImplementation(() => {
    let broadcastHandler: BroadcastHandler | undefined;
    let statusHandler: StatusHandler | undefined;
    const fake: FakeChannel = {
      on: vi.fn((_kind, _filter, handler: BroadcastHandler) => {
        broadcastHandler = handler;
        return fake;
      }),
      subscribe: vi.fn((handler: StatusHandler) => {
        statusHandler = handler;
        return fake;
      }),
      emit: payload => broadcastHandler?.({ payload }),
      setStatus: status => statusHandler?.(status),
    };
    channels.push(fake);
    return fake as unknown as RealtimeChannel;
  });
  client.removeChannel.mockReset().mockResolvedValue('ok');
  client.realtime.setAuth.mockReset().mockResolvedValue(undefined);

  return {
    channel: client.channel,
    channels,
    removeChannel: client.removeChannel,
    setAuth: client.realtime.setAuth,
    isConnected: client.realtime.isConnected,
  };
}

const finishRealtimeAuth = () => vi.advanceTimersByTimeAsync(0);

describe('showChangeSignal', () => {
  // The registry is module state shared by every test, so each one uses its own show.
  let showId: string;
  let shows = 0;
  let fake: ReturnType<typeof createClient>;

  beforeEach(() => {
    vi.useFakeTimers();
    showId = `show-${++shows}`;
    fake = createClient();
  });
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('authenticates Realtime before joining the private show topic', async () => {
    subscribeToShowChanges('4584f257-19b5-4016-aae6-5e7827b769cb', vi.fn());
    expect(fake.setAuth).toHaveBeenCalledOnce();
    expect(fake.channel).not.toHaveBeenCalled();
    await finishRealtimeAuth();

    expect(showChangesTopic('4584f257-19b5-4016-aae6-5e7827b769cb')).toBe(
      'show:4584f257-19b5-4016-aae6-5e7827b769cb:changes'
    );
    expect(fake.channel).toHaveBeenCalledWith('show:4584f257-19b5-4016-aae6-5e7827b769cb:changes', {
      config: { private: true },
    });
    expect(fake.channels[0].on).toHaveBeenCalledWith(
      'broadcast',
      { event: 'showday_change' },
      expect.any(Function)
    );
  });

  it('accepts database Broadcast ids and fans normalized signals out to every consumer', async () => {
    const first = vi.fn();
    const second = vi.fn();

    subscribeToShowChanges(showId, first);
    subscribeToShowChanges(showId, second);
    await finishRealtimeAuth();
    fake.channels[0].emit({ table: 'entries' } satisfies ShowChangeSignal);
    fake.channels[0].emit({
      table: 'classes',
      id: 'scope:c54ff90a-a859-40d8-b7e7-54d7b57601a3',
    });
    fake.channels[0].emit({
      table: 'classes',
      id: 'reconcile:c54ff90a-a859-40d8-b7e7-54d7b57601a3',
    });
    fake.channels[0].emit({ table: 'entries', id: 'legacy-row-id' });
    fake.channels[0].emit({ table: 'paperwork_prints' });
    fake.channels[0].emit({ table: 'entries', id: 7 });
    fake.channels[0].emit({ table: 'dogs' });

    expect(fake.channel).toHaveBeenCalledTimes(1);
    expect(first.mock.calls).toEqual([
      [{ table: 'entries' }],
      [
        {
          table: 'classes',
          classIds: ['c54ff90a-a859-40d8-b7e7-54d7b57601a3'],
        },
      ],
      [{ table: 'classes', id: 'c54ff90a-a859-40d8-b7e7-54d7b57601a3' }],
      [{ table: 'entries' }],
      [{ table: 'paperwork_prints' }],
    ]);
    expect(second.mock.calls).toEqual([
      [{ table: 'entries' }],
      [
        {
          table: 'classes',
          classIds: ['c54ff90a-a859-40d8-b7e7-54d7b57601a3'],
        },
      ],
      [{ table: 'classes', id: 'c54ff90a-a859-40d8-b7e7-54d7b57601a3' }],
      [{ table: 'entries' }],
      [{ table: 'paperwork_prints' }],
    ]);
  });

  it('removes the shared channel only after the final consumer unsubscribes', async () => {
    const unsubscribeFirst = subscribeToShowChanges(showId, vi.fn());
    const unsubscribeSecond = subscribeToShowChanges(showId, vi.fn());
    await finishRealtimeAuth();

    unsubscribeFirst();
    expect(fake.removeChannel).not.toHaveBeenCalled();

    unsubscribeSecond();
    expect(fake.removeChannel).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SHOW_CHANGE_LEAVE_GRACE_MS);
    expect(fake.removeChannel).toHaveBeenCalledOnce();
    expect(fake.removeChannel).toHaveBeenCalledWith(fake.channels[0]);
  });

  it('keeps the channel when a consumer returns within the grace period', async () => {
    const unsubscribe = subscribeToShowChanges(showId, vi.fn());
    await finishRealtimeAuth();
    unsubscribe();
    vi.advanceTimersByTime(SHOW_CHANGE_LEAVE_GRACE_MS - 1);
    const again = subscribeToShowChanges(showId, vi.fn());
    vi.advanceTimersByTime(SHOW_CHANGE_LEAVE_GRACE_MS * 2);

    expect(fake.channel).toHaveBeenCalledTimes(1);
    expect(fake.removeChannel).not.toHaveBeenCalled();
    again();
    vi.advanceTimersByTime(SHOW_CHANGE_LEAVE_GRACE_MS);
    expect(fake.removeChannel).toHaveBeenCalledOnce();
  });

  it('does not let old asynchronous cleanup disconnect a rapid re-subscription', async () => {
    const unsubscribe = subscribeToShowChanges(showId, vi.fn());
    unsubscribe();

    const listener = vi.fn();
    subscribeToShowChanges(showId, listener);
    await finishRealtimeAuth();
    fake.channels[0].emit({ table: 'classes' });

    expect(fake.channel).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ table: 'classes' });
    expect(fake.removeChannel).not.toHaveBeenCalled();
  });

  it('does not reuse a channel that failed before its consumer returned', async () => {
    const unsubscribe = subscribeToShowChanges(showId, vi.fn());
    await finishRealtimeAuth();
    fake.channels[0].setStatus('CHANNEL_ERROR');
    unsubscribe();
    expect(fake.removeChannel).toHaveBeenCalledOnce();

    const again = subscribeToShowChanges(showId, vi.fn());
    await finishRealtimeAuth();
    // A remount does not skip the backoff.
    expect(fake.channel).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_RETRY_BASE_MS * 2);
    expect(fake.setAuth).toHaveBeenCalledTimes(2);
    expect(fake.channel).toHaveBeenCalledTimes(2);
    again();
  });

  it('drops a channel that fails while held in the grace period', async () => {
    const unsubscribe = subscribeToShowChanges(showId, vi.fn());
    await finishRealtimeAuth();
    unsubscribe();
    fake.channels[0].setStatus('TIMED_OUT');

    const again = subscribeToShowChanges(showId, vi.fn());
    await finishRealtimeAuth();
    expect(fake.removeChannel).toHaveBeenCalledOnce();
    expect(fake.channel).toHaveBeenCalledTimes(2);
    again();
  });

  it('removes the channel once even when removal reports CLOSED', async () => {
    const unsubscribe = subscribeToShowChanges(showId, vi.fn());
    await finishRealtimeAuth();
    fake.removeChannel.mockImplementation(async () => {
      fake.channels[0].setStatus('CLOSED');
      return 'ok' as const;
    });
    unsubscribe();
    vi.advanceTimersByTime(SHOW_CHANGE_LEAVE_GRACE_MS);

    expect(fake.removeChannel).toHaveBeenCalledOnce();
  });

  it('does not reuse an entry whose auth failed while held in the grace period', async () => {
    fake.setAuth.mockRejectedValueOnce(new Error('no session'));
    subscribeToShowChanges(showId, vi.fn())();
    await finishRealtimeAuth();
    await finishRealtimeAuth();

    const again = subscribeToShowChanges(showId, vi.fn());
    await finishRealtimeAuth();
    expect(fake.setAuth).toHaveBeenCalledTimes(2);
    expect(fake.channel).toHaveBeenCalledTimes(1);
    again();
  });

  it('never joins when the grace period ends while auth is still resolving', async () => {
    let resolveAuth: () => void = () => {};
    fake.setAuth.mockReturnValueOnce(new Promise<void>(resolve => (resolveAuth = resolve)));
    subscribeToShowChanges(showId, vi.fn())();
    vi.advanceTimersByTime(SHOW_CHANGE_LEAVE_GRACE_MS);
    resolveAuth();
    await finishRealtimeAuth();
    await finishRealtimeAuth();

    expect(fake.channel).not.toHaveBeenCalled();
  });

  it('reports connection state to every registered status listener', async () => {
    const firstStatus = vi.fn();
    const secondStatus = vi.fn();

    subscribeToShowChanges(showId, vi.fn(), firstStatus);
    subscribeToShowChanges(showId, vi.fn(), secondStatus);
    await finishRealtimeAuth();
    fake.channels[0].setStatus('SUBSCRIBED');
    fake.channels[0].setStatus('CHANNEL_ERROR');

    expect(firstStatus.mock.calls).toEqual([['SUBSCRIBED'], ['CHANNEL_ERROR']]);
    expect(secondStatus.mock.calls).toEqual([['SUBSCRIBED'], ['CHANNEL_ERROR']]);
  });

  it('replays the current channel status to a consumer that mounts later', async () => {
    subscribeToShowChanges(showId, vi.fn(), vi.fn());
    await finishRealtimeAuth();
    fake.channels[0].setStatus('SUBSCRIBED');

    const lateStatus = vi.fn();
    subscribeToShowChanges(showId, vi.fn(), lateStatus);

    expect(lateStatus).toHaveBeenCalledWith('SUBSCRIBED');
  });

  it('removes an errored channel and backs off instead of leaving it to rejoin', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const stop = subscribeToShowChanges(showId, vi.fn());
    await finishRealtimeAuth();
    fake.channels[0].setStatus('CHANNEL_ERROR');

    expect(fake.removeChannel).toHaveBeenCalledExactlyOnceWith(fake.channels[0]);
    await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_RETRY_BASE_MS - 1);
    expect(fake.channel).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.channel).toHaveBeenCalledTimes(2);

    // The second failure waits twice as long.
    fake.channels[1].setStatus('CHANNEL_ERROR');
    await vi.advanceTimersByTimeAsync(LIVE_SIGNAL_RETRY_BASE_MS * 2 - 1);
    expect(fake.channel).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.channel).toHaveBeenCalledTimes(3);
    stop();
  });
});
