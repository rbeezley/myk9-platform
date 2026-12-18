import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useMessageSubscription } from '../useMessageSubscription';
import { useMessageStore } from '@/store/messageStore';
import { supabase } from '@/services/database/supabaseClient';
import type { LiveSignalStatus } from '@/features/show-live-sync/liveSignalChannel';
import type { DbMessage, DbPerson, DbThread } from '@/store/messageStore.types';

const USER_TOPIC = 'user:auth-user-1:messages';

// The live-signal channel is mocked: each join is a recorded subscription whose stop is counted.
const live = vi.hoisted(() => ({
  subs: [] as Array<{
    topic: string;
    listener: (payload: unknown) => void;
    onStatus?: ((status: LiveSignalStatus) => void) | undefined;
  }>,
  stop: vi.fn(),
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
      const entry = { topic, listener, onStatus };
      live.subs.push(entry);
      return () => {
        live.stop();
        const index = live.subs.indexOf(entry);
        if (index >= 0) live.subs.splice(index, 1);
      };
    }
  ),
}));

const { readThreads, readPeople, readMessages } = vi.hoisted(() => ({
  readThreads: vi.fn(async (): Promise<{ data: DbThread[]; error: null }> => ({
    data: [],
    error: null,
  })),
  readPeople: vi.fn(async (): Promise<{ data: DbPerson[]; error: null }> => ({
    data: [],
    error: null,
  })),
  readMessages: vi.fn(async (): Promise<{ data: DbMessage[]; error: null }> => ({
    data: [],
    error: null,
  })),
}));

// A paged read: `.order().order().range()` resolves through the table's recorded read.
const paged = (read: () => unknown) => {
  const query = { order: () => query, range: () => read() };
  return query;
};

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: vi.fn((table: string) => ({
      select: () => ({
        in: (column: string, values: string[]) => {
          if (table === 'people') return readPeople();
          if (table === 'show_message_threads') return paged(readThreads);
          if (column === 'thread_id') return paged(readMessages);
          // The live refresh awaits the by-id read directly.
          return {
            then: (done: (value: unknown) => unknown, fail: (reason: unknown) => unknown) =>
              readMessages()
                .then(result => ({
                  ...result,
                  data: result.data.filter(row => values.includes(row.id)),
                }))
                .then(done, fail),
          };
        },
      }),
    })),
  },
}));

const auth = {
  user: { id: 'auth-user-1' },
  userWithRoles: { id: 'auth-user-1', roles: ['exhibitor'], scopes: [] },
  isSecretary: false,
  isAdmin: false,
  hasRole: () => false,
};
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => auth }));

let activeShows = [{ showId: 'show-1' }];
vi.mock('@/hooks/queries/useShowDayData', () => ({
  useShowDayData: () => ({ activeShows }),
}));

const showState = { selectedShowId: null, shows: [] };
vi.mock('@/store/showStore', () => ({
  useShowStore: (selector: (state: typeof showState) => unknown) => selector(showState),
}));
const entryState = { entries: [] };
vi.mock('@/store/entryStore', () => ({
  useEntryStore: (selector: (state: typeof entryState) => unknown) => selector(entryState),
}));
const ownedDogs: never[] = [];
vi.mock('@/hooks/useOwnedDogs', () => ({ useOwnedDogs: () => ownedDogs }));

async function waitForSubscription() {
  await waitFor(() => expect(useMessageStore.getState()._subscribing).toBe(false));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(fulfill => {
    resolve = fulfill;
  });
  return { promise, resolve };
}

const timestamp = '2026-08-26T00:00:00.000Z';
const thread: DbThread = {
  id: 'thread-1',
  show_id: 'show-1',
  participant_id: 'participant-1',
  last_message_at: timestamp,
  created_at: timestamp,
};
const message: DbMessage = {
  id: 'message-1',
  show_id: 'show-1',
  thread_id: 'thread-1',
  sender_id: 'participant-1',
  body: 'Original message',
  group_label: null,
  read_at: null,
  created_at: timestamp,
};

describe('message subscription request ownership', () => {
  beforeEach(() => {
    useMessageStore.getState().reset();
    useMessageStore.getState().setCurrentUserId('auth-user-1');
    vi.clearAllMocks();
    live.subs.length = 0;
    readThreads.mockReset().mockResolvedValue({ data: [], error: null });
    readPeople.mockReset().mockResolvedValue({ data: [], error: null });
    readMessages.mockReset().mockResolvedValue({ data: [], error: null });
    activeShows = [{ showId: 'show-1' }];
  });

  it('keeps one thread query and live channel across five same-show replica updates', async () => {
    const { rerender, unmount } = renderHook(() => useMessageSubscription());
    await waitForSubscription();
    act(() => window.dispatchEvent(new Event('online')));
    for (let update = 0; update < 5; update += 1) {
      activeShows = [{ showId: 'show-1' }];
      rerender();
      await waitForSubscription();
    }

    expect(supabase.from).toHaveBeenCalledExactlyOnceWith('show_message_threads');
    expect(live.subs.map(sub => sub.topic)).toEqual([USER_TOPIC]);
    expect(live.stop).not.toHaveBeenCalled();
    expect(useMessageStore.getState().channels).toHaveLength(1);
    unmount();
    expect(live.stop).toHaveBeenCalledTimes(1);
    expect(useMessageStore.getState().channels).toEqual([]);
  });

  it.each(['online', 'replica'] as const)(
    'recovers failed initial hydration on %s without restarting a healthy subscription',
    async trigger => {
      readThreads.mockRejectedValueOnce(new Error('Temporary transport failure'));
      const { rerender, unmount } = renderHook(() => useMessageSubscription());
      await waitForSubscription();
      expect(useMessageStore.getState().error).toBe('Failed to load message threads');
      expect(readThreads).toHaveBeenCalledTimes(1);
      readThreads.mockResolvedValueOnce({ data: [thread], error: null });
      readMessages.mockResolvedValueOnce({ data: [message], error: null });

      const retry = () => {
        if (trigger === 'online') act(() => window.dispatchEvent(new Event('online')));
        else {
          activeShows = [{ showId: 'show-1' }];
          rerender();
        }
      };
      retry();
      await waitForSubscription();
      expect(useMessageStore.getState().threads[0]?.id).toBe('thread-1');
      expect(useMessageStore.getState().messagesByThread['thread-1']).toEqual([message]);
      expect(useMessageStore.getState().error).toBeNull();
      retry();
      expect(readThreads).toHaveBeenCalledTimes(2);
      unmount();
      act(() => window.dispatchEvent(new Event('online')));
      expect(readThreads).toHaveBeenCalledTimes(2);
    }
  );

  it('keeps the channel and reads only the new show when membership changes', async () => {
    const { rerender } = renderHook(() => useMessageSubscription());
    await waitForSubscription();
    activeShows = [{ showId: 'show-2' }];
    rerender();
    await waitForSubscription();

    // One batched thread read per new show, and the live channel is never rebuilt.
    expect(supabase.from).toHaveBeenCalledTimes(2);
    expect(readThreads).toHaveBeenCalledTimes(2);
    expect(live.subs.map(sub => sub.topic)).toEqual([USER_TOPIC]);
    expect(live.stop).not.toHaveBeenCalled();
    expect(useMessageStore.getState().currentShowIds).toEqual(['show-2']);
    expect(useMessageStore.getState().channels).toHaveLength(1);
  });

  it('deduplicates recovery events while a retry is pending', async () => {
    readThreads.mockRejectedValueOnce(new Error('Temporary transport failure'));
    const { rerender } = renderHook(() => useMessageSubscription());
    await waitForSubscription();
    const retry = deferred<{ data: DbThread[]; error: null }>();
    readThreads.mockImplementationOnce(() => retry.promise);
    act(() => window.dispatchEvent(new Event('online')));
    const recovery = useMessageStore.getState().subscribe(['show-1']);
    for (let update = 0; update < 5; update += 1) {
      act(() => window.dispatchEvent(new Event('online')));
      activeShows = [{ showId: 'show-1' }];
      rerender();
    }
    expect(readThreads).toHaveBeenCalledTimes(2);
    await act(async () => {
      retry.resolve({ data: [], error: null });
      await recovery;
    });
    expect(useMessageStore.getState().error).toBeNull();
    expect(useMessageStore.getState().channels).toHaveLength(1);
  });

  it('retries the current store scope instead of narrowing a page-owned subscription', async () => {
    renderHook(() => useMessageSubscription());
    await waitForSubscription();
    readThreads.mockRejectedValueOnce(new Error('Temporary transport failure'));
    await act(async () => {
      await useMessageStore.getState().subscribe(['page-show']);
    });
    expect(useMessageStore.getState().error).toBe('Failed to load message threads');
    act(() => window.dispatchEvent(new Event('online')));
    await waitForSubscription();
    expect(useMessageStore.getState().currentShowIds).toEqual(['page-show']);
    expect(live.subs.at(-1)?.topic).toBe(USER_TOPIC);
    expect(useMessageStore.getState().error).toBeNull();
  });

  it('applies the latest show membership without waiting for an older fetch', async () => {
    const older = deferred<{ data: DbThread[]; error: null }>();
    readThreads.mockImplementationOnce(() => older.promise);
    const { rerender } = renderHook(() => useMessageSubscription());
    const oldSubscription = useMessageStore.getState().subscribe(['show-1']);
    activeShows = [{ showId: 'show-2' }];
    rerender();
    await waitForSubscription();
    expect(useMessageStore.getState().currentShowIds).toEqual(['show-2']);
    await act(async () => {
      older.resolve({ data: [], error: null });
      await oldSubscription;
    });
    expect(useMessageStore.getState().currentShowIds).toEqual(['show-2']);
    expect(live.subs.map(sub => sub.topic)).toEqual([USER_TOPIC]);
  });

  it('does not install a stale channel after unmount during the initial fetch', async () => {
    const older = deferred<{ data: DbThread[]; error: null }>();
    readThreads.mockImplementationOnce(() => older.promise);
    const { unmount } = renderHook(() => useMessageSubscription());
    const oldSubscription = useMessageStore.getState().subscribe(['show-1']);
    unmount();
    older.resolve({ data: [], error: null });
    await oldSubscription;

    expect(live.subs).toEqual([]);
    expect(useMessageStore.getState().channels).toEqual([]);
  });

  it('shares identical pending requests and does not let old completion clear newer busy state', async () => {
    const older = deferred<{ data: DbThread[]; error: null }>();
    const newer = deferred<{ data: DbThread[]; error: null }>();
    readThreads
      .mockImplementationOnce(() => older.promise)
      .mockImplementationOnce(() => newer.promise);
    const subscribe = useMessageStore.getState().subscribe;
    const first = subscribe(['show-1']);
    expect(subscribe(['show-1', 'show-1'])).toBe(first);
    const second = subscribe(['show-2']);
    older.resolve({ data: [], error: null });
    await first;

    expect(useMessageStore.getState()._subscribing).toBe(true);
    expect(useMessageStore.getState().currentShowIds).toEqual(['show-2']);
    expect(live.subs.map(sub => sub.topic)).toEqual([USER_TOPIC]);
    newer.resolve({ data: [], error: null });
    await second;
    expect(readThreads).toHaveBeenCalledTimes(2);
    expect(live.subs.map(sub => sub.topic)).toEqual([USER_TOPIC]);
    expect(useMessageStore.getState()._subscribing).toBe(false);
  });

  it.each(['threads', 'people', 'messages'] as const)(
    'ignores an obsolete %s response and preserves the new subscription',
    async stage => {
      const response = deferred<void>();
      readThreads.mockResolvedValueOnce({ data: [thread], error: null });
      readPeople.mockResolvedValueOnce({
        data: [{ auth_user_id: 'participant-1', first_name: 'Test', last_name: 'Person' }],
        error: null,
      });
      readMessages.mockResolvedValueOnce({ data: [message], error: null });
      const reader = { threads: readThreads, people: readPeople, messages: readMessages }[stage];
      // Hold exactly the requested transport stage, while keeping all query paths functional.
      if (stage === 'threads') {
        readThreads
          .mockReset()
          .mockImplementationOnce(async () => {
            await response.promise;
            return { data: [thread], error: null };
          })
          .mockResolvedValue({ data: [], error: null });
      } else if (stage === 'people') {
        readPeople.mockReset().mockImplementationOnce(async () => {
          await response.promise;
          return { data: [], error: null };
        });
      } else {
        readMessages.mockReset().mockImplementationOnce(async () => {
          await response.promise;
          return { data: [message], error: null };
        });
      }
      const oldSubscription = useMessageStore.getState().subscribe(['show-1']);
      await waitFor(() => expect(reader).toHaveBeenCalledTimes(1));
      await useMessageStore.getState().subscribe(['show-2']);
      response.resolve();
      await oldSubscription;

      expect(useMessageStore.getState().threads).toEqual([]);
      expect(useMessageStore.getState().messagesByThread).toEqual({});
      expect(useMessageStore.getState().unreadCount).toBe(0);
      expect(useMessageStore.getState().currentShowIds).toEqual(['show-2']);
      expect(live.subs.map(sub => sub.topic)).toEqual([USER_TOPIC]);
    }
  );

  it('applies a live insert and a live edit from thread re-reads, and ignores a removed subscription', async () => {
    readThreads.mockResolvedValue({ data: [thread], error: null });
    readMessages.mockResolvedValue({ data: [], error: null });
    await useMessageStore.getState().subscribe(['show-1']);
    const signal = (op: 'INSERT' | 'UPDATE') => ({
      id: 'message-1',
      thread_id: 'thread-1',
      show_id: 'show-1',
      sender_id: 'participant-1',
      op,
    });
    const body = () => useMessageStore.getState().messagesByThread['thread-1']?.[0]?.body;
    const listener = live.subs[0]!.listener;
    const messages = () => useMessageStore.getState().messagesByThread['thread-1'];

    readMessages.mockResolvedValue({ data: [message], error: null });
    listener(signal('INSERT'));
    await waitFor(() => expect(body()).toBe('Original message'));

    readMessages.mockResolvedValue({ data: [{ ...message, body: 'Live update' }], error: null });
    listener(signal('UPDATE'));
    await waitFor(() => expect(body()).toBe('Live update'));

    useMessageStore.getState().unsubscribe();
    const readsBefore = readMessages.mock.calls.length;
    readMessages.mockResolvedValue({
      data: [{ ...message, body: 'Obsolete update' }],
      error: null,
    });
    listener(signal('UPDATE'));
    listener({ ...signal('INSERT'), id: 'message-2' });
    await new Promise(resolve => setTimeout(resolve, 450));

    expect(readMessages.mock.calls.length).toBe(readsBefore);
    expect(messages()).toEqual([{ ...message, body: 'Live update' }]);
  });
});
