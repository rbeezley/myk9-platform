import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMessageStore } from '../messageStore';
import type { DbMessage, DbThread } from '../messageStore.types';

vi.mock('@/features/show-live-sync/liveSignalChannel', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/show-live-sync/liveSignalChannel')>()),
  subscribeToLiveSignal: vi.fn(() => vi.fn()),
}));

const rows = vi.hoisted(() => ({
  threads: [] as DbThread[],
  messages: [] as DbMessage[],
  requests: [] as Array<{ table: string; column: string; count: number; from: number }>,
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        in: (column: string, values: string[]) => {
          const source = table === 'show_message_threads' ? rows.threads : rows.messages;
          const key = table === 'show_message_threads' ? 'show_id' : 'thread_id';
          const matching = (table === 'people' ? [] : source).filter(row =>
            values.includes((row as unknown as Record<string, string>)[key] ?? '')
          );
          const query = {
            order: () => query,
            range: async (from: number, to: number) => {
              rows.requests.push({ table, column, count: values.length, from });
              return { data: matching.slice(from, to + 1), error: null };
            },
            then: (done: (value: unknown) => unknown, fail?: (reason: unknown) => unknown) => {
              rows.requests.push({ table, column, count: values.length, from: 0 });
              return Promise.resolve({ data: [], error: null }).then(done, fail);
            },
          };
          return query;
        },
      }),
    }),
  },
}));
vi.mock('@/services/LoggingService', () => ({ logger: { error: vi.fn(), debug: vi.fn() } }));
vi.mock('@/store/toastStore', () => ({
  useToastStore: { getState: () => ({ addToast: vi.fn() }) },
}));

const stamp = '2026-12-18T10:00:00.000Z';
const showIds = Array.from({ length: 19 }, (_, i) => `show-${String(i).padStart(2, '0')}`);
const reads = (table: string) => rows.requests.filter(r => r.table === table).length;

describe('message startup requests (MYK9-3221)', () => {
  beforeEach(() => {
    useMessageStore.getState().reset();
    useMessageStore.getState().setCurrentUserId('me');
    rows.requests.length = 0;
    rows.threads = showIds.map((show_id, i) => ({
      id: `thread-${i}`,
      show_id,
      participant_id: `person-${i}`,
      last_message_at: stamp,
      created_at: stamp,
    }));
    rows.messages = rows.threads.map((t, i) => ({
      id: `message-${i}`,
      show_id: t.show_id,
      thread_id: t.id,
      sender_id: t.participant_id,
      body: 'hi',
      group_label: null,
      read_at: null,
      created_at: stamp,
    }));
  });

  it('reads 19 shows with one batched request per step, not one per show', async () => {
    await useMessageStore.getState().subscribe(showIds);

    expect(reads('show_message_threads')).toBe(1);
    expect(reads('show_messages')).toBe(1);
    expect(useMessageStore.getState().threads).toHaveLength(19);
    expect(useMessageStore.getState().unreadCount).toBe(19);
  });

  it('reads only the new shows as membership grows, and not again for an unchanged set', async () => {
    const { subscribe } = useMessageStore.getState();
    for (const n of [1, 5, 12, 19, 19]) await subscribe(showIds.slice(0, n));

    // 1 + 4 + 7 + 7 new shows, one thread read each time; the repeat reads nothing.
    expect(reads('show_message_threads')).toBe(4);
    const threadRead = rows.requests.filter(r => r.table === 'show_message_threads');
    expect(threadRead.map(r => r.count)).toEqual([1, 4, 7, 7]);
    expect(useMessageStore.getState().threads).toHaveLength(19);
  });

  it('drops a show that left the membership and keeps the rest', async () => {
    const { subscribe } = useMessageStore.getState();
    await subscribe(showIds.slice(0, 3));
    await subscribe(showIds.slice(1, 3));

    expect(useMessageStore.getState().threads.map(t => t.show_id)).toEqual(['show-01', 'show-02']);
    expect(useMessageStore.getState().unreadCount).toBe(2);
  });

  it('re-reads everything for a different signed-in account', async () => {
    await useMessageStore.getState().subscribe(showIds.slice(0, 3));
    useMessageStore.getState().unsubscribe();
    rows.requests.length = 0;
    useMessageStore.getState().setCurrentUserId('someone-else');
    await useMessageStore.getState().subscribe(showIds.slice(0, 3));

    expect(rows.requests.filter(r => r.table === 'show_message_threads')[0]?.count).toBe(3);
  });

  it('pages a thread read past the API row limit', async () => {
    rows.threads = Array.from({ length: 1500 }, (_, i) => ({
      id: `t-${i}`,
      show_id: 'show-00',
      participant_id: 'person-0',
      last_message_at: stamp,
      created_at: stamp,
    }));
    rows.messages = [];
    await useMessageStore.getState().subscribe(['show-00']);

    expect(useMessageStore.getState().threads).toHaveLength(1500);
    expect(rows.requests.filter(r => r.table === 'show_message_threads').map(r => r.from)).toEqual([
      0, 1000,
    ]);
  });

  it('does not add back a show that left the membership while its read was in flight', async () => {
    const { subscribe } = useMessageStore.getState();
    const first = subscribe(['show-00', 'show-01']);
    await subscribe(['show-00']);
    await first;

    expect(useMessageStore.getState().threads.map(t => t.show_id)).toEqual(['show-00']);
  });
});
