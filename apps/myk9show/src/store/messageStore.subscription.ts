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
import {
  RECONNECT_REJOIN_JITTER_MS,
  reconnectJitterMs,
} from '@/features/show-live-sync/reconnectJitter';
import { supabase } from '@/services/database/supabaseClient';
import { logger } from '@/services/LoggingService';
import { messageToastPayload } from '@/features/messages/messagePreview';
import { useToastStore } from '@/store/toastStore';
import { SHOW_BATCH } from './messageStore.fetch';
import { resolveSenderNames } from './messageStore.names';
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
): Pick<MessageState, 'subscribe' | 'unsubscribe' | 'setStaffShowIds' | 'setRouteShowId'> {
  let generation = 0;
  let pending: { key: string; task: Promise<void> } | undefined;
  const staffStops = new Map<string, () => void>();
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let dirty = new Map<string, { threadId: string; showId: string }>();
  let recoverPending = false;
  /** A recovery re-reads every show (the person's own topic) or just the shows whose topic rejoined. */
  let recoverAll = false;
  const recoverShows = new Set<string>();
  /** Recovery owed by rejoined topics, waiting out this device's share of the spread. */
  let rejoinTimer: ReturnType<typeof setTimeout> | undefined;
  let rejoinAll = false;
  const rejoinShows = new Set<string>();
  /** Shows read since the channels were last built; a membership change reads only the rest. */
  const hydrated = new Set<string>();
  /** The route show whose threads the open page has already read itself. */
  let routeRead: string | null = null;
  const inflight = new Map<string, Promise<boolean>>();
  /** Set while the channels are live for one user, so a membership change keeps them. */
  let live: { owner: number; userId: string | null } | undefined;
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
    recoverAll = false;
    recoverShows.clear();
    if (rejoinTimer) clearTimeout(rejoinTimer);
    rejoinTimer = undefined;
    rejoinAll = false;
    rejoinShows.clear();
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

  /** Toast for incoming unread messages that were not on this device before the read, while still news. */
  const notifyNew = (before: Set<string>, threadIds?: ReadonlySet<string>) => {
    const { messagesByThread, currentUserId } = get();
    if (currentUserId === null) return;
    for (const [threadId, messages] of Object.entries(messagesByThread)) {
      if (threadIds && !threadIds.has(threadId)) continue;
      for (const message of messages) {
        if (before.has(message.id) || message.id.startsWith('temp-')) continue;
        if (message.sender_id === currentUserId || message.read_at !== null) continue;
        const toast = messageToastPayload(message);
        if (toast) useToastStore.getState().addToast(toast);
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
            if (row.thread_id !== threadId) continue;
            merged.set(row.id, { ...merged.get(row.id), ...row });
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
      await resolveSenderNames(get, set, touched);
      if (!isCurrent()) return true;
      notifyNew(before, touched);
      return true;
    } catch (err) {
      logger.error('Failed to refresh changed messages:', 'messages', { data: err });
      return false;
    }
  };

  /** Reads the shows in batches (one request per step, not per show); `true` if every batch landed. */
  const readShows = async (showIds: readonly string[], isCurrent: () => boolean) => {
    const accept = (id: string) => get().currentShowIds.includes(id);
    let ok = true;
    for (let start = 0; start < showIds.length; start += SHOW_BATCH) {
      const batch = showIds.slice(start, start + SHOW_BATCH);
      const read = await get().fetchShows(batch, isCurrent, accept);
      // A show dropped while its read was in flight was discarded, so it stays unread.
      if (isCurrent() && read) {
        for (const id of batch) if (accept(id)) hydrated.add(id);
      }
      ok = read && ok;
    }
    return ok;
  };

  /** Forced re-read (recovery, unseen thread): ignores what was already hydrated. */
  const hydrateShows = async (showIds: readonly string[], isCurrent: () => boolean) => {
    const before = knownMessageIds();
    const ok = await readShows(showIds, isCurrent);
    if (isCurrent()) notifyNew(before);
    return ok;
  };

  /**
   * Reads only the shows not yet hydrated. A show another call is already reading is awaited,
   * not read twice, so overlapping membership changes never repeat a read.
   */
  const hydrateMissing = async (showIds: readonly string[], isCurrent: () => boolean) => {
    // The open page read its own show already (setRouteShowId): joining the live set adds no read.
    // Used once: a later failed read of this show must really be re-read on retry.
    if (routeRead && showIds.includes(routeRead)) {
      hydrated.add(routeRead);
      routeRead = null;
    }
    const missing = showIds.filter(id => !hydrated.has(id) && !inflight.has(id));
    const waiting = new Set(
      showIds.filter(id => inflight.has(id)).map(id => inflight.get(id) as Promise<boolean>)
    );
    if (missing.length > 0) {
      const read: Promise<boolean> = readShows(missing, isCurrent).finally(() => {
        for (const id of missing) if (inflight.get(id) === read) inflight.delete(id);
      });
      for (const id of missing) inflight.set(id, read);
      waiting.add(read);
    }
    const results = await Promise.all(waiting);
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
    const recoverAllAtFlush = recoverAll;
    const recoverShowsAtFlush = new Set(recoverShows);
    recoverPending = false;
    recoverAll = false;
    recoverShows.clear();
    if (!isCurrent()) return;
    const knownThreads = new Set(get().threads.map(t => t.id));
    const unknownShows = new Set<string>();
    for (const { threadId, showId } of changed.values()) {
      if (!knownThreads.has(threadId)) unknownShows.add(showId);
    }
    const current = get().currentShowIds;
    const recoverIds = recoverAllAtFlush
      ? current
      : current.filter(id => recoverShowsAtFlush.has(id));
    const showIds = recover ? [...new Set([...recoverIds, ...unknownShows])] : [...unknownShows];
    if (showIds.length === 0 && changed.size === 0) return;
    const failuresAtStart = failureCount;
    void (async () => {
      const showsRead = showIds.length === 0 ? true : await hydrateShows(showIds, isCurrent);
      const read =
        changed.size === 0 ? true : await refreshMessages([...changed.keys()], isCurrent);
      if (!isCurrent()) return;
      if (!showsRead || !read) {
        // What failed is read again by the retry, not skipped as already hydrated.
        for (const id of showIds) hydrated.delete(id);
        for (const { showId } of changed.values()) hydrated.delete(showId);
        failureCount += 1;
        set({ error: LOAD_ERROR });
      } else if (
        recover &&
        recoverAllAtFlush &&
        get().error === LOAD_ERROR &&
        failureCount === failuresAtStart
      ) {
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

  const recoverNow = (isCurrent: () => boolean, all: boolean, showIds: Iterable<string> = []) => {
    recoverPending = true;
    recoverAll ||= all;
    for (const showId of showIds) recoverShows.add(showId);
    schedule(isCurrent);
  };

  /** MYK9-3340: one wait for every topic that rejoins together, so they still share one read. */
  const recoverAfterRejoin = (isCurrent: () => boolean, scopeShowId?: string) => {
    if (scopeShowId) rejoinShows.add(scopeShowId);
    else rejoinAll = true;
    rejoinTimer ??= setTimeout(() => {
      rejoinTimer = undefined;
      if (isCurrent()) recoverNow(isCurrent, rejoinAll, rejoinShows);
      rejoinAll = false;
      rejoinShows.clear();
    }, reconnectJitterMs(RECONNECT_REJOIN_JITTER_MS));
  };

  /**
   * A topic that joins again after dropping may have missed anything. Re-hydrating the subscribed
   * shows is the one recovery path (shared by every topic that rejoins together): it merges by id,
   * so it fixes new messages, read receipts and edits alike. Channel health is tracked on its own
   * and only ever clears the error it set; a terminal failure stays recorded so the hook's
   * existing online/replica retry runs.
   */
  const listen = (topic: string, isCurrent: () => boolean, scopeShowId?: string) => {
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
          if (wasDown) recoverAfterRejoin(isCurrent, scopeShowId);
          else recoverNow(isCurrent, !scopeShowId, scopeShowId ? [scopeShowId] : []);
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
      staffStops.set(showId, listen(messageStaffTopic(showId), isCurrent, showId));
    }
  };

  const unsubscribe = () => {
    generation += 1;
    pending = undefined;
    live = undefined;
    hydrated.clear();
    inflight.clear();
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

  /** Runs a hydration as the latest membership change; only the newest one settles busy state. */
  const track = (
    key: string,
    isCurrent: () => boolean,
    run: (isLatest: () => boolean) => Promise<void>
  ) => {
    const entry = { key, task: Promise.resolve() };
    const isLatest = () => isCurrent() && pending === entry;
    entry.task = (async () => {
      try {
        await run(isLatest);
      } catch (err) {
        if (!isLatest()) return;
        logger.error('Failed to subscribe to messages:', 'messages', { data: err });
        set({
          error: err instanceof Error ? err.message : 'Failed to load messages',
          isLoading: false,
        });
      } finally {
        if (isCurrent() && pending === entry) {
          pending = undefined;
          set({ _subscribing: false });
          // `setStaffShowIds` skips syncing while a read runs; catch up with what arrived meanwhile.
          syncStaffTopics();
        }
      }
    })();
    pending = entry;
    return entry.task;
  };

  const settleRead = (ok: boolean, isCurrent: () => boolean) => {
    if (!isCurrent()) return;
    initialReadDone = true;
    set({
      isLoading: false,
      // The error was cleared when this read began, so any error now was recorded by a live
      // channel or a live read meanwhile; a clean read must not erase it.
      error: ok ? get().error : LOAD_ERROR,
    });
  };

  /**
   * A membership change on live channels: the channels, topics and everything already read stay,
   * shows that left are dropped, and only shows not yet read are fetched (batched).
   */
  const changeMembership = (ids: string[], key: string): Promise<void> => {
    const isCurrent = () => live !== undefined && live.owner === generation;
    const previous = get().currentShowIds;
    const dropped = previous.filter(id => !ids.includes(id));
    for (const id of dropped) hydrated.delete(id);
    const droppedSet = new Set(dropped);
    set(state => {
      const threads = state.threads.filter(t => !droppedSet.has(t.show_id));
      const kept = new Set(threads.map(t => t.id));
      return {
        currentShowIds: ids,
        threads,
        messagesByThread: Object.fromEntries(
          Object.entries(state.messagesByThread).filter(([threadId]) => kept.has(threadId))
        ),
        // A retry starts clean; reads that failed are no longer marked hydrated, so it re-reads them.
        error: null,
        isLoading: ids.some(id => !hydrated.has(id)),
        _subscribing: true,
      };
    });
    get().recalculateUnread();
    // Staff topics follow `staffShowIds`, which may have grown while the first read was in flight.
    syncStaffTopics();
    return track(key, isCurrent, async isLatest => {
      const ok = await hydrateMissing(ids, isCurrent);
      settleRead(ok, isLatest);
    });
  };

  const subscribe = (showIds: string[]): Promise<void> => {
    const routeShowId = get().routeShowId;
    const ids = [...new Set(routeShowId ? [...showIds, routeShowId] : showIds)].sort();
    const key = JSON.stringify(ids);
    if (pending?.key === key) return pending.task;
    if (!pending && !get().error && key === JSON.stringify([...get().currentShowIds].sort())) {
      return Promise.resolve();
    }

    // A dropped channel is rebuilt (and every show re-read, since it may have missed messages);
    // a failed read retries only what is still unread.
    if (
      ids.length > 0 &&
      live &&
      live.userId === get().currentUserId &&
      get().error !== LIVE_UPDATES_ERROR &&
      // A channel that failed while a read error masked it is rebuilt too, or it stays dead.
      downTopics.size === 0
    ) {
      return changeMembership(ids, key);
    }

    unsubscribe();
    const owner = generation;
    const isCurrent = () => owner === generation;
    if (ids.length === 0) {
      set({ threads: [], messagesByThread: {}, unreadCount: 0 });
      return Promise.resolve();
    }
    set({ isLoading: true, error: null, currentShowIds: ids, _subscribing: true });
    live = { owner, userId: get().currentUserId };

    return track(key, isCurrent, async isLatest => {
      // Join before reading: a message sent while the threads load is then signalled, and the
      // merge-by-id reads below cannot lose it. Signals during the read are only coalesced.
      const userId = get().currentUserId;
      const channels: Array<() => void> = [];
      if (userId) channels.push(listen(messageUserTopic(userId), isCurrent));
      set({ channels });
      syncStaffTopics();
      settleRead(await hydrateMissing(ids, isCurrent), isLatest);
    });
  };

  /**
   * The open /messages/:showId page needs its show's live signals even when the app-level scope
   * (today's and entered shows) leaves it out: signals for shows not subscribed are dropped.
   * The show joins the subscription like any other; a show the page already read (`alreadyRead`)
   * or one already subscribed costs no read.
   * Leaving the page keeps the live channel as is; the next app-level membership change drops it.
   */
  const setRouteShowId = (showId: string | null, alreadyRead = false): Promise<void> => {
    if (showId === get().routeShowId) return Promise.resolve();
    routeRead = showId && alreadyRead ? showId : null;
    set({ routeShowId: showId });
    if (!showId) return Promise.resolve();
    // The exemption covers this registration only, whichever way subscribe settles.
    return subscribe(get().currentShowIds).finally(() => {
      routeRead = null;
    });
  };

  return { subscribe, unsubscribe, setStaffShowIds, setRouteShowId };
}
