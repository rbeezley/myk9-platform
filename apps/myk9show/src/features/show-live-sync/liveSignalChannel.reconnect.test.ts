/**
 * MYK9-3421: after a long connection drop each live topic must join once, not once per retry that
 * ran while the socket was down. Runs the real Supabase realtime client over a fake WebSocket,
 * because the fault is in the client's own send buffer.
 */
import { RealtimeClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const holder = vi.hoisted(() => ({ client: null as unknown }));

vi.mock('@/services/database/supabaseClient', () => {
  const client = () => holder.client as RealtimeClient;
  return {
    supabase: {
      get realtime() {
        return client();
      },
      getChannels: () => client().getChannels(),
      channel: (...args: Parameters<RealtimeClient['channel']>) => client().channel(...args),
      removeChannel: (channel: Parameters<RealtimeClient['removeChannel']>[0]) =>
        client().removeChannel(channel),
    },
  };
});

import { subscribeToLiveSignal, type LiveSignalStatus } from './liveSignalChannel';

/** `refused`: each connection attempt is closed before it opens. `silent`: nothing opens or answers. */
type Network = 'up' | 'refused' | 'silent';

let network: Network = 'up';
let sent: Array<{ topic: string; event: string }> = [];
let sockets: FakeSocket[] = [];

class FakeSocket {
  readyState = 0;
  bufferedAmount = 0;
  binaryType = 'arraybuffer';
  onopen: () => void = () => {};
  onclose: (event: { code: number }) => void = () => {};
  onerror: () => void = () => {};
  onmessage: (event: { data: string }) => void = () => {};

  constructor() {
    sockets.push(this);
    const attempted = network;
    setTimeout(
      () => {
        if (attempted !== 'up') return this.drop();
        this.readyState = 1;
        this.onopen();
      },
      attempted === 'silent' ? 20_000 : 10
    );
  }

  send(data: string) {
    if (network !== 'up' || this.readyState !== 1) return;
    const [joinRef, ref, topic, event] = JSON.parse(data) as string[];
    sent.push({ topic: topic!, event: event! });
    setTimeout(() => {
      this.onmessage({
        data: JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]),
      });
    }, 10);
  }

  drop() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose({ code: 4000 });
  }

  /** As in a browser: closing takes a moment, and the close event comes later. */
  close() {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    setTimeout(() => this.drop(), 300);
  }
}

/** The client's internal socket, read only to count the callbacks it holds. */
interface ClientInternals {
  socketAdapter: { getSocket(): { stateChangeCallbacks: { message: unknown[] } } };
}

const TOPIC = 'show:1:changes';
const joins = () => sent.filter(m => m.topic === `realtime:${TOPIC}` && m.event === 'phx_join');

describe('liveSignalChannel after a long drop', () => {
  let stop: () => void = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    network = 'up';
    sent = [];
    sockets = [];
    holder.client = new RealtimeClient('wss://realtime.test/realtime/v1', {
      params: { apikey: 'test-key' },
      transport: FakeSocket as unknown as typeof WebSocket,
    });
  });

  afterEach(async () => {
    stop();
    void (holder.client as RealtimeClient).removeAllChannels();
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
  });

  it.each<Network>(['refused', 'silent'])(
    'joins once when the network returns after being %s for 160 s',
    async outage => {
      const statuses: LiveSignalStatus[] = [];
      stop = subscribeToLiveSignal(TOPIC, 'showday_change', vi.fn(), s => statuses.push(s));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(statuses.at(-1)).toBe('SUBSCRIBED');

      network = outage;
      // A silent network is only noticed when a heartbeat goes unanswered.
      if (outage === 'refused') sockets.at(-1)!.drop();
      await vi.advanceTimersByTimeAsync(160_000);
      expect(statuses.at(-1)).not.toBe('SUBSCRIBED');

      sent = [];
      network = 'up';
      await vi.advanceTimersByTimeAsync(60_000);

      expect(statuses.at(-1)).toBe('SUBSCRIBED');
      expect(joins()).toHaveLength(1);
      expect(sent.filter(m => m.event === 'phx_leave')).toHaveLength(0);
    }
  );

  it('joins once when a screen remounts while the network is down', async () => {
    stop = subscribeToLiveSignal(TOPIC, 'showday_change', vi.fn(), () => {});
    await vi.advanceTimersByTimeAsync(1_000);

    network = 'refused';
    sockets.at(-1)!.drop();
    sent = [];
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(1_000);
      stop();
      stop = subscribeToLiveSignal(TOPIC, 'showday_change', vi.fn(), () => {});
    }
    network = 'up';
    await vi.advanceTimersByTimeAsync(60_000);

    expect(joins()).toHaveLength(1);
  });

  it('joins a screen first opened during the outage twice at most, not once per retry', async () => {
    stop = subscribeToLiveSignal('show:2:changes', 'showday_change', vi.fn());
    await vi.advanceTimersByTimeAsync(1_000);
    network = 'refused';
    sockets.at(-1)!.drop();
    const stopOther = stop;

    const statuses: LiveSignalStatus[] = [];
    const stopNew = subscribeToLiveSignal(TOPIC, 'showday_change', vi.fn(), s => statuses.push(s));
    stop = () => {
      stopOther();
      stopNew();
    };
    sent = [];
    await vi.advanceTimersByTimeAsync(60_000);
    expect(statuses).toEqual(['CHANNEL_ERROR']);

    network = 'up';
    await vi.advanceTimersByTimeAsync(60_000);

    expect(statuses.at(-1)).toBe('SUBSCRIBED');
    // The join the client held, plus its own rejoin.
    expect(joins().length).toBeLessThanOrEqual(2);
  });

  it('joins once when a screen is left and reopened repeatedly while the network is down', async () => {
    stop = subscribeToLiveSignal(TOPIC, 'showday_change', vi.fn());
    await vi.advanceTimersByTimeAsync(1_000);
    network = 'refused';
    sockets.at(-1)!.drop();
    sent = [];
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(12_000);
      stop();
      await vi.advanceTimersByTimeAsync(8_000);
      stop = subscribeToLiveSignal(TOPIC, 'showday_change', vi.fn());
    }
    network = 'up';
    await vi.advanceTimersByTimeAsync(60_000);

    expect(joins()).toHaveLength(1);
  });

  // The client adds a set on each of its own reconnect attempts; waiting topics must add none.
  it('adds no client callbacks of its own while it waits out a long outage', async () => {
    stop = subscribeToLiveSignal(TOPIC, 'showday_change', vi.fn());
    await vi.advanceTimersByTimeAsync(1_000);
    network = 'refused';
    sockets.at(-1)!.drop();
    await vi.advanceTimersByTimeAsync(60_000);
    const callbacks = () =>
      (holder.client as unknown as ClientInternals).socketAdapter.getSocket().stateChangeCallbacks
        .message.length;
    const before = callbacks();
    const attempts = sockets.length;

    await vi.advanceTimersByTimeAsync(600_000);

    expect(callbacks() - before).toBeLessThanOrEqual(sockets.length - attempts);
  });

  it('joins a screen opened while the idle socket is still closing', async () => {
    stop = subscribeToLiveSignal(TOPIC, 'showday_change', vi.fn());
    await vi.advanceTimersByTimeAsync(1_000);
    stop();
    // Run to the moment the client starts its own disconnect, a while after the last channel.
    const socket = sockets.at(-1)!;
    while (socket.readyState === 1) await vi.advanceTimersByTimeAsync(100);
    expect(socket.readyState).toBe(2);

    const statuses: LiveSignalStatus[] = [];
    stop = subscribeToLiveSignal(TOPIC, 'showday_change', vi.fn(), s => statuses.push(s));
    await vi.advanceTimersByTimeAsync(30_000);

    expect(statuses.at(-1)).toBe('SUBSCRIBED');
  });
});
