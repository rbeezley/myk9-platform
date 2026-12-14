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
/** Ids per read, to keep the request URL short. */
const ID_CHUNK = 100;
const LIVE_UPDATES_ERROR = 'Live message updates are unavailable';
const LOAD_ERROR = 'Failed to load message threads';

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
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let dirty = new Map<string, { threadId: string; showId: string }>();
  let recoverPending = false;
  /** Counts failed live reads, so an overlapping recovery never clears a newer failure. */
  let failureCount = 0;
  const downTopics = new Set<string>();
  const joinedTopics = new Set<string>();
  let initialReadDone = false;

  const stopStaffTopics = () => {
    for (const stop of staffStops.values()) stop();
    staffStops.clear();
  };

  const clearRefreshTimers = () => {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = undefined;
    dirty = new Map();
    recoverPending = false;
    downTopics.clear();
    joinedTopics.clear();
    initialReadDone = false;
    failureCount = 0;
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

  /** Reads exactly the changed rows by id and merges them by id, so an optimistic send survives. */
  const refreshMessages = async (
    ids: readonly string[],
    isCurrent: () => boolean
  ): Promise<boolean> => {
    const before = knownMessageIds();
    try {
      const rows: DbMessage[] = [];
      for (let start = 0; start < ids.length; start += ID_CHUNK) {
        const { data, error } = (await db('show_messages')
          .select(MESSAGE_COLUMNS)
          .in('id', ids.slice(start, start + ID_CHUNK))) as {
          data: DbMessage[] | null;
          error: Error | null;
        };
        if (error) throw error;
        rows.push(...(data ?? []));
      }
      if (!isCurrent()) return true;
      const touched = new Set(rows.map(row => row.thread_id));
      set(state => {
        const messagesByThread = { ...state.messagesByThread };
        for (const threadId of touched) {
          const merged = new Map((messagesByThread[threadId] ?? []).map(m => [m.id, m]));
          for (const row of rows) {
            if (row.thread_id === threadId) merged.set(row.id, { ...merged.get(row.id), ...row });
          }
          messagesByThread[threadId] = [...merged.values()].sort((a, b) =>
            a.created_at.localeCompare(b.created_at)
          );
        }
        return {
          messagesByThread,
          threads: state.threads.map(t => {
            const newest = messagesByThread[t.id]?.filter(m => !m.id.startsWith('temp-')).at(-1);
            return touched.has(t.id) && newest && newest.created_at > t.last_message_at
              ? { ...t, last_message_at: newest.created_at }
              : t;
          }),
        };
      });
      get().recalculateUnread();
      notifyNew(before, touched);
      return true;
    } catch (err) {
      logger.error('Failed to refresh changed messages:', 'messages', { data: err });
      return false;
    }
  };

  const hydrateShows = async (showIds: readonly string[], isCurrent: () => boolean) => {
    const before = knownMessageIds();
    const results = await Promise.all(showIds.map(id => get().fetchThreads(id, isCurrent)));
    if (isCurrent()) notifyNew(before);
    return results.every(Boolean);
  };

  /**
   * One flush is one operation: the signalled ids are always read directly (the show reads are
   * capped by the API row limit), and a recovery or unseen-thread pass hydrates the shows first.
   * The error is settled once, from the combined result: any failed read is a load error, which
   * the hook's online/replica retry answers by re-reading everything (merge by id); only a fully
   * successful recovery clears an earlier one, and never an error recorded after it began.
   */
  const flush = (isCurrent: () => boolean) => {
    flushTimer = undefined;
    const changed = dirty;
    dirty = new Map();
    const recover = recoverPending;
    recoverPending = false;
    if (!isCurrent()) return;
    const knownThreads = new Set(get().threads.map(t => t.id));
    const unknownShows = new Set<string>();
    for (const { threadId, showId } of changed.values()) {
      if (!knownThreads.has(threadId)) unknownShows.add(showId);
    }
    const showIds = recover ? get().currentShowIds : [...unknownShows];
    if (showIds.length === 0 && changed.size === 0) return;
    const failuresAtStart = failureCount;
    void (async () => {
      const hydrated = showIds.length === 0 ? true : await hydrateShows(showIds, isCurrent);
      const read =
        changed.size === 0 ? true : await refreshMessages([...changed.keys()], isCurrent);
      if (!isCurrent()) return;
      if (!hydrated || !read) {
        failureCount += 1;
        set({ error: LOAD_ERROR });
      } else if (recover && get().error === LOAD_ERROR && failureCount === failuresAtStart) {
        set({ error: downTopics.size > 0 ? LIVE_UPDATES_ERROR : null });
      }
    })();
  };

  const schedule = (isCurrent: () => boolean) => {
    flushTimer ??= setTimeout(() => flush(isCurrent), REFRESH_DELAY_MS);
  };

  const handleSignal = (signal: MessageSignal, isCurrent: () => boolean) => {
    if (!isCurrent() || !get().currentShowIds.includes(signal.showId)) return;
    dirty.set(signal.id, { threadId: signal.threadId, showId: signal.showId });
    schedule(isCurrent);
  };

  /**
   * A topic that joins again after dropping may have missed anything. Re-hydrating the subscribed
   * shows is the one recovery path (shared by every topic that rejoins together): it merges by id,
   * so it fixes new messages, read receipts and edits alike. Channel health is tracked on its own
   * and only ever clears the error it set; a terminal failure stays recorded so the hook's
   * existing online/replica retry runs.
   */
  const listen = (topic: string, isCurrent: () => boolean) => {
    const markDown = () => {
      downTopics.add(topic);
    };
    const stop = subscribeToLiveSignal(
      topic,
      MESSAGE_CHANGE_EVENT,
      payload => {
        const signal = parseMessageSignal(payload);
        if (signal) handleSignal(signal, isCurrent);
      },
      (status: LiveSignalStatus) => {
        if (!isCurrent()) return;
        if (status === 'SUBSCRIBED') {
          const wasDown = downTopics.delete(topic);
          const firstJoin = !joinedTopics.has(topic);
          joinedTopics.add(topic);
          // A first join that lands after the initial read finished may have missed what came
          // between the snapshot and the join, so it recovers like a rejoin.
          if (!wasDown && !(firstJoin && initialReadDone)) return;
          recoverPending = true;
          schedule(isCurrent);
          if (downTopics.size === 0 && get().error === LIVE_UPDATES_ERROR) set({ error: null });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          markDown();
          if (!get().error) set({ error: LIVE_UPDATES_ERROR });
        } else {
          markDown();
        }
      }
    );
    return () => {
      downTopics.delete(topic);
      stop();
    };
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

        initialReadDone = true;
        set({
          isLoading: false,
          // subscribe() cleared the error first, so any error now was recorded by a live channel
          // or a live read during this load; a clean read must not erase it.
          error: hydrated.every(Boolean) ? get().error : LOAD_ERROR,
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
