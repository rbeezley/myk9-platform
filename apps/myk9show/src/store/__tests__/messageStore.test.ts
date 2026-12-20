import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useMessageStore } from '../messageStore';
import { supabase } from '@/services/database/supabaseClient';

const dbState = vi.hoisted(() => ({
  threads: [] as Array<{
    id: string;
    show_id: string;
    participant_id: string;
    last_message_at: string;
    created_at: string;
  }>,
  messages: [] as Array<{
    id: string;
    show_id: string;
    thread_id: string;
    sender_id: string;
    body: string;
    group_label: string | null;
    read_at: string | null;
    created_at: string;
  }>,
  people: [] as Array<{
    auth_user_id: string;
    first_name: string;
    last_name: string;
  }>,
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: vi.fn((table: string) => {
      const filters: Record<string, unknown> = {};
      const inFilters: Record<string, unknown[]> = {};
      const query = {
        select: vi.fn(() => query),
        eq: vi.fn((column: string, value: unknown) => {
          filters[column] = value;
          return query;
        }),
        is: vi.fn(() => query),
        neq: vi.fn(() => query),
        order: vi.fn(() => query),
        range: vi.fn(() => query),
        in: vi.fn((column: string, values: unknown[]) => {
          inFilters[column] = values;
          return query;
        }),
        upsert: vi.fn(() => query),
        insert: vi.fn(() => query),
        update: vi.fn(() => query),
        single: vi.fn().mockResolvedValue({ data: null, error: null }),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        then: (
          onFulfilled: (value: { data: unknown[] | null; error: Error | null }) => unknown,
          onRejected?: (reason: unknown) => unknown
        ) => {
          const data =
            table === 'show_message_threads'
              ? dbState.threads.filter(thread =>
                  inFilters.show_id
                    ? inFilters.show_id.includes(thread.show_id)
                    : thread.show_id === filters.show_id
                )
              : table === 'show_messages'
                ? dbState.messages.filter(message => {
                    if (filters.thread_id) return message.thread_id === filters.thread_id;
                    const threadIds = inFilters.thread_id;
                    if (threadIds) return threadIds.includes(message.thread_id);
                    return true;
                  })
                : table === 'people'
                  ? dbState.people
                  : [];
          return Promise.resolve({ data, error: null }).then(onFulfilled, onRejected);
        },
      };
      return query;
    }),
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnValue({ status: 'SUBSCRIBED' }),
    })),
    rpc: vi.fn((name: string, args: { p_thread_ids: string[] }) =>
      Promise.resolve({
        data:
          name === 'get_message_sender_names' && args.p_thread_ids.length > 0
            ? dbState.people.map(p => ({
                sender_id: p.auth_user_id,
                sender_name: `${p.first_name} ${p.last_name}`.trim(),
              }))
            : [],
        error: null,
      })
    ),
    removeChannel: vi.fn(),
    functions: {
      invoke: vi.fn(),
    },
  },
}));

describe('messageStore', () => {
  beforeEach(() => {
    dbState.threads = [];
    dbState.messages = [];
    dbState.people = [];
    useMessageStore.getState().reset();
  });

  describe('initial state', () => {
    it('starts with empty threads and messages', () => {
      const state = useMessageStore.getState();
      expect(state.threads).toEqual([]);
      expect(state.messagesByThread).toEqual({});
      expect(state.unreadCount).toBe(0);
      expect(state.isLoading).toBe(false);
    });
  });

  describe('addMessage', () => {
    it('appends a message to the correct thread', () => {
      const { addMessage } = useMessageStore.getState();
      addMessage({
        id: 'msg-1',
        show_id: 'show-1',
        thread_id: 'thread-1',
        sender_id: 'user-2',
        body: 'Hello',
        group_label: null,
        read_at: null,
        created_at: new Date().toISOString(),
      });

      const state = useMessageStore.getState();
      expect(state.messagesByThread['thread-1']).toHaveLength(1);
      expect(state.messagesByThread['thread-1'][0].body).toBe('Hello');
    });

    it('does not add duplicate messages', () => {
      const { addMessage } = useMessageStore.getState();
      const msg = {
        id: 'msg-1',
        show_id: 'show-1',
        thread_id: 'thread-1',
        sender_id: 'user-2',
        body: 'Hello',
        group_label: null,
        read_at: null,
        created_at: new Date().toISOString(),
      };

      addMessage(msg);
      addMessage(msg);

      expect(useMessageStore.getState().messagesByThread['thread-1']).toHaveLength(1);
    });

    it('increments unread count for messages from others', () => {
      const { addMessage, setCurrentUserId } = useMessageStore.getState();
      setCurrentUserId('user-1');

      addMessage({
        id: 'msg-1',
        show_id: 'show-1',
        thread_id: 'thread-1',
        sender_id: 'user-2',
        body: 'Hello',
        group_label: null,
        read_at: null,
        created_at: new Date().toISOString(),
      });

      expect(useMessageStore.getState().unreadCount).toBe(1);
    });

    it('does not increment unread for own messages', () => {
      const { addMessage, setCurrentUserId } = useMessageStore.getState();
      setCurrentUserId('user-1');

      addMessage({
        id: 'msg-1',
        show_id: 'show-1',
        thread_id: 'thread-1',
        sender_id: 'user-1',
        body: 'My message',
        group_label: null,
        read_at: null,
        created_at: new Date().toISOString(),
      });

      expect(useMessageStore.getState().unreadCount).toBe(0);
    });
  });

  describe('markThreadRead', () => {
    it('sets read_at on all unread messages in thread and decrements unread count', () => {
      const { addMessage, markThreadRead, setCurrentUserId } = useMessageStore.getState();
      setCurrentUserId('user-1');

      addMessage({
        id: 'msg-1',
        show_id: 'show-1',
        thread_id: 'thread-1',
        sender_id: 'user-2',
        body: 'Hello',
        group_label: null,
        read_at: null,
        created_at: new Date().toISOString(),
      });
      addMessage({
        id: 'msg-2',
        show_id: 'show-1',
        thread_id: 'thread-1',
        sender_id: 'user-2',
        body: 'World',
        group_label: null,
        read_at: null,
        created_at: new Date().toISOString(),
      });

      expect(useMessageStore.getState().unreadCount).toBe(2);

      markThreadRead('thread-1');

      const state = useMessageStore.getState();
      expect(state.unreadCount).toBe(0);
      expect(state.messagesByThread['thread-1'].every(m => m.read_at !== null)).toBe(true);
    });
  });

  describe('fetchThreads', () => {
    it('hydrates messages so subscribed inbox unread counts are available immediately', async () => {
      const now = new Date().toISOString();
      dbState.threads = [
        {
          id: 'thread-1',
          show_id: 'show-1',
          participant_id: 'user-2',
          last_message_at: now,
          created_at: now,
        },
      ];
      dbState.messages = [
        {
          id: 'msg-1',
          show_id: 'show-1',
          thread_id: 'thread-1',
          sender_id: 'user-2',
          body: 'Please confirm your armband.',
          group_label: null,
          read_at: null,
          created_at: now,
        },
        {
          id: 'msg-2',
          show_id: 'show-1',
          thread_id: 'thread-1',
          sender_id: 'user-1',
          body: 'I will check.',
          group_label: null,
          read_at: null,
          created_at: now,
        },
      ];

      const { fetchThreads, setCurrentUserId } = useMessageStore.getState();
      setCurrentUserId('user-1');
      await fetchThreads('show-1');

      const state = useMessageStore.getState();
      expect(state.unreadCount).toBe(1);
      expect(state.threads[0].unread_count).toBe(1);
      expect(state.threads[0].last_message_preview).toBe('I will check.');
    });
  });

  describe('fetchMessages', () => {
    it('keeps messages already in the store that the read did not return', async () => {
      const now = new Date().toISOString();
      dbState.messages = [
        {
          id: 'msg-1',
          show_id: 'show-1',
          thread_id: 'thread-1',
          sender_id: 'user-2',
          body: 'Older reply',
          group_label: null,
          read_at: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ];
      useMessageStore.getState().addMessage({
        id: 'temp-1',
        show_id: 'show-1',
        thread_id: 'thread-1',
        sender_id: 'user-1',
        body: 'Sent while the read was in flight',
        group_label: null,
        read_at: null,
        created_at: now,
      });

      await useMessageStore.getState().fetchMessages('thread-1');

      const ids = useMessageStore.getState().messagesByThread['thread-1'].map(m => m.id);
      expect(ids).toEqual(['msg-1', 'temp-1']);
    });
  });

  describe('fetchMessages access revoked', () => {
    it('drops cached messages the server no longer returns but keeps pending sends', async () => {
      const now = new Date().toISOString();
      const base = {
        show_id: 'show-1',
        thread_id: 'thread-1',
        group_label: null,
        read_at: null,
        created_at: now,
      };
      useMessageStore
        .getState()
        .addMessage({ ...base, id: 'msg-old', sender_id: 'user-2', body: 'Private' });
      useMessageStore
        .getState()
        .addMessage({ ...base, id: 'temp-1', sender_id: 'user-1', body: 'Pending' });

      await useMessageStore.getState().fetchMessages('thread-1');

      const ids = useMessageStore.getState().messagesByThread['thread-1'].map(m => m.id);
      expect(ids).toEqual(['temp-1']);
    });
  });

  describe('fetchMessages sender names', () => {
    it('names the sender from the RPC for the opened thread, not from a people read', async () => {
      const row = {
        id: 'msg-1',
        show_id: 'show-1',
        thread_id: 'thread-1',
        sender_id: 'secretary-1',
        body: 'Your entry is confirmed',
        group_label: null,
        read_at: null,
        created_at: new Date().toISOString(),
      };
      dbState.messages = [row];
      dbState.people = [{ auth_user_id: 'secretary-1', first_name: 'Laura', last_name: 'Lee' }];

      await useMessageStore.getState().fetchMessages('thread-1');

      expect(supabase.rpc).toHaveBeenCalledWith('get_message_sender_names', {
        p_thread_ids: ['thread-1'],
      });
      expect(supabase.from).not.toHaveBeenCalledWith('people');
      expect(useMessageStore.getState().messagesByThread['thread-1'][0].sender_name).toBe(
        'Laura Lee'
      );
    });
  });

  describe('fetchMessages cached names', () => {
    it('keeps a cached sender name when the name lookup returns nothing', async () => {
      const now = new Date().toISOString();
      const row = {
        id: 'msg-1',
        show_id: 'show-1',
        thread_id: 'thread-1',
        sender_id: 'user-2',
        body: 'Hello',
        group_label: null,
        read_at: null,
        created_at: now,
      };
      dbState.messages = [row];
      useMessageStore.getState().addMessage({ ...row, sender_name: 'Laura Secretary' });

      await useMessageStore.getState().fetchMessages('thread-1');

      expect(useMessageStore.getState().messagesByThread['thread-1'][0].sender_name).toBe(
        'Laura Secretary'
      );
    });
  });

  describe('reset', () => {
    it('clears all state', () => {
      const { addMessage, reset } = useMessageStore.getState();
      addMessage({
        id: 'msg-1',
        show_id: 'show-1',
        thread_id: 'thread-1',
        sender_id: 'user-2',
        body: 'Hello',
        group_label: null,
        read_at: null,
        created_at: new Date().toISOString(),
      });

      reset();

      const state = useMessageStore.getState();
      expect(state.threads).toEqual([]);
      expect(state.messagesByThread).toEqual({});
      expect(state.unreadCount).toBe(0);
    });
  });
});
