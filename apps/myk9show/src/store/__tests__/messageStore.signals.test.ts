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
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: (column: string) => {
          if (table === 'show_messages' && column === 'id') return { maybeSingle: db.single };
          if (table === 'show_messages' && column === 'thread_id') {
            return { order: async () => ({ data: db.messages, error: null }) };
          }
          return { order: async () => ({ data: db.threads, error: null }) };
        },
        in: (column: string) => {
          if (table === 'people') return Promise.resolve({ data: [], error: null });
          if (column === 'show_id') return { gt: () => ({ order: db.newer }) };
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
      const fetchMessages = vi.spyOn(useMessageStore.getState(), 'fetchMessages');
      fetchMessages.mockResolvedValue(undefined);
      useMessageStore.setState({ fetchMessages });

      for (let i = 0; i < 5; i += 1) live.subs[0]!.listener(signal(`m${i}`, 'UPDATE'));
      await vi.advanceTimersByTimeAsync(400);

      expect(fetchMessages).toHaveBeenCalledExactlyOnceWith('thread-1');
    } finally {
      vi.useRealTimers();
    }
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
