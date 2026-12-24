import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/services/database/supabaseClient';
import { RECONNECT_REJOIN_JITTER_MS, reconnectJitterMs } from './reconnectJitter';

/**
 * Shared, reference-counted private Broadcast topics for signal-only live updates (MYK9-3021).
 * A signal carries ids, never row data: the receiver re-reads through its normal, RLS-protected
 * path. One channel per topic however many consumers subscribe.
 */
export type LiveSignalStatus = 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR';
export type LiveSignalListener = (payload: unknown) => void;
export type LiveSignalStatusListener = (status: LiveSignalStatus) => void;

interface TopicEntry {
  channel: RealtimeChannel | null;
  listeners: Set<LiveSignalListener>;
  statusListeners: Set<LiveSignalStatusListener>;
  status?: LiveSignalStatus;
  /** Pending leave after the last listener went away; a new listener cancels it. */
  teardown?: ReturnType<typeof setTimeout> | undefined;
  /** Set once the grace period ended with no listener; a pending join must not go ahead. */
  closed?: boolean;
  /** Pending own re-join after a failed join; cleared on success and on release. */
  retry?: ReturnType<typeof setTimeout> | undefined;
  /** No socket: a joined channel is kept, and a new one is not asked to join (MYK9-3421). */
  awaitingSocket?: boolean | undefined;
  /** When the wait for a socket to join on began. */
  waitingSince?: number | undefined;
  /** The realtime event this topic listens for. */
  event: string;
}

/**
 * A failed join is retried by us, not by the realtime client, whose rejoin timer retries a
 * refused topic about every 13 s for as long as the page is open (MYK9-3230). Each failure
 * removes the channel and waits longer before the next try, with jitter so devices do not retry
 * in step. A refusal for permissions backs off much further: it only changes when roles change.
 */
export const LIVE_SIGNAL_RETRY_BASE_MS = 5_000;
export const LIVE_SIGNAL_RETRY_MAX_MS = 60_000;
export const LIVE_SIGNAL_DENIED_BASE_MS = 60_000;
export const LIVE_SIGNAL_DENIED_MAX_MS = 5 * 60_000;

export function liveSignalRetryDelayMs(failures: number, denied: boolean, random = Math.random()) {
  const base = denied ? LIVE_SIGNAL_DENIED_BASE_MS : LIVE_SIGNAL_RETRY_BASE_MS;
  const max = denied ? LIVE_SIGNAL_DENIED_MAX_MS : LIVE_SIGNAL_RETRY_MAX_MS;
  const delay = Math.min(max, base * 2 ** Math.max(0, failures - 1));
  return Math.min(max, Math.round(delay * (0.8 + 0.4 * random)));
}

/**
 * The one record of a topic's backoff, kept per topic and not per entry so it outlives remounts: a
 * refused topic whose consumer remounts must not start again at zero. Cleared by a successful join.
 */
interface Backoff {
  failures: number;
  until: number;
}
const backoff = new Map<string, Backoff>();

/**
 * A device coming back online joins backed-off topics soon, and forgets records nobody holds.
 * "Soon" is this device's share of the reconnect spread, one wait for all its topics, so a
 * venue's devices do not all ask the database to authorize at once (MYK9-3340).
 */
export function retryLiveSignalsNow(): void {
  for (const topic of [...backoff.keys()]) {
    if (!topics.has(topic)) backoff.delete(topic);
  }
  const wait = reconnectJitterMs(RECONNECT_REJOIN_JITTER_MS);
  for (const [topic, entry] of topics) {
    if (!entry.retry || entry.closed) continue;
    clearTimeout(entry.retry);
    backoff.set(topic, { failures: 0, until: Date.now() + wait });
    scheduleRejoin(topic, entry, wait);
  }
}

if (typeof window !== 'undefined') window.addEventListener('online', retryLiveSignalsNow);

function isDenied(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /^unauthorized|do not have permissions/i.test(message);
}

/**
 * How long a topic keeps its channel after the last listener leaves. A React effect that
 * re-runs (changed callback identity, StrictMode, route swap) unsubscribes and resubscribes in
 * the same commit; without a grace period that leaves and rejoins the channel, and every private
 * join costs the database one `realtime.authorize` call.
 */
export const LIVE_SIGNAL_LEAVE_GRACE_MS = 5_000;

/** A failed or closed channel is never worth keeping: the next subscriber must join afresh. */
function hasFailed({ status, awaitingSocket }: TopicEntry): boolean {
  return status !== undefined && status !== 'SUBSCRIBED' && !awaitingSocket;
}

/**
 * A lost socket is not a refused join. The realtime client holds anything sent while the socket is
 * down and sends it all when the socket opens, so replacing the channel on each retry made one
 * topic join about ten times at once after a long drop (MYK9-3421). A heartbeat timeout reports
 * before the socket is closed, hence the message check.
 */
function socketLost(error: unknown): boolean {
  if (!supabase.realtime.isConnected()) return true;
  return error instanceof Error && error.message === 'heartbeat timeout';
}

const topics = new Map<string, TopicEntry>();

export const SHOWS_CHANGES_TOPIC = 'shows:changes';
export const SHOW_CHANGE_EVENT = 'show_change';
export const ANNOUNCEMENT_CHANGE_EVENT = 'announcement_change';
export const MESSAGE_CHANGE_EVENT = 'message_change';

/** The thread participant's own signal topic. */
export function messageUserTopic(userId: string): string {
  return `user:${userId}:messages`;
}

/** Staff of a show; the server only lets those who may read the show's threads join. */
export function messageStaffTopic(showId: string): string {
  return `show:${showId}:message-staff`;
}

export interface MessageSignal {
  id: string;
  threadId: string;
  showId: string;
  senderId: string;
  op: 'INSERT' | 'UPDATE';
}

export function parseMessageSignal(payload: unknown): MessageSignal | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const { id, thread_id, show_id, sender_id, op } = payload as Record<string, unknown>;
  if (typeof id !== 'string' || typeof thread_id !== 'string' || typeof show_id !== 'string') {
    return null;
  }
  if (op !== 'INSERT' && op !== 'UPDATE') return null;
  return {
    id,
    threadId: thread_id,
    showId: show_id,
    senderId: typeof sender_id === 'string' ? sender_id : '',
    op,
  };
}

export function announcementChangesTopic(showId: string): string {
  return `show:${showId}:announcements`;
}

/** Returns an unsubscribe function. The status listener hears the current status at once. */
export function subscribeToLiveSignal(
  topic: string,
  event: string,
  listener: LiveSignalListener,
  statusListener?: LiveSignalStatusListener
): () => void {
  let entry = topics.get(topic);
  // An entry held only by the grace period that has since failed must not be reused.
  if (entry && entry.listeners.size === 0 && hasFailed(entry)) {
    release(topic, entry);
    entry = undefined;
  }
  if (!entry) {
    const created: TopicEntry = {
      channel: null,
      event,
      listeners: new Set(),
      statusListeners: new Set(),
    };
    entry = created;
    topics.set(topic, created);

    const wait = (backoff.get(topic)?.until ?? 0) - Date.now();
    if (wait > 0) scheduleRejoin(topic, created, wait);
    else joinTopic(topic, event, created);
  }

  const subscribed = entry;
  if (subscribed.teardown) {
    clearTimeout(subscribed.teardown);
    subscribed.teardown = undefined;
  }
  subscribed.listeners.add(listener);
  if (statusListener) {
    subscribed.statusListeners.add(statusListener);
    if (subscribed.status) statusListener(subscribed.status);
  }

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    subscribed.listeners.delete(listener);
    if (statusListener) subscribed.statusListeners.delete(statusListener);
    if (subscribed.listeners.size > 0) return;
    if (hasFailed(subscribed)) {
      release(topic, subscribed);
      return;
    }
    if (subscribed.teardown) clearTimeout(subscribed.teardown);
    subscribed.teardown = setTimeout(() => {
      subscribed.teardown = undefined;
      if (subscribed.listeners.size > 0) return;
      release(topic, subscribed);
    }, LIVE_SIGNAL_LEAVE_GRACE_MS);
  };
}

/** How often a topic with no channel yet looks for an open socket. */
const SOCKET_POLL_MS = 250;
/** Listeners are told the topic is not live after waiting this long, the usual join timeout. */
const SOCKET_WAIT_REPORT_MS = 10_000;

/**
 * Asks for a socket and tries again. A join asked for with no socket is held by the client and sent
 * on open beside its own rejoin, and one asked for while the client is closing is never retried.
 */
function waitForSocket(topic: string, created: TopicEntry): void {
  supabase.realtime.connect();
  created.awaitingSocket = true;
  created.waitingSince ??= Date.now();
  if (!created.status && Date.now() - created.waitingSince >= SOCKET_WAIT_REPORT_MS) {
    created.status = 'TIMED_OUT';
    for (const current of created.statusListeners) current('TIMED_OUT');
  }
  scheduleRejoin(topic, created, SOCKET_POLL_MS);
}

/** Joins the topic's private channel once the session JWT is set; a failure schedules a re-join. */
function joinTopic(topic: string, event: string, created: TopicEntry): void {
  const fail = (denied: boolean) => {
    if (topics.get(topic) !== created || created.closed || created.retry) return;
    const channel = created.channel;
    created.channel = null;
    if (channel) void supabase.removeChannel(channel);
    // Nobody is listening (grace period): the entry is dropped when it ends, never rejoined.
    if (created.listeners.size === 0) return;
    const failures = (backoff.get(topic)?.failures ?? 0) + 1;
    const delay = liveSignalRetryDelayMs(failures, denied);
    const now = Date.now();
    for (const [other, record] of backoff) {
      if (record.until < now && !topics.has(other)) backoff.delete(other);
    }
    backoff.set(topic, { failures, until: now + delay });
    scheduleRejoin(topic, created, delay);
  };
  if (!supabase.realtime.isConnected()) return waitForSocket(topic, created);
  // A private Broadcast channel must not join before setAuth supplies the session JWT.
  void supabase.realtime
    .setAuth()
    .then(async () => {
      if (topics.get(topic) !== created || created.closed) return;
      // realtime-js `channel(topic)` returns a still-registered channel with that topic, and
      // adding a callback to a joined channel throws. A quick leave-and-return can meet one.
      const stale = supabase.getChannels().find(c => c.topic === `realtime:${topic}`);
      if (stale) await supabase.removeChannel(stale);
      if (topics.get(topic) !== created || created.closed) return;
      if (!supabase.realtime.isConnected()) return waitForSocket(topic, created);
      created.awaitingSocket = false;
      created.waitingSince = undefined;
      const channel = supabase.channel(topic, { config: { private: true } });
      created.channel = channel;
      channel
        .on('broadcast', { event }, message => {
          for (const current of created.listeners) current(message.payload);
        })
        .subscribe((status, error) => {
          if (created.channel !== channel) return;
          const next = status as LiveSignalStatus;
          const errored = next === 'CHANNEL_ERROR' || next === 'TIMED_OUT';
          created.status = next;
          // Kept as it is: the realtime client rejoins it once when the socket opens.
          created.awaitingSocket = errored && socketLost(error);
          if (next === 'SUBSCRIBED') {
            backoff.delete(topic);
          }
          for (const current of created.statusListeners) current(next);
          if (errored && !created.awaitingSocket) fail(isDenied(error));
        });
    })
    .catch(() => {
      // Auth failing (offline) is a failed join like any other: record it, tell listeners, back off.
      if (topics.get(topic) !== created || created.closed) return;
      created.status = 'CHANNEL_ERROR';
      for (const current of created.statusListeners) current('CHANNEL_ERROR');
      fail(false);
    });
}

/** Re-joins after `delay`; with nobody listening by then the entry is dropped instead. */
function scheduleRejoin(topic: string, created: TopicEntry, delay: number): void {
  created.retry = setTimeout(() => {
    created.retry = undefined;
    if (topics.get(topic) !== created || created.closed) return;
    if (created.listeners.size === 0) {
      release(topic, created);
      return;
    }
    joinTopic(topic, created.event, created);
  }, delay);
}

function release(topic: string, entry: TopicEntry): void {
  if (entry.closed) return;
  if (entry.teardown) clearTimeout(entry.teardown);
  entry.teardown = undefined;
  if (entry.retry) clearTimeout(entry.retry);
  entry.retry = undefined;
  entry.closed = true;
  if (topics.get(topic) === entry) topics.delete(topic);
  if (entry.channel) void supabase.removeChannel(entry.channel);
}

/** Parses `{ id: string }` payloads; null for anything else. */
export function parseIdSignal(payload: unknown): { id: string; op: string } | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const { id, op } = payload as Record<string, unknown>;
  if (typeof id !== 'string' || id.length === 0) return null;
  return { id, op: typeof op === 'string' ? op : 'UPDATE' };
}
