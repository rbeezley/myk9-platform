import { create } from 'zustand';
import { supabase } from '@/services/database/supabaseClient';
import type { Message, MessageThread } from '@/features/messages/types';
import { useToastStore } from '@/store/toastStore';
import { logger } from '@/services/LoggingService';
import {
  type DbMessage,
  type DbThread,
  type DbPerson,
  type MessageState,
  initialState,
} from './messageStore.types';
import { createMessageSubscriptions } from './messageStore.subscription';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase.from.bind(supabase) as (table: string) => any;

export const useMessageStore = create<MessageState>()((set, get) => ({
  ...initialState,
  ...createMessageSubscriptions(set, get),

  setCurrentUserId: (userId: string) => {
    set({ currentUserId: userId });
  },

  fetchThreads: async (showId: string, isCurrent = () => true) => {
    try {
      // Fetch threads (no join — participant_id FK points to auth.users, not people)
      const { data: threadData, error } = (await db('show_message_threads')
        .select('id, show_id, participant_id, last_message_at, created_at')
        .eq('show_id', showId)
        .order('last_message_at', { ascending: false })) as {
        data: DbThread[] | null;
        error: Error | null;
      };

      if (error) throw error;
      if (!isCurrent()) return false;

      const rows = threadData ?? [];

      // Batch-fetch people by auth_user_id (the FK used by participant_id)
      const participantIds = [...new Set(rows.map(r => r.participant_id))];
      const peopleMap = new Map<string, string>();
      if (participantIds.length > 0) {
        const { data: peopleData } = (await db('people')
          .select('auth_user_id, first_name, last_name')
          .in('auth_user_id', participantIds)) as {
          data: DbPerson[] | null;
          error: Error | null;
        };
        if (!isCurrent()) return false;
        for (const p of peopleData ?? []) {
          peopleMap.set(p.auth_user_id, `${p.first_name} ${p.last_name}`.trim());
        }
      }

      const threadIds = rows.map(row => row.id);
      let messagesByThread = new Map<string, Message[]>();
      if (threadIds.length > 0) {
        const { data: messageData, error: messageError } = (await db('show_messages')
          .select('id, show_id, thread_id, sender_id, body, group_label, read_at, created_at')
          .in('thread_id', threadIds)
          .order('created_at', { ascending: true })) as {
          data: DbMessage[] | null;
          error: Error | null;
        };

        if (messageError) throw messageError;
        if (!isCurrent()) return false;

        messagesByThread = (messageData ?? []).reduce((map, row) => {
          const existing = map.get(row.thread_id) ?? [];
          existing.push(row as Message);
          map.set(row.thread_id, existing);
          return map;
        }, new Map<string, Message[]>());
      }

      const currentUserId = get().currentUserId;
      let unreadCount = 0;
      const threads: MessageThread[] = rows.map(row => {
        const name = peopleMap.get(row.participant_id);
        const messages = messagesByThread.get(row.id) ?? [];
        const threadUnread = messages.filter(
          message => message.read_at === null && message.sender_id !== currentUserId
        ).length;
        unreadCount += threadUnread;
        const lastMessage = messages[messages.length - 1];
        const thread: MessageThread = {
          id: row.id,
          show_id: row.show_id,
          participant_id: row.participant_id,
          last_message_at: row.last_message_at,
          created_at: row.created_at,
          unread_count: threadUnread,
        };
        if (name !== undefined) thread.participant_name = name;
        if (lastMessage?.body) thread.last_message_preview = lastMessage.body.substring(0, 100);
        return thread;
      });

      set(state => {
        const others = state.threads.filter(t => t.show_id !== showId);
        const nextMessagesByThread = { ...state.messagesByThread };
        for (const [threadId, messages] of messagesByThread) {
          // Union by id: a live message that landed while this read was in flight is kept.
          const merged = new Map(messages.map(m => [m.id, m]));
          for (const live of state.messagesByThread[threadId] ?? []) {
            if (!merged.has(live.id)) merged.set(live.id, live);
          }
          nextMessagesByThread[threadId] = [...merged.values()].sort((a, b) =>
            a.created_at.localeCompare(b.created_at)
          );
        }
        const otherUnread = others.reduce((count, thread) => count + (thread.unread_count ?? 0), 0);
        return {
          threads: [...others, ...threads],
          messagesByThread: nextMessagesByThread,
          unreadCount: otherUnread + unreadCount,
        };
      });
      get().recalculateUnread();
      return true;
    } catch (err) {
      logger.error('Failed to fetch threads:', 'messages', { data: err });
      return false;
    }
  },

  fetchMessages: async (threadId: string) => {
    try {
      // Step 1: Fetch raw messages
      const { data: rawMessages, error } = (await db('show_messages')
        .select('id, show_id, thread_id, sender_id, body, group_label, read_at, created_at')
        .eq('thread_id', threadId)
        .order('created_at', { ascending: true })) as {
        data: DbMessage[] | null;
        error: Error | null;
      };

      if (error) throw error;

      const rows = rawMessages ?? [];

      // Step 2: Batch-fetch sender names from people table using auth_user_id
      const uniqueSenderIds = [...new Set(rows.map(r => r.sender_id))];
      const { data: peopleData } = (await db('people')
        .select('auth_user_id, first_name, last_name')
        .in('auth_user_id', uniqueSenderIds)) as {
        data: DbPerson[] | null;
        error: Error | null;
      };

      const peopleMap = new Map<string, string>();
      for (const p of peopleData ?? []) {
        peopleMap.set(p.auth_user_id, `${p.first_name} ${p.last_name}`.trim());
      }

      // Step 3: Map enriched messages into state
      const enriched: Message[] = rows.map(row => {
        const msg: Message = { ...row };
        const name = peopleMap.get(row.sender_id);
        if (name !== undefined) msg.sender_name = name;
        return msg;
      });

      set(state => ({
        messagesByThread: {
          ...state.messagesByThread,
          [threadId]: enriched,
        },
      }));

      // Step 4: Recalculate unread and enrich thread metadata
      get().recalculateUnread();
    } catch (err) {
      logger.error('Failed to fetch messages:', 'messages', { data: err });
    }
  },

  addMessage: (message: Message) => {
    const { currentUserId } = get();

    // Skip unread tracking and toasts if user identity not yet established
    const userKnown = currentUserId !== null;

    set(state => {
      const existing = state.messagesByThread[message.thread_id] ?? [];

      // Dedup: skip if already present
      if (existing.some(m => m.id === message.id)) return state;

      const updated = [...existing, message];
      const isUnread = userKnown && message.read_at === null && message.sender_id !== currentUserId;

      // Update thread metadata inline
      const updatedThreads = state.threads.map(t => {
        if (t.id !== message.thread_id) return t;
        const threadUnread = updated.filter(
          m => m.read_at === null && m.sender_id !== currentUserId
        ).length;
        return {
          ...t,
          last_message_at: message.created_at,
          last_message_preview: message.body.substring(0, 100),
          unread_count: threadUnread,
        };
      });

      return {
        messagesByThread: {
          ...state.messagesByThread,
          [message.thread_id]: updated,
        },
        unreadCount: isUnread ? state.unreadCount + 1 : state.unreadCount,
        threads: updatedThreads,
      };
    });

    // Trigger toast for messages from others (only when user identity is known)
    if (userKnown && message.sender_id !== currentUserId) {
      useToastStore.getState().addToast({
        id: `msg-${message.id}`,
        type: 'announcement',
        title: message.sender_name ?? 'New message',
        body: message.body,
        priority: 'normal',
        timestamp: Date.now(),
      });
    }
  },

  markThreadRead: (threadId: string) => {
    const { currentUserId } = get();
    const now = new Date().toISOString();

    set(state => {
      const messages = state.messagesByThread[threadId] ?? [];
      // Only mark messages from others as read (not own messages)
      const updated = messages.map(m =>
        m.read_at === null && m.sender_id !== currentUserId ? { ...m, read_at: now } : m
      );

      return {
        messagesByThread: {
          ...state.messagesByThread,
          [threadId]: updated,
        },
      };
    });

    // Recalculate after optimistic update
    get().recalculateUnread();

    // Persist to DB (fire-and-forget) — only mark messages sent by others
    if (currentUserId) {
      void db('show_messages')
        .update({ read_at: now })
        .eq('thread_id', threadId)
        .is('read_at', null)
        .neq('sender_id', currentUserId)
        .then(({ error }: { error: Error | null }) => {
          if (error) {
            logger.error('Failed to persist markThreadRead:', 'messages', { data: error });
          }
        });
    }
  },

  sendMessage: async (threadId: string, showId: string, body: string) => {
    const { currentUserId } = get();
    const tempId = `temp-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    const optimistic: Message = {
      id: tempId,
      show_id: showId,
      thread_id: threadId,
      sender_id: currentUserId ?? '',
      body,
      group_label: null,
      read_at: now, // Own message: mark as read
      created_at: now,
    };

    // Optimistic add
    set(state => {
      const existing = state.messagesByThread[threadId] ?? [];
      return {
        messagesByThread: {
          ...state.messagesByThread,
          [threadId]: [...existing, optimistic],
        },
      };
    });

    try {
      const { data, error } = (await db('show_messages')
        .insert({
          show_id: showId,
          thread_id: threadId,
          sender_id: currentUserId,
          body,
          group_label: null,
          read_at: null,
        })
        .select('id, show_id, thread_id, sender_id, body, group_label, read_at, created_at')
        .single()) as { data: DbMessage | null; error: Error | null };

      if (error) throw error;
      if (!data) throw new Error('No data returned from insert');

      // Replace optimistic with real message
      set(state => {
        const existing = state.messagesByThread[threadId] ?? [];
        // A live signal may have added the real row first: then just drop the temp one.
        const replaced = existing.some(m => m.id === data.id)
          ? existing.filter(m => m.id !== tempId)
          : existing.map(m => (m.id === tempId ? { ...optimistic, ...data } : m));
        return {
          messagesByThread: {
            ...state.messagesByThread,
            [threadId]: replaced,
          },
        };
      });
    } catch (err) {
      // Rollback on error
      logger.error('Failed to send message:', 'messages', { data: err });
      set(state => {
        const existing = state.messagesByThread[threadId] ?? [];
        return {
          messagesByThread: {
            ...state.messagesByThread,
            [threadId]: existing.filter(m => m.id !== tempId),
          },
        };
      });
      throw err;
    }
  },

  getOrCreateThread: async (showId: string, participantId: string) => {
    try {
      // Try to find existing thread first to avoid resetting last_message_at
      const { data: existing } = (await db('show_message_threads')
        .select('id, show_id, participant_id, last_message_at, created_at')
        .eq('show_id', showId)
        .eq('participant_id', participantId)
        .single()) as { data: DbThread | null; error: Error | null };

      if (existing) {
        const thread: MessageThread = {
          id: existing.id,
          show_id: existing.show_id,
          participant_id: existing.participant_id,
          last_message_at: existing.last_message_at,
          created_at: existing.created_at,
        };
        set(state => {
          if (state.threads.some(t => t.id === thread.id)) return state;
          return { threads: [thread, ...state.threads] };
        });
        return thread;
      }

      // Create new thread
      const { data: created, error } = (await db('show_message_threads')
        .insert({ show_id: showId, participant_id: participantId })
        .select('id, show_id, participant_id, last_message_at, created_at')
        .single()) as { data: DbThread | null; error: Error | null };

      if (error) throw error;
      if (!created) return null;

      const thread: MessageThread = {
        id: created.id,
        show_id: created.show_id,
        participant_id: created.participant_id,
        last_message_at: created.last_message_at,
        created_at: created.created_at,
      };

      // Add to local state if not already present
      set(state => {
        if (state.threads.some(t => t.id === thread.id)) return state;
        return { threads: [thread, ...state.threads] };
      });

      return thread;
    } catch (err) {
      logger.error('Failed to get or create thread:', 'messages', { data: err });
      return null;
    }
  },

  recalculateUnread: () => {
    const { messagesByThread, currentUserId, threads } = get();
    let totalCount = 0;

    const updatedThreads = threads.map(thread => {
      const messages = messagesByThread[thread.id] ?? [];
      const threadUnread = messages.filter(
        m => m.read_at === null && m.sender_id !== currentUserId
      ).length;
      totalCount += threadUnread;

      const lastMessage = messages[messages.length - 1];
      return {
        ...thread,
        unread_count: threadUnread,
        last_message_preview: lastMessage?.body?.substring(0, 100) ?? undefined,
      };
    });

    set({ unreadCount: totalCount, threads: updatedThreads });
  },

  reset: () => {
    get().unsubscribe();
    set({ ...initialState });
  },
}));
