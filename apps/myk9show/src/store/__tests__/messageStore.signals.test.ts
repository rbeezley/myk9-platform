import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMessageStore } from '../messageStore';
import type { DbMessage, DbThread } from '../messageStore.types';
import type { LiveSignalStatus } from '@/features/show-live-sync/liveSignalChannel';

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

const db = vi.hoisted(() => ({
  threads: [] as DbThread[],
  messages: [] as DbMessage[],
  single: vi.fn(),
  newer: vi.fn(),
  threadReads: 0,
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: (column: string) => {
          if (table === 'show_messages' && column === 'id') return { maybeSingle: db.single };
          if (table === 'show_messages' && column === 'thread_id') {
            db.threadReads += 1;
            return { order: async () => ({ data: db.messages, error: null }) };
          }
          return { order: async () => ({ data: db.threads, error: null }) };
        },
        in: (column: string) => {
          if (table === 'people') return Promise.resolve({ data: [], error: null });
          if (column === 'show_id') return { gte: () => ({ order: db.newer }) };
          return { order: async () => ({ data: db.messages, error: null }) };
        },
      }),
    }),
  },
}));
vi.mock('@/services/LoggingService', () => ({ logger: { error: vi.fn(), debug: vi.fn() } }));
vi.mock('@/store/toastStore', () => ({
  useToastStore: { getState: () => ({ addToast: vi.fn() }) },
}));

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
    useMessageStore.getState().reset();
    useMessageStore.getState().setCurrentUserId('me');
    live.subs.length = 0;
    db.threads = [thread];
    db.messages = [];
    db.single.mockReset();
    db.threadReads = 0;
    db.newer.mockReset().mockResolvedValue({ data: [], error: null });
  });

  it('listens on the own topic and one staff topic per staff show, following the set', async () => {
    useMessageStore.getState().setStaffShowIds(['show-1', 'show-2']);
    await useMessageStore.getState().subscribe(['show-1']);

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

  it('adds a live insert from one single-row read', async () => {
    await useMessageStore.getState().subscribe(['show-1']);
    db.single.mockResolvedValue({ data: message('m1'), error: null });

    live.subs[0]!.listener(signal('m1'));
    await vi.waitFor(() =>
      expect(useMessageStore.getState().messagesByThread['thread-1']).toHaveLength(1)
    );
    expect(db.single).toHaveBeenCalledTimes(1);
  });

  it('loads the show threads for a message in a thread it has not seen', async () => {
    db.threads = [];
    await useMessageStore.getState().subscribe(['show-1']);
    db.threads = [thread];
    db.messages = [message('m1')];

    live.subs[0]!.listener(signal('m1'));
    await vi.waitFor(() => expect(useMessageStore.getState().threads).toHaveLength(1));
    expect(db.single).not.toHaveBeenCalled();
  });

  it('ignores signals for shows it is not subscribed to and malformed ones', async () => {
    await useMessageStore.getState().subscribe(['show-1']);

    live.subs[0]!.listener(signal('m1', 'INSERT', { show_id: 'other-show' }));
    live.subs[0]!.listener({ id: 'm1' });
    await Promise.resolve();

    expect(db.single).not.toHaveBeenCalled();
  });

  it('re-reads a thread once for a burst of read receipts', async () => {
    vi.useFakeTimers();
    try {
      await useMessageStore.getState().subscribe(['show-1']);
      for (let i = 0; i < 5; i += 1) live.subs[0]!.listener(signal(`m${i}`, 'UPDATE'));
      await vi.advanceTimersByTimeAsync(400);

      expect(db.threadReads).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps an in-flight optimistic send when a read-receipt re-read lands', async () => {
    vi.useFakeTimers();
    try {
      db.messages = [message('m1')];
      await useMessageStore.getState().subscribe(['show-1']);
      const temp = message('temp-1', { sender_id: 'me', created_at: '2026-12-14T10:05:00.000Z' });
      useMessageStore.setState(state => ({
        messagesByThread: {
          ...state.messagesByThread,
          'thread-1': [...(state.messagesByThread['thread-1'] ?? []), temp],
        },
      }));

      live.subs[0]!.listener(signal('m1', 'UPDATE'));
      await vi.advanceTimersByTimeAsync(400);

      const ids = useMessageStore.getState().messagesByThread['thread-1']?.map(m => m.id);
      expect(ids).toEqual(['m1', 'temp-1']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads its own message from another device but not while sending here', async () => {
    await useMessageStore.getState().subscribe(['show-1']);
    db.single.mockResolvedValue({ data: message('own-1', { sender_id: 'me' }), error: null });

    live.subs[0]!.listener(signal('own-1', 'INSERT', { sender_id: 'me' }));
    await vi.waitFor(() => expect(db.single).toHaveBeenCalledTimes(1));

    useMessageStore.setState(state => ({
      messagesByThread: {
        ...state.messagesByThread,
        'thread-1': [message('temp-2', { sender_id: 'me' })],
      },
    }));
    live.subs[0]!.listener(signal('own-2', 'INSERT', { sender_id: 'me' }));
    await Promise.resolve();
    expect(db.single).toHaveBeenCalledTimes(1);
  });

  it('keeps a live message that landed while a threads read was in flight', async () => {
    await useMessageStore.getState().subscribe(['show-1']);
    useMessageStore.setState(state => ({
      messagesByThread: { ...state.messagesByThread, 'thread-1': [message('live-1')] },
    }));
    db.messages = [message('m1', { created_at: '2026-12-14T09:00:00.000Z' })];

    await useMessageStore.getState().fetchThreads('show-1');

    const ids = useMessageStore.getState().messagesByThread['thread-1']?.map(m => m.id);
    expect(ids).toEqual(['m1', 'live-1']);
  });

  it('catches up on rows newer than it holds after a join', async () => {
    db.messages = [message('m1')];
    await useMessageStore.getState().subscribe(['show-1']);
    db.newer.mockResolvedValue({
      data: [message('m2', { created_at: '2026-12-14T11:00:00.000Z' })],
      error: null,
    });

    live.subs[0]!.onStatus?.('SUBSCRIBED');
    await vi.waitFor(() =>
      expect(useMessageStore.getState().messagesByThread['thread-1']).toHaveLength(2)
    );
  });
});
