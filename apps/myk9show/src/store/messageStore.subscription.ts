import type { StoreApi } from 'zustand';
import {
  MESSAGE_CHANGE_EVENT,
  messageStaffTopic,
  messageUserTopic,
  parseMessageSignal,
  subscribeToLiveSignal,
  type LiveSignalStatus,
  type MessageSignal,
} from '@/features/show-live-sync/liveSignalChannel';
import { supabase } from '@/services/database/supabaseClient';
import { logger } from '@/services/LoggingService';
import type { DbMessage, MessageState } from './messageStore.types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows not yet in generated types
const db = supabase.from.bind(supabase) as (table: string) => any;

const MESSAGE_COLUMNS = 'id, show_id, thread_id, sender_id, body, group_label, read_at, created_at';
/** Read receipts mark a whole thread at once; re-read each touched thread once, not per row. */
const READ_RECEIPT_DELAY_MS = 300;

/**
 * Message live updates ride private Broadcast signals (MYK9-3021): `user:<uid>:messages` for the
 * person a thread belongs to, and `show:<id>:message-staff` per show the user may read as staff.
 * A signal carries ids only; the one message is read through the normal RLS path.
 */
export function createMessageSubscriptions(
  set: StoreApi<MessageState>['setState'],
  get: StoreApi<MessageState>['getState']
): Pick<MessageState, 'subscribe' | 'unsubscribe' | 'setStaffShowIds'> {
  let generation = 0;
  let pending: { key: string; task: Promise<void> } | undefined;
  const staffStops = new Map<string, () => void>();
  const receiptTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const stopStaffTopics = () => {
    for (const stop of staffStops.values()) stop();
    staffStops.clear();
  };

  const clearReceiptTimers = () => {
    for (const timer of receiptTimers.values()) clearTimeout(timer);
    receiptTimers.clear();
  };

  const readMessage = async (id: string): Promise<DbMessage | null> => {
    const { data, error } = (await db('show_messages')
      .select(MESSAGE_COLUMNS)
      .eq('id', id)
      .maybeSingle()) as { data: DbMessage | null; error: Error | null };
    if (error) throw error;
    return data;
  };

  /** Re-reads one thread and merges by id, so an in-flight optimistic send is never dropped. */
  const refreshThread = async (threadId: string, isCurrent: () => boolean) => {
    try {
      const { data, error } = (await db('show_messages')
        .select(MESSAGE_COLUMNS)
        .eq('thread_id', threadId)
        .order('created_at', { ascending: true })) as {
        data: DbMessage[] | null;
        error: Error | null;
      };
      if (error) throw error;
      if (!isCurrent()) return;
      set(state => {
        const merged = new Map((state.messagesByThread[threadId] ?? []).map(m => [m.id, m]));
        for (const row of data ?? []) merged.set(row.id, { ...merged.get(row.id), ...row });
        return {
          messagesByThread: {
            ...state.messagesByThread,
            [threadId]: [...merged.values()].sort((a, b) =>
              a.created_at.localeCompare(b.created_at)
            ),
          },
        };
      });
      get().recalculateUnread();
    } catch (err) {
      logger.error('Failed to refresh a message thread:', 'messages', { data: err });
    }
  };

  const handleSignal = async (signal: MessageSignal, isCurrent: () => boolean) => {
    const state = get();
    if (!isCurrent() || !state.currentShowIds.includes(signal.showId)) return;

    if (signal.op === 'UPDATE') {
      // Read receipts and edits: one re-read of the thread however many rows changed.
      if (receiptTimers.has(signal.threadId)) return;
      receiptTimers.set(
        signal.threadId,
        setTimeout(() => {
          receiptTimers.delete(signal.threadId);
          if (isCurrent()) void refreshThread(signal.threadId, isCurrent);
        }, READ_RECEIPT_DELAY_MS)
      );
      return;
    }

    // This device adds its own message itself when the insert returns; its other devices read it.
    const sendingHere = (state.messagesByThread[signal.threadId] ?? []).some(m =>
      m.id.startsWith('temp-')
    );
    if (signal.senderId === state.currentUserId && sendingHere) return;
    if ((state.messagesByThread[signal.threadId] ?? []).some(m => m.id === signal.id)) return;

    try {
      if (!state.threads.some(t => t.id === signal.threadId)) {
        // First message of a thread this device has not seen: load the show's threads.
        await get().fetchThreads(signal.showId, isCurrent);
        return;
      }
      const message = await readMessage(signal.id);
      if (message && isCurrent()) get().addMessage(message);
    } catch (err) {
      logger.error('Failed to read a live message:', 'messages', { data: err });
    }
  };

  /** After a join, read anything newer than what this device holds (a signal may have been missed). */
  let catchingUp = false;
  const catchUp = async (isCurrent: () => boolean) => {
    // Several topics join together; one pass covers them all.
    if (catchingUp) return;
    catchingUp = true;
    try {
      await runCatchUp(isCurrent);
    } finally {
      catchingUp = false;
    }
  };
  const runCatchUp = async (isCurrent: () => boolean) => {
    const { currentShowIds, messagesByThread, threads } = get();
    if (currentShowIds.length === 0) return;
    let newest = '';
    for (const messages of Object.values(messagesByThread)) {
      for (const message of messages) if (message.created_at > newest) newest = message.created_at;
    }
    if (!newest) {
      await Promise.all(currentShowIds.map(showId => get().fetchThreads(showId, isCurrent)));
      return;
    }
    try {
      const { data, error } = (await db('show_messages')
        .select(MESSAGE_COLUMNS)
        .in('show_id', currentShowIds)
        .gte('created_at', newest)
        .order('created_at', { ascending: true })) as {
        data: DbMessage[] | null;
        error: Error | null;
      };
      if (error) throw error;
      if (!isCurrent()) return;
      const known = new Set(threads.map(t => t.id));
      const unknownShows = new Set<string>();
      for (const message of data ?? []) {
        if (known.has(message.thread_id)) get().addMessage(message);
        else unknownShows.add(message.show_id);
      }
      await Promise.all([...unknownShows].map(showId => get().fetchThreads(showId, isCurrent)));
    } catch (err) {
      logger.error('Failed to catch up on messages:', 'messages', { data: err });
    }
  };

  const listen = (topic: string, isCurrent: () => boolean) =>
    subscribeToLiveSignal(
      topic,
      MESSAGE_CHANGE_EVENT,
      payload => {
        const signal = parseMessageSignal(payload);
        if (signal) void handleSignal(signal, isCurrent);
      },
      (status: LiveSignalStatus) => {
        if (status !== 'SUBSCRIBED') return;
        void catchUp(isCurrent);
      }
    );

  /** Staff topics follow `staffShowIds`, independent of which shows are subscribed for reads. */
  const syncStaffTopics = () => {
    const { staffShowIds, currentUserId } = get();
    if (currentUserId === null) return;
    const wanted = new Set(staffShowIds);
    for (const [showId, stop] of staffStops) {
      if (wanted.has(showId)) continue;
      stop();
      staffStops.delete(showId);
    }
    const owner = generation;
    const isCurrent = () => owner === generation;
    for (const showId of wanted) {
      if (staffStops.has(showId)) continue;
      staffStops.set(showId, listen(messageStaffTopic(showId), isCurrent));
    }
  };

  const unsubscribe = () => {
    generation += 1;
    pending = undefined;
    clearReceiptTimers();
    stopStaffTopics();
    for (const stop of get().channels) stop();
    set({ channels: [], currentShowIds: [], _subscribing: false, isLoading: false });
  };

  const setStaffShowIds = (showIds: string[]) => {
    const next = [...new Set(showIds)].sort();
    if (JSON.stringify(next) === JSON.stringify(get().staffShowIds)) return;
    set({ staffShowIds: next });
    // Only a live subscription listens; a later subscribe() picks the set up.
    if (get().currentShowIds.length > 0 && !get()._subscribing) syncStaffTopics();
  };

  const subscribe = (showIds: string[]): Promise<void> => {
    const ids = [...new Set(showIds)].sort();
    const key = JSON.stringify(ids);
    if (pending?.key === key) return pending.task;
    if (!pending && !get().error && key === JSON.stringify([...get().currentShowIds].sort())) {
      return Promise.resolve();
    }

    unsubscribe();
    const owner = generation;
    const isCurrent = () => owner === generation;
    if (ids.length === 0) {
      set({ threads: [], messagesByThread: {}, unreadCount: 0 });
      return Promise.resolve();
    }
    set({ isLoading: true, error: null, currentShowIds: ids, _subscribing: true });

    // Changed membership must not wait behind an obsolete network request. Its
    // results and callbacks lose ownership immediately, even if transport stalls.
    const task = (async () => {
      try {
        const hydrated = await Promise.all(
          ids.map(showId => get().fetchThreads(showId, isCurrent))
        );
        if (!isCurrent()) return;

        const userId = get().currentUserId;
        const channels: Array<() => void> = [];
        if (userId) {
          channels.push(listen(messageUserTopic(userId), isCurrent));
        }
        set({
          channels,
          isLoading: false,
          error: hydrated.every(Boolean) ? null : 'Failed to load message threads',
        });
        syncStaffTopics();
      } catch (err) {
        if (!isCurrent()) return;
        logger.error('Failed to subscribe to messages:', 'messages', { data: err });
        set({
          error: err instanceof Error ? err.message : 'Failed to load messages',
          isLoading: false,
        });
      } finally {
        if (isCurrent()) {
          pending = undefined;
          set({ _subscribing: false });
        }
      }
    })();
    pending = { key, task };
    return task;
  };

  return { subscribe, unsubscribe, setStaffShowIds };
}
