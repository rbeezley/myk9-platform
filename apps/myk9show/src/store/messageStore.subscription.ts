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
import { useToastStore } from '@/store/toastStore';
import type { DbMessage, MessageState } from './messageStore.types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows not yet in generated types
const db = supabase.from.bind(supabase) as (table: string) => any;

const MESSAGE_COLUMNS = 'id, show_id, thread_id, sender_id, body, group_label, read_at, created_at';
/** A burst of signals for one thread (several messages, a read-receipt sweep) is one re-read. */
const REFRESH_DELAY_MS = 300;
const LIVE_UPDATES_ERROR = 'Live message updates are unavailable';

/**
 * Message live updates ride private Broadcast signals (MYK9-3021): `user:<uid>:messages` for the
 * person a thread belongs to, and `show:<id>:message-staff` per show the user may read as staff.
 * A signal carries ids only. It only says WHICH thread changed; the thread is re-read through the
 * normal RLS path and merged by id, so a late, repeated or out-of-order signal cannot corrupt
 * state. A reconnect re-hydrates the subscribed shows the same way.
 */
export function createMessageSubscriptions(
  set: StoreApi<MessageState>['setState'],
  get: StoreApi<MessageState>['getState']
): Pick<MessageState, 'subscribe' | 'unsubscribe' | 'setStaffShowIds'> {
  let generation = 0;
  let pending: { key: string; task: Promise<void> } | undefined;
  const staffStops = new Map<string, () => void>();
  const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const stopStaffTopics = () => {
    for (const stop of staffStops.values()) stop();
    staffStops.clear();
  };

  const clearRefreshTimers = () => {
    for (const timer of refreshTimers.values()) clearTimeout(timer);
    refreshTimers.clear();
  };

  const knownMessageIds = () =>
    new Set(
      Object.values(get().messagesByThread)
        .flat()
        .map(message => message.id)
    );

  /** Toast for incoming unread messages that were not on this device before the read. */
  const notifyNew = (before: Set<string>, threadIds?: ReadonlySet<string>) => {
    const { messagesByThread, currentUserId } = get();
    if (currentUserId === null) return;
    for (const [threadId, messages] of Object.entries(messagesByThread)) {
      if (threadIds && !threadIds.has(threadId)) continue;
      for (const message of messages) {
        if (before.has(message.id) || message.id.startsWith('temp-')) continue;
        if (message.sender_id === currentUserId || message.read_at !== null) continue;
        useToastStore.getState().addToast({
          id: `msg-${message.id}`,
          type: 'announcement',
          title: message.sender_name ?? 'New message',
          body: message.body,
          priority: 'normal',
          timestamp: Date.now(),
        });
      }
    }
  };

  /** Re-reads one thread and merges by id, so an in-flight optimistic send is never dropped. */
  const refreshThread = async (threadId: string, isCurrent: () => boolean) => {
    const before = knownMessageIds();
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
        const messages = [...merged.values()].sort((a, b) =>
          a.created_at.localeCompare(b.created_at)
        );
        const newest = messages.filter(m => !m.id.startsWith('temp-')).at(-1);
        return {
          messagesByThread: { ...state.messagesByThread, [threadId]: messages },
          threads: state.threads.map(t =>
            t.id === threadId && newest && newest.created_at > t.last_message_at
              ? { ...t, last_message_at: newest.created_at }
              : t
          ),
        };
      });
      get().recalculateUnread();
      notifyNew(before, new Set([threadId]));
    } catch (err) {
      logger.error('Failed to refresh a message thread:', 'messages', { data: err });
    }
  };

  const hydrateShows = async (showIds: readonly string[], isCurrent: () => boolean) => {
    const before = knownMessageIds();
    const results = await Promise.all(showIds.map(id => get().fetchThreads(id, isCurrent)));
    if (isCurrent()) notifyNew(before);
    return results;
  };

  const handleSignal = (signal: MessageSignal, isCurrent: () => boolean) => {
    if (!isCurrent() || !get().currentShowIds.includes(signal.showId)) return;
    if (refreshTimers.has(signal.threadId)) return;
    refreshTimers.set(
      signal.threadId,
      setTimeout(() => {
        refreshTimers.delete(signal.threadId);
        if (!isCurrent()) return;
        if (get().threads.some(t => t.id === signal.threadId)) {
          void refreshThread(signal.threadId, isCurrent);
        } else {
          // The first message of a thread this device has not seen: load the show's threads.
          void hydrateShows([signal.showId], isCurrent);
        }
      }, REFRESH_DELAY_MS)
    );
  };

  /**
   * A topic that joins again after dropping may have missed anything. Re-hydrating the subscribed
   * shows is the one recovery path: it merges by id, so it fixes new messages, read receipts and
   * edits alike. A terminal failure is recorded so the hook's existing online/replica retry runs.
   */
  const listen = (topic: string, isCurrent: () => boolean) => {
    let dropped = false;
    return subscribeToLiveSignal(
      topic,
      MESSAGE_CHANGE_EVENT,
      payload => {
        const signal = parseMessageSignal(payload);
        if (signal) handleSignal(signal, isCurrent);
      },
      (status: LiveSignalStatus) => {
        if (!isCurrent()) return;
        if (status === 'SUBSCRIBED') {
          if (dropped) void hydrateShows(get().currentShowIds, isCurrent);
          dropped = false;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          dropped = true;
          if (!get().error) set({ error: LIVE_UPDATES_ERROR });
        } else {
          dropped = true;
        }
      }
    );
  };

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
    clearRefreshTimers();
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
        // Join before reading: a message sent while the threads load is then signalled, and the
        // merge-by-id reads below cannot lose it. Signals during the read are only coalesced.
        const userId = get().currentUserId;
        const channels: Array<() => void> = [];
        if (userId) channels.push(listen(messageUserTopic(userId), isCurrent));
        set({ channels });
        syncStaffTopics();

        const hydrated = await Promise.all(
          ids.map(showId => get().fetchThreads(showId, isCurrent))
        );
        if (!isCurrent()) return;

        set({
          isLoading: false,
          // A live channel that already failed keeps its own error; only a clean join clears it.
          error: hydrated.every(Boolean)
            ? get().error === LIVE_UPDATES_ERROR
              ? LIVE_UPDATES_ERROR
              : null
            : 'Failed to load message threads',
        });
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
