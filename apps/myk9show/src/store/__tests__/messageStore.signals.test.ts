import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMessageStore } from '../messageStore';
import type { DbMessage, DbThread } from '../messageStore.types';
import type { LiveSignalStatus } from '@/features/show-live-sync/liveSignalChannel';
import { RECONNECT_REJOIN_JITTER_MS } from '@/features/show-live-sync/reconnectJitter';

const live = vi.hoisted(() => ({
  subs: [] as Array<{
    topic: string;
    listener: (payload: unknown) => void;
    onStatus?: ((status: LiveSignalStatus) => void) | undefined;
    stop: ReturnType<typeof vi.fn>;
  }>,
}));
vi.mock('@/features/show-live-sync/liveSignalChannel', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/show-live-sync/liveSignalChannel')>()),
  subscribeToLiveSignal: vi.fn(
    (
      topic: string,
      _event: string,
      listener: (payload: unknown) => void,
      onStatus?: (status: LiveSignalStatus) => void
    ) => {
      const stop = vi.fn();
      live.subs.push({ topic, listener, onStatus, stop });
      return stop;
    }
  ),
}));

// A paged read: `.order().order().range()` resolves to the rows (all fit one page here).
const pages = <T>(data: T[]) => {
  const query = {
    order: () => query,
    range: async () => ({ data, error: null }),
  };
  return query;
};

const db = vi.hoisted(() => ({
  threads: [] as DbThread[],
  messages: [] as DbMessage[],
  threadReads: 0,
  showReads: 0,
  requestedIds: [] as string[][],
  failIdReads: false,
  names: [] as Array<{ sender_id: string; sender_name: string }>,
  nameReads: 0,
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    rpc: vi.fn(() => {
      db.nameReads += 1;
      return Promise.resolve({ data: db.names, error: null });
    }),
    from: (table: string) => ({
      select: () => ({
        in: (column: string, values: string[]) => {
          if (table === 'people') return Promise.resolve({ data: [], error: null });
          if (table === 'show_messages' && column === 'id') {
            // The live refresh reads the changed rows by id.
            db.threadReads += 1;
            db.requestedIds.push(values);
            if (db.failIdReads) return Promise.resolve({ data: null, error: new Error('down') });
            return Promise.resolve({
              data: db.messages.filter(m => values.includes(m.id)),
              error: null,
            });
          }
          if (column === 'show_id') {
            db.showReads += 1;
            return pages(db.threads.filter(t => values.includes(t.show_id)));
          }
          return pages(db.messages.filter(m => values.includes(m.thread_id)));
        },
      }),
    }),
  },
}));
vi.mock('@/services/LoggingService', () => ({ logger: { error: vi.fn(), debug: vi.fn() } }));
const toasts = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock('@/store/toastStore', () => ({ useToastStore: { getState: () => toasts } }));

const stamp = '2026-12-14T10:00:00.000Z';
const thread: DbThread = {
  id: 'thread-1',
  show_id: 'show-1',
  participant_id: 'participant-1',
  last_message_at: stamp,
  created_at: stamp,
};
const message = (id: string, extra: Partial<DbMessage> = {}): DbMessage => ({
  id,
  show_id: 'show-1',
  thread_id: 'thread-1',
  sender_id: 'participant-1',
  body: `body ${id}`,
  group_label: null,
  read_at: null,
  created_at: stamp,
  ...extra,
});
const signal = (id: string, op: 'INSERT' | 'UPDATE' = 'INSERT', extra = {}) => ({
  id,
  thread_id: 'thread-1',
  show_id: 'show-1',
  sender_id: 'participant-1',
  op,
  ...extra,
});

describe('message live signals', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // A minute after the fixtures were sent, so they are still news (MYK9-3293).
    vi.setSystemTime(new Date(Date.parse(stamp) + 60_000));
    useMessageStore.getState().reset();
    useMessageStore.getState().setCurrentUserId('me');
    live.subs.length = 0;
    db.threads = [thread];
    db.messages = [];
    db.threadReads = 0;
    db.showReads = 0;
    db.requestedIds = [];
    db.failIdReads = false;
    db.names = [];
    db.nameReads = 0;
    toasts.addToast.mockReset();
    // No reconnect spread, so a rejoin recovers inside `settle`.
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    useMessageStore.getState().reset();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const joined = async (showIds = ['show-1']) => {
    await useMessageStore.getState().subscribe(showIds);
    return live.subs[0]!;
  };
  const settle = () => vi.advanceTimersByTimeAsync(400);

  it('listens on the own topic and one staff topic per staff show, following the set', async () => {
    useMessageStore.getState().setStaffShowIds(['show-1', 'show-2']);
    await joined();

    expect(live.subs.map(s => s.topic).sort()).toEqual([
      'show:show-1:message-staff',
      'show:show-2:message-staff',
      'user:me:messages',
    ]);

    useMessageStore.getState().setStaffShowIds(['show-1']);
    const dropped = live.subs.find(s => s.topic === 'show:show-2:message-staff');
    expect(dropped?.stop).toHaveBeenCalledTimes(1);
    const kept = live.subs.find(s => s.topic === 'show:show-1:message-staff');
    expect(kept?.stop).not.toHaveBeenCalled();

    useMessageStore.getState().unsubscribe();
    expect(kept?.stop).toHaveBeenCalledTimes(1);
  });

  it('joins before it reads, so a message sent while threads load is signalled', async () => {
    const order: string[] = [];
    const first = useMessageStore.getState().subscribe(['show-1']);
    order.push(live.subs.length > 0 ? 'joined' : 'not joined');
    await first;

    expect(order).toEqual(['joined']);
  });

  it('adds a live insert from one thread read and toasts it once', async () => {
    const sub = await joined();
    db.messages = [message('m1')];
    db.threadReads = 0;

    sub.listener(signal('m1'));
    await settle();

    expect(db.threadReads).toBe(1);
    expect(useMessageStore.getState().messagesByThread['thread-1']?.map(m => m.id)).toEqual(['m1']);
    expect(toasts.addToast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'msg-m1' })
    );
  });

  it('names a secretary reply that arrives live, and asks the server once per new sender', async () => {
    useMessageStore.getState().setCurrentUserId('participant-1');
    const sub = await joined();
    db.names = [{ sender_id: 'secretary-1', sender_name: 'Laura Lee' }];
    db.messages = [
      message('r1', { sender_id: 'secretary-1' }),
      message('r2', { sender_id: 'secretary-1', created_at: '2026-12-14T10:01:00.000Z' }),
    ];

    sub.listener(signal('r1', 'INSERT', { sender_id: 'secretary-1' }));
    await settle();
    sub.listener(signal('r2', 'INSERT', { sender_id: 'secretary-1' }));
    await settle();

    expect(
      useMessageStore.getState().messagesByThread['thread-1']?.map(m => m.sender_name)
    ).toEqual(['Laura Lee', 'Laura Lee']);
    expect(db.nameReads).toBe(1);
  });

  it('names a first reply that arrived while offline when the reconnect re-reads the show', async () => {
    useMessageStore.getState().setCurrentUserId('participant-1');
    const sub = await joined();
    sub.onStatus?.('SUBSCRIBED');
    await settle();
    db.names = [{ sender_id: 'secretary-1', sender_name: 'Laura Lee' }];
    db.messages = [message('missed', { sender_id: 'secretary-1' })];

    sub.onStatus?.('CLOSED');
    sub.onStatus?.('SUBSCRIBED');
    await settle();

    expect(
      useMessageStore.getState().messagesByThread['thread-1']?.map(m => m.sender_name)
    ).toEqual(['Laura Lee']);
  });

  it('names a live reply from a new sender in a thread the staff user does not own', async () => {
    const sub = await joined();
    db.names = [{ sender_id: 'participant-1', sender_name: 'Pat Exhibitor' }];
    db.messages = [message('s1')];

    sub.listener(signal('s1'));
    await settle();

    expect(useMessageStore.getState().messagesByThread['thread-1']?.[0]?.sender_name).toBe(
      'Pat Exhibitor'
    );
  });

  it('keeps resolved sender names when a reconnect re-reads the show', async () => {
    useMessageStore.getState().setCurrentUserId('participant-1');
    const sub = await joined();
    sub.onStatus?.('SUBSCRIBED');
    await settle();
    db.names = [{ sender_id: 'secretary-1', sender_name: 'Laura Lee' }];
    db.messages = [message('r1', { sender_id: 'secretary-1' })];
    sub.listener(signal('r1', 'INSERT', { sender_id: 'secretary-1' }));
    await settle();

    db.messages = [
      message('r1', { sender_id: 'secretary-1' }),
      message('r2', { sender_id: 'secretary-1', created_at: '2026-12-14T10:01:00.000Z' }),
    ];
    sub.onStatus?.('CLOSED');
    sub.onStatus?.('SUBSCRIBED');
    await settle();

    expect(
      useMessageStore.getState().messagesByThread['thread-1']?.map(m => m.sender_name)
    ).toEqual(['Laura Lee', 'Laura Lee']);
  });

  it('reads a thread once for a burst of signals and orders messages by time', async () => {
    const sub = await joined();
    db.messages = [
      message('m2', { created_at: '2026-12-14T10:02:00.000Z' }),
      message('m1', { created_at: '2026-12-14T10:01:00.000Z' }),
    ];
    db.threadReads = 0;

    for (const id of ['m2', 'm1', 'm2']) sub.listener(signal(id));
    await settle();

    expect(db.threadReads).toBe(1);
    expect(useMessageStore.getState().messagesByThread['thread-1']?.map(m => m.id)).toEqual([
      'm1',
      'm2',
    ]);
    expect(useMessageStore.getState().threads[0]?.last_message_at).toBe('2026-12-14T10:02:00.000Z');
  });

  it('does not toast for messages it already held, its own, or read ones', async () => {
    db.messages = [message('known')];
    const sub = await joined();
    db.messages = [
      message('known'),
      message('mine', { sender_id: 'me' }),
      message('seen', { read_at: stamp }),
    ];

    sub.listener(signal('known', 'UPDATE'));
    sub.listener(signal('mine'));
    sub.listener(signal('seen'));
    await settle();

    expect(db.requestedIds).toEqual([['known', 'mine', 'seen']]);
    expect(toasts.addToast).not.toHaveBeenCalled();
    expect(useMessageStore.getState().messagesByThread['thread-1']).toHaveLength(3);
  });

  it('applies a read receipt from the re-read', async () => {
    db.messages = [message('m1')];
    const sub = await joined();
    expect(useMessageStore.getState().unreadCount).toBe(1);
    db.messages = [message('m1', { read_at: stamp })];

    sub.listener(signal('m1', 'UPDATE'));
    await settle();

    expect(useMessageStore.getState().messagesByThread['thread-1']?.[0]?.read_at).toBe(stamp);
    expect(useMessageStore.getState().unreadCount).toBe(0);
  });

  it('loads the show threads, and toasts, for a message in a thread it has not seen', async () => {
    db.threads = [];
    const sub = await joined();
    db.threads = [thread];
    db.messages = [message('m1')];

    sub.listener(signal('m1'));
    await settle();

    expect(useMessageStore.getState().threads).toHaveLength(1);
    expect(toasts.addToast).toHaveBeenCalledTimes(1);
  });

  it('keeps an old unread message in the inbox without replaying it as a new toast', async () => {
    db.threads = [];
    const sub = await joined();
    db.threads = [thread];
    // MYK9-3293: a Dec 4 waitlist offer, still unread, found by a later read on another day.
    db.messages = [message('old-offer', { created_at: '2026-12-04T18:00:00.000Z' })];

    sub.listener(signal('old-offer'));
    await settle();

    expect(useMessageStore.getState().messagesByThread['thread-1']?.map(m => m.id)).toEqual([
      'old-offer',
    ]);
    expect(useMessageStore.getState().unreadCount).toBe(1);
    expect(toasts.addToast).not.toHaveBeenCalled();
  });

  it('ignores signals for shows it is not subscribed to and malformed ones', async () => {
    const sub = await joined();
    db.threadReads = 0;

    sub.listener(signal('m1', 'INSERT', { show_id: 'other-show' }));
    sub.listener({ id: 'm1' });
    await settle();

    expect(db.threadReads).toBe(0);
  });

  it('keeps an in-flight optimistic send when a re-read lands', async () => {
    db.messages = [message('m1')];
    const sub = await joined();
    const temp = message('temp-1', { sender_id: 'me', created_at: '2026-12-14T10:05:00.000Z' });
    useMessageStore.setState(state => ({
      messagesByThread: {
        ...state.messagesByThread,
        'thread-1': [...(state.messagesByThread['thread-1'] ?? []), temp],
      },
    }));

    sub.listener(signal('m1', 'UPDATE'));
    await settle();

    expect(useMessageStore.getState().messagesByThread['thread-1']?.map(m => m.id)).toEqual([
      'm1',
      'temp-1',
    ]);
  });

  it('keeps a live message that landed while a threads read was in flight', async () => {
    await joined();
    useMessageStore.setState(state => ({
      messagesByThread: { ...state.messagesByThread, 'thread-1': [message('live-1')] },
    }));
    db.messages = [message('m1', { created_at: '2026-12-14T09:00:00.000Z' })];

    await useMessageStore.getState().fetchThreads('show-1');

    expect(useMessageStore.getState().messagesByThread['thread-1']?.map(m => m.id)).toEqual([
      'm1',
      'live-1',
    ]);
  });

  it('re-hydrates the subscribed shows after a topic drops and rejoins, not on the first join', async () => {
    const sub = await joined();
    sub.onStatus?.('SUBSCRIBED');
    await settle();
    db.threadReads = 0;
    db.messages = [message('missed')];

    sub.onStatus?.('CLOSED');
    sub.onStatus?.('SUBSCRIBED');
    await settle();

    expect(useMessageStore.getState().messagesByThread['thread-1']?.map(m => m.id)).toEqual([
      'missed',
    ]);
    expect(toasts.addToast).toHaveBeenCalledTimes(1);
  });

  it('records a failed channel so the retry path runs, and a resubscribe recovers', async () => {
    const sub = await joined();

    sub.onStatus?.('CHANNEL_ERROR');
    expect(useMessageStore.getState().error).toBe('Live message updates are unavailable');

    live.subs.length = 0;
    await useMessageStore.getState().subscribe(['show-1']);
    expect(live.subs.length).toBeGreaterThan(0);
    expect(useMessageStore.getState().error).toBeNull();
  });

  it('clears its own channel error once every dropped topic has rejoined, not a read error', async () => {
    const sub = await joined();
    sub.onStatus?.('CHANNEL_ERROR');
    expect(useMessageStore.getState().error).toBe('Live message updates are unavailable');
    sub.onStatus?.('SUBSCRIBED');
    expect(useMessageStore.getState().error).toBeNull();

    useMessageStore.setState({ error: 'Failed to load message threads' });
    sub.onStatus?.('CHANNEL_ERROR');
    sub.onStatus?.('SUBSCRIBED');
    expect(useMessageStore.getState().error).toBe('Failed to load message threads');
  });

  it("waits this device's share of the spread before recovering a rejoin", async () => {
    const sub = await joined();
    sub.onStatus?.('SUBSCRIBED');
    await settle();
    db.showReads = 0;
    vi.mocked(Math.random).mockReturnValue(0.5);

    sub.onStatus?.('CLOSED');
    sub.onStatus?.('SUBSCRIBED');
    await vi.advanceTimersByTimeAsync(RECONNECT_REJOIN_JITTER_MS / 2);
    expect(db.showReads).toBe(0);
    await settle();
    expect(db.showReads).toBe(1);
  });

  it('shares one recovery pass when several topics rejoin together', async () => {
    useMessageStore.getState().setStaffShowIds(['show-1', 'show-2']);
    await joined(['show-1', 'show-2']);
    await settle();
    db.showReads = 0;

    for (const sub of live.subs) sub.onStatus?.('CLOSED');
    for (const sub of live.subs) sub.onStatus?.('SUBSCRIBED');
    await settle();

    expect(live.subs.length).toBe(3);
    expect(db.showReads).toBe(1); // one batched read for both shows
  });

  it('loads each unseen show once and reads known threads by id in one request', async () => {
    useMessageStore.getState().setStaffShowIds(['show-1', 'show-2']);
    await joined(['show-1', 'show-2']);
    await settle();
    db.showReads = 0;
    db.threadReads = 0;
    db.messages = [message('known')];
    const listener = live.subs[0]!.listener;

    listener(signal('known'));
    listener(signal('new-1', 'INSERT', { thread_id: 'thread-new-1', show_id: 'show-2' }));
    listener(signal('new-2', 'INSERT', { thread_id: 'thread-new-2', show_id: 'show-2' }));
    await settle();

    expect(db.threadReads).toBe(1);
    expect(db.showReads).toBe(1);
  });

  it('turns a failed live read into a load error so the retry path re-reads', async () => {
    const sub = await joined();
    db.failIdReads = true;

    sub.listener(signal('m1'));
    await settle();

    expect(useMessageStore.getState().error).toBe('Failed to load message threads');
  });

  it('keeps a load error when the reconnect recovery read fails', async () => {
    const sub = await joined();
    sub.onStatus?.('CHANNEL_ERROR');
    db.threads = [];
    useMessageStore.setState({ currentShowIds: ['show-1'] });
    const original = useMessageStore.getState().fetchShows;
    useMessageStore.setState({ fetchShows: vi.fn(async () => false) });

    sub.onStatus?.('SUBSCRIBED');
    await settle();

    expect(useMessageStore.getState().error).toBe('Failed to load message threads');
    useMessageStore.setState({ fetchShows: original });
  });

  it('clears a live-read load error after a full recovery, but not while a channel is down', async () => {
    const sub = await joined();
    db.failIdReads = true;
    sub.listener(signal('m1'));
    await settle();
    expect(useMessageStore.getState().error).toBe('Failed to load message threads');

    sub.onStatus?.('CLOSED');
    sub.onStatus?.('SUBSCRIBED');
    await settle();
    expect(useMessageStore.getState().error).toBeNull();
  });

  it('recovers when the first join lands after the initial read, not before', async () => {
    const sub = await joined();
    db.showReads = 0;
    sub.onStatus?.('SUBSCRIBED');
    await settle();
    expect(db.showReads).toBe(1);

    useMessageStore.getState().unsubscribe();
    live.subs.length = 0;
    db.showReads = 0;
    const loading = useMessageStore.getState().subscribe(['show-1']);
    live.subs[0]!.onStatus?.('SUBSCRIBED');
    await loading;
    await settle();
    expect(db.showReads).toBe(1);
  });

  it('still reads signalled ids directly when a recovery pass runs in the same window', async () => {
    const sub = await joined();
    await settle();
    db.messages = [message('late')];
    db.requestedIds = [];
    db.showReads = 0;

    sub.onStatus?.('CLOSED');
    sub.listener(signal('late'));
    sub.onStatus?.('SUBSCRIBED');
    await settle();

    expect(db.requestedIds).toEqual([['late']]);
    expect(db.showReads).toBe(1);
  });

  it('keeps the load error when the direct id read fails during a recovery pass', async () => {
    const sub = await joined();
    await settle();
    useMessageStore.setState({ error: 'Failed to load message threads' });
    db.failIdReads = true;

    sub.onStatus?.('CLOSED');
    sub.listener(signal('late'));
    sub.onStatus?.('SUBSCRIBED');
    await settle();

    expect(useMessageStore.getState().error).toBe('Failed to load message threads');
  });

  it('reads the message of an unseen thread by id after loading the show', async () => {
    const sub = await joined();
    await settle();
    db.threads = [thread, { ...thread, id: 'thread-new' }];
    db.messages = [message('first', { thread_id: 'thread-new' })];
    db.requestedIds = [];

    sub.listener(signal('first', 'INSERT', { thread_id: 'thread-new' }));
    await settle();

    expect(db.requestedIds).toEqual([['first']]);
    expect(useMessageStore.getState().messagesByThread['thread-new']?.map(m => m.id)).toContain(
      'first'
    );
  });

  it('does not let an older recovery clear a failure recorded while it was running', async () => {
    const sub = await joined();
    await settle();
    useMessageStore.setState({ error: 'Failed to load message threads' });
    const original = useMessageStore.getState().fetchShows;
    let release!: () => void;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    // The recovery's show read is held open, so the two flushes genuinely overlap.
    useMessageStore.setState({
      fetchShows: vi.fn(async () => {
        await held;
        return true;
      }),
    });

    sub.onStatus?.('CLOSED');
    sub.onStatus?.('SUBSCRIBED');
    await vi.advanceTimersByTimeAsync(300);
    db.failIdReads = true;
    sub.listener(signal('late'));
    await vi.advanceTimersByTimeAsync(400);
    expect(useMessageStore.getState().error).toBe('Failed to load message threads');

    release();
    await vi.advanceTimersByTimeAsync(400);

    expect(useMessageStore.getState().error).toBe('Failed to load message threads');
    useMessageStore.setState({ fetchShows: original });
  });

  it('keeps a live-read error recorded during the initial load', async () => {
    const loading = useMessageStore.getState().subscribe(['show-1']);
    // A live read that failed while the initial load was still running.
    useMessageStore.setState({ error: 'Failed to load message threads' });
    await vi.advanceTimersByTimeAsync(400);
    await loading;
    expect(useMessageStore.getState().error).toBe('Failed to load message threads');
  });

  it('ignores a status from a subscription that was replaced', async () => {
    const sub = await joined();
    useMessageStore.getState().unsubscribe();

    sub.onStatus?.('CHANNEL_ERROR');

    expect(useMessageStore.getState().error).toBeNull();
  });
});
