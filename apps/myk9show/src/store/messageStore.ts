import { create } from 'zustand';
import { supabase } from '@/services/database/supabaseClient';
import type { Message, MessageThread } from '@/features/messages/types';
import { useToastStore } from '@/store/toastStore';
import { logger } from '@/services/LoggingService';
import {
  type DbMessage,
  type DbThread,
  type MessageState,
  initialState,
} from './messageStore.types';
import { createMessageSubscriptions } from './messageStore.subscription';
import { applyShowMessages, readAllPages, readShowMessages } from './messageStore.fetch';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase.from.bind(supabase) as (table: string) => any;

export const useMessageStore = create<MessageState>()((set, get) => ({
  ...initialState,
  ...createMessageSubscriptions(set, get),

  setCurrentUserId: (userId: string) => {
    set({ currentUserId: userId });
  },

  fetchThreads: (showId: string, isCurrent = () => true) =>
    get().fetchShows([showId], isCurrent, () => true, 'screen'),

  fetchShows: async (showIds, isCurrent = () => true, accept = () => true, lane = 'background') => {
    try {
      const reads = await readShowMessages(showIds, isCurrent, lane);
      if (!reads) return false;
      // A show dropped from the membership while this read was in flight is not re-added.
      const wanted = new Set(showIds.filter(accept));
      const kept = {
        ...reads,
        threads: reads.threads.filter(t => wanted.has(t.show_id)),
        messages: reads.messages.filter(m => wanted.has(m.show_id)),
      };
      set(state => applyShowMessages(state, wanted, kept));
      get().recalculateUnread();
      return true;
    } catch (err) {
      logger.error('Failed to fetch threads:', 'messages', { data: err });
      return false;
    }
  },

  fetchMessages: async (threadId: string) => {
    try {
      const idsBeforeRead = new Set((get().messagesByThread[threadId] ?? []).map(m => m.id));
      // Step 1: Fetch every page of the thread's messages
      const rawMessages = await readAllPages<DbMessage>(
        (from, to) =>
          db('show_messages')
            .select('id, show_id, thread_id, sender_id, body, group_label, read_at, created_at')
            .eq('thread_id', threadId)
            .order('created_at', { ascending: true })
            .order('id')
            .range(from, to),
        () => true
      );

      const rows = rawMessages ?? [];

      // Step 2: Sender names come from an RPC scoped to threads the caller may read: an exhibitor
      // cannot read the secretary's people row, so a direct people read left the name "Unknown".
      // A failed lookup leaves names unset (a cached name survives the merge below).
      const peopleMap = new Map<string, string>();
      try {
        const { data: nameRows } = await supabase.rpc('get_message_sender_names', {
          p_thread_ids: [threadId],
        });
        for (const row of nameRows ?? []) {
          if (row.sender_name) peopleMap.set(row.sender_id, row.sender_name);
        }
      } catch (err) {
        // Names are display-only: a failed lookup must not drop the messages themselves.
        logger.warn('Failed to fetch sender names:', 'messages', { data: err });
      }

      // Step 3: Map enriched messages into state
      const enriched: Message[] = rows.map(row => {
        const msg: Message = { ...row };
        const name = peopleMap.get(row.sender_id);
        if (name !== undefined) msg.sender_name = name;
        return msg;
      });

      // The read is the whole thread, so it is authoritative for everything that existed before
      // it began (a message RLS no longer returns is dropped). Pending sends and messages that
      // arrived while it ran are kept, and a cached sender name survives a failed name lookup.
      set(state => {
        const cached = new Map((state.messagesByThread[threadId] ?? []).map(m => [m.id, m]));
        const merged = new Map<string, Message>();
        for (const [id, m] of cached) {
          if (id.startsWith('temp-') || !idsBeforeRead.has(id)) merged.set(id, m);
        }
        for (const message of enriched) {
          merged.set(message.id, { ...cached.get(message.id), ...message });
        }
        return {
          messagesByThread: {
            ...state.messagesByThread,
            [threadId]: [...merged.values()].sort((a, b) =>
              a.created_at.localeCompare(b.created_at)
            ),
          },
        };
      });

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
        .maybeSingle()) as { data: DbThread | null; error: Error | null };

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
