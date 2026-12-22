/**
 * The announcement store's live subscription: which shows it listens to and when it reads them.
 *
 * MYK9-3330: all shows due for a read share one request. A show is read after its signal topic has
 * joined (or failed to, or JOIN_WAIT_MS passed), so the usual start costs one read with no gap
 * between it and the first signal. A join that lands after its read, or a rejoin, reads again.
 * A failed read is retried; an unchanged show keeps its channel and is not re-read.
 */
import {
  ANNOUNCEMENT_CHANGE_EVENT,
  announcementChangesTopic,
  parseIdSignal,
  subscribeToLiveSignal,
  type LiveSignalStatus,
} from '@/features/show-live-sync/liveSignalChannel';
import { getAnnouncementsByShows } from '@/services/database/announcements';
import { useToastStore } from '@/store/toastStore';
import { logger } from '@/services/LoggingService';
import type { ShowAnnouncement } from '@/types/announcement-types';

/** Longest a new show waits for its topic to join before it is read anyway. */
export const JOIN_WAIT_MS = 1_500;
/** Reads asked for within this window go out together. */
export const BATCH_WINDOW_MS = 50;
/** Each device waits a random part of this before catching up after a reconnect (MYK9-3340). */
export const REJOIN_JITTER_MS = 5_000;
export const RETRY_BASE_MS = 2_000;
export const RETRY_MAX_MS = 60_000;

/** Who the announcements were read for. */
export interface AnnouncementPrincipal {
  userId: string | null;
  /** Signature of the roles and scopes; null while they are not loaded. */
  access: string | null;
}

interface SyncState {
  announcements: ShowAnnouncement[];
  unreadCount: number;
  isLoading: boolean;
  error: string | null;
  currentShowIds: string[];
}

interface Member {
  stop: () => void;
  /** Not yet read: still waiting for the topic to report. */
  waiting: boolean;
  joined: boolean;
  down: boolean;
  /** A read has succeeded, so later rows are news. */
  loaded: boolean;
  /** Newest read issued for this show; an older answer is dropped. */
  ticket: number;
}

export function computeUnreadCount(announcements: ShowAnnouncement[]): number {
  return announcements.filter(a => !a.is_read).length;
}

function newestFirst(announcements: ShowAnnouncement[]): ShowAnnouncement[] {
  return announcements.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

function toast(announcement: ShowAnnouncement): void {
  // Trigger toast for high/urgent announcements (per spec: realtime flow step 4)
  if (announcement.priority !== 'high' && announcement.priority !== 'urgent') return;
  useToastStore.getState().addToast({
    id: `ann-${announcement.id}`,
    type: 'announcement',
    title: announcement.title,
    body: announcement.content,
    priority: announcement.priority,
    // When it was posted, not when this device read it (MYK9-3293).
    timestamp: Math.min(Date.parse(announcement.created_at) || Date.now(), Date.now()),
  });
}

export function createAnnouncementSync(
  set: (partial: Partial<SyncState>) => void,
  get: () => SyncState
) {
  const members = new Map<string, Member>();
  /** Ids a live signal named: news even when the show's first read is what brings them. */
  const signalled = new Set<string>();
  const due = new Set<string>();
  const rejoined = new Set<string>();
  const failed = new Set<string>();
  let principal: AnnouncementPrincipal = { userId: null, access: null };
  let batchTimer: ReturnType<typeof setTimeout> | undefined;
  let joinTimer: ReturnType<typeof setTimeout> | undefined;
  let rejoinTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  /** True while channels are being added: a topic may answer before the rest are members. */
  let adding = false;

  /** Rows kept from an earlier read can have expired since; no request is needed to drop them. */
  const setAnnouncements = (rows: ShowAnnouncement[]) => {
    const now = Date.now();
    const announcements = rows.filter(a => !a.expires_at || Date.parse(a.expires_at) > now);
    set({ announcements, unreadCount: computeUnreadCount(announcements) });
  };

  /** A show is loading until one of its reads has answered, either way. */
  const isLoading = () => [...members].some(([id, m]) => !m.loaded && !failed.has(id));

  const request = (showIds: Iterable<string>) => {
    for (const showId of showIds) if (members.has(showId)) due.add(showId);
    if (due.size > 0) batchTimer ??= setTimeout(() => void read(), BATCH_WINDOW_MS);
  };

  /** New shows are read together, once every one of them has heard from its topic. */
  const releaseWaiting = (force: boolean) => {
    const waiting = [...members].filter(([, member]) => member.waiting);
    if (adding || waiting.length === 0) return;
    if (!force && waiting.some(([, m]) => !m.joined && !m.down)) return;
    clearTimeout(joinTimer);
    joinTimer = undefined;
    for (const [, member] of waiting) member.waiting = false;
    request(waiting.map(([showId]) => showId));
  };

  async function read(): Promise<void> {
    batchTimer = undefined;
    const batch = [...due].flatMap(showId => {
      const member = members.get(showId);
      if (!member) return [];
      member.ticket += 1;
      return [{ showId, member, ticket: member.ticket }];
    });
    due.clear();
    if (batch.length === 0) return;
    // Only the newest read of a show that is still subscribed may apply.
    const newest = () =>
      batch.filter(b => members.get(b.showId) === b.member && b.member.ticket === b.ticket);

    try {
      const fresh = await getAnnouncementsByShows(batch.map(b => b.showId));
      const applied = newest();
      if (applied.length === 0) return;
      const shows = new Map(applied.map(b => [b.showId, b.member]));
      const current = get().announcements;
      const known = new Set(current.map(a => a.id));
      const readLocally = new Set(current.filter(a => a.is_read).map(a => a.id));
      const rows = fresh
        .filter(a => shows.has(a.show_id))
        .map(a => (readLocally.has(a.id) ? { ...a, is_read: true } : a));
      setAnnouncements(newestFirst([...current.filter(a => !shows.has(a.show_id)), ...rows]));
      for (const row of rows) {
        const isNews = shows.get(row.show_id)?.loaded || signalled.has(row.id);
        if (isNews && !known.has(row.id) && !row.is_read) toast(row);
        signalled.delete(row.id);
      }
      for (const [showId, member] of shows) {
        member.loaded = true;
        failed.delete(showId);
      }
      if (failed.size === 0) failures = 0;
      set({ isLoading: isLoading(), error: failed.size === 0 ? null : get().error });
    } catch (err) {
      const lost = newest();
      if (lost.length === 0) return;
      logger.error('Failed to read announcements:', 'announcements', { data: err });
      for (const { showId } of lost) failed.add(showId);
      set({
        error: err instanceof Error ? err.message : 'Failed to load announcements',
        isLoading: isLoading(),
      });
      if (retryTimer !== undefined) return;
      const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** failures);
      failures += 1;
      retryTimer = setTimeout(
        () => {
          retryTimer = undefined;
          request(failed);
        },
        Math.round(delay * (0.8 + 0.4 * Math.random()))
      );
    }
  }

  const onStatus = (showId: string, member: Member, status: LiveSignalStatus) => {
    if (members.get(showId) !== member) return;
    const wasDown = member.down;
    const wasJoined = member.joined;
    member.down = status !== 'SUBSCRIBED';
    if (status === 'SUBSCRIBED') {
      member.joined = true;
      // A read already issued may predate this join, and signals sent meanwhile are lost.
      if (!member.waiting && member.ticket > 0) {
        if (wasDown || wasJoined) {
          rejoined.add(showId);
          rejoinTimer ??= setTimeout(() => {
            rejoinTimer = undefined;
            request(rejoined);
            rejoined.clear();
          }, Math.random() * REJOIN_JITTER_MS);
        } else {
          request([showId]);
        }
      }
    }
    if (member.waiting) releaseWaiting(false);
  };

  const join = (showId: string) => {
    const member: Member = {
      stop: () => undefined,
      waiting: true,
      joined: false,
      down: false,
      loaded: false,
      ticket: 0,
    };
    members.set(showId, member);
    member.stop = subscribeToLiveSignal(
      announcementChangesTopic(showId),
      ANNOUNCEMENT_CHANGE_EVENT,
      payload => {
        if (members.get(showId) !== member) return;
        const signal = parseIdSignal(payload);
        if (signal?.op === 'INSERT') signalled.add(signal.id);
        // A show still waiting has not been read yet; that read covers this signal.
        if (!member.waiting) request([showId]);
      },
      status => onStatus(showId, member, status)
    );
  };

  const reset = () => {
    for (const member of members.values()) member.stop();
    members.clear();
    signalled.clear();
    due.clear();
    rejoined.clear();
    failed.clear();
    for (const timer of [batchTimer, joinTimer, rejoinTimer, retryTimer]) clearTimeout(timer);
    batchTimer = joinTimer = rejoinTimer = retryTimer = undefined;
    failures = 0;
  };

  const unsubscribe = () => {
    reset();
    principal = { userId: null, access: null };
    set({ currentShowIds: [], isLoading: false, error: null });
    setAnnouncements([]);
  };

  const subscribe = (showIds: string[], next: AnnouncementPrincipal): void => {
    // Another account starts from nothing: no row, channel or in-flight read carries over.
    if (next.userId !== principal.userId) unsubscribe();
    // Changed roles may change what may be seen. Roles merely finishing loading do not.
    const accessChanged =
      principal.access !== null && next.access !== null && next.access !== principal.access;
    principal = { userId: next.userId, access: next.access ?? principal.access };

    const wanted = new Set(showIds);
    let removed = false;
    for (const [showId, member] of members) {
      if (wanted.has(showId)) continue;
      member.stop();
      members.delete(showId);
      failed.delete(showId);
      removed = true;
    }
    if (accessChanged) request([...members].flatMap(([id, m]) => (m.waiting ? [] : [id])));
    const added = [...wanted].filter(showId => !members.has(showId));
    if (added.length === 0 && !removed) return;

    set({ currentShowIds: [...wanted] });
    setAnnouncements(get().announcements.filter(a => wanted.has(a.show_id)));
    if (added.length > 0) {
      clearTimeout(joinTimer);
      adding = true;
      for (const showId of added) join(showId);
      adding = false;
      joinTimer = setTimeout(() => {
        joinTimer = undefined;
        releaseWaiting(true);
      }, JOIN_WAIT_MS);
    }
    // A removed show takes its unfinished read and its failure with it.
    set({ isLoading: isLoading(), error: failed.size === 0 ? null : get().error });
    releaseWaiting(false);
  };

  return { subscribe, unsubscribe };
}
