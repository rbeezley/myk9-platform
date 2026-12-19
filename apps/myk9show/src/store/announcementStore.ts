import { create, type StoreApi } from 'zustand';
import {
  ANNOUNCEMENT_CHANGE_EVENT,
  announcementChangesTopic,
  subscribeToLiveSignal,
  type LiveSignalStatus,
} from '@/features/show-live-sync/liveSignalChannel';
import type {
  ShowAnnouncement,
  CreateAnnouncementInput,
  UpdateAnnouncementInput,
  AnnouncementAuthorRole,
} from '@/types/announcement-types';
import {
  getAnnouncementsByShow,
  createAnnouncement as createAnnouncementQuery,
  updateAnnouncement as updateAnnouncementQuery,
  deleteAnnouncement as deleteAnnouncementQuery,
  markAnnouncementRead,
  markAllAnnouncementsRead,
} from '@/services/database/announcements';
import { useToastStore } from '@/store/toastStore';
import { logger } from '@/services/LoggingService';

interface AnnouncementState {
  announcements: ShowAnnouncement[];
  unreadCount: number;
  isLoading: boolean;
  error: string | null;
  currentShowIds: string[];
  /**
   * The show the ringside surface has admitted this device to (MYK9-3191). Set only by
   * `AtShowAnnouncementSubscription`, which the access gate mounts only for admitted visitors;
   * `useAnnouncementSubscription` folds it into the one full-set subscription it owns.
   */
  ringsideShowId: string | null;
  setRingsideShowId: (showId: string | null) => void;
  /** Unsubscribe functions for the per-show announcement signal topics. */
  channels: Array<() => void>;

  subscribe: (showIds: string[]) => Promise<void>;
  unsubscribe: () => void;
  /** Re-reads one show's announcements after a live signal, toasting new high/urgent ones. */
  refreshShowAnnouncements: (showId: string) => Promise<void>;
  createAnnouncement: (
    input: CreateAnnouncementInput,
    authorId: string,
    authorRole: AnnouncementAuthorRole,
    authorName: string
  ) => Promise<ShowAnnouncement>;
  updateAnnouncement: (id: string, updates: UpdateAnnouncementInput) => Promise<void>;
  deleteAnnouncement: (id: string) => Promise<void>;
  markRead: (id: string, userId: string) => Promise<void>;
  markAllRead: (userId: string) => Promise<void>;
}

function computeUnreadCount(announcements: ShowAnnouncement[]): number {
  return announcements.filter(a => !a.is_read).length;
}

/** Newest in-flight re-read per show; see refreshShowAnnouncements. */
const refreshTickets = new Map<string, number>();

/**
 * Subscribe/unsubscribe with one owner per attempt, the shape the message store uses: every
 * subscribe and unsubscribe bumps `generation`, and an attempt that is no longer current
 * registers nothing and writes no state, so a superseded read can neither leak listeners nor
 * leave the store loading.
 */
function createAnnouncementSubscriptions(
  set: StoreApi<AnnouncementState>['setState'],
  get: StoreApi<AnnouncementState>['getState']
): Pick<AnnouncementState, 'subscribe' | 'unsubscribe'> {
  let generation = 0;

  const unsubscribe = () => {
    generation += 1;
    for (const stop of get().channels) stop();
    set({ channels: [], currentShowIds: [], isLoading: false });
  };

  const subscribe = async (showIds: string[]): Promise<void> => {
    // Skip if already subscribed to the same shows
    const sorted = [...showIds].sort();
    const currentSorted = [...get().currentShowIds].sort();
    if (JSON.stringify(sorted) === JSON.stringify(currentSorted)) return;

    unsubscribe();
    const owner = generation;
    const isCurrent = () => owner === generation;

    if (showIds.length === 0) {
      recentSubscribeReads.clear();
      set({ announcements: [], unreadCount: 0 });
      return;
    }

    set({ isLoading: true, error: null, currentShowIds: showIds });

    try {
      const results = await Promise.all(showIds.map(readShowForSubscribe));
      if (!isCurrent()) return;
      const all = results
        .flat()
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

      set({ announcements: all, unreadCount: computeUnreadCount(all), isLoading: false });

      // One signal per announcement change; each re-reads that show through the normal path
      // (MYK9-3021: this moved off the database change feed, so a signal carries no row data).
      const channels = showIds.map(showId =>
        subscribeToLiveSignal(
          announcementChangesTopic(showId),
          ANNOUNCEMENT_CHANGE_EVENT,
          () => void get().refreshShowAnnouncements(showId),
          // Every join, first or after a reconnect, may follow missed signals (one can land
          // between the initial read and the join): read again once the topic is live.
          (status: LiveSignalStatus) => {
            if (status === 'SUBSCRIBED') void get().refreshShowAnnouncements(showId);
          }
        )
      );
      set({ channels });
    } catch (err) {
      if (!isCurrent()) return;
      logger.error('Failed to subscribe to announcements:', 'announcements', { data: err });
      set({
        error: err instanceof Error ? err.message : 'Failed to load announcements',
        isLoading: false,
      });
    }
  };

  return { subscribe, unsubscribe };
}

/**
 * MYK9-3243: the subscribed show set grows as the account's shows resolve (replica, then the
 * account-entries read), and each growth tore the subscription down and read every show again
 * a few milliseconds later. A subscribe reuses a show's read from the last few seconds; the
 * refreshes a live signal or a channel join triggers always read fresh.
 */
const SUBSCRIBE_READ_REUSE_MS = 5_000;
const recentSubscribeReads = new Map<string, { at: number; read: Promise<ShowAnnouncement[]> }>();

/** Drops the reads a subscribe could reuse (an account change, and tests, start from nothing). */
export function forgetRecentAnnouncementReads(): void {
  recentSubscribeReads.clear();
}

function readShowForSubscribe(showId: string): Promise<ShowAnnouncement[]> {
  const recent = recentSubscribeReads.get(showId);
  if (recent && Date.now() - recent.at < SUBSCRIBE_READ_REUSE_MS) return recent.read;
  const read = getAnnouncementsByShow(showId);
  recentSubscribeReads.set(showId, { at: Date.now(), read });
  // A failed read must not be served again.
  read.catch(() => {
    if (recentSubscribeReads.get(showId)?.read === read) recentSubscribeReads.delete(showId);
  });
  return read;
}

export const useAnnouncementStore = create<AnnouncementState>()((set, get) => ({
  announcements: [],
  unreadCount: 0,
  isLoading: false,
  error: null,
  currentShowIds: [],
  ringsideShowId: null,
  setRingsideShowId: showId => set({ ringsideShowId: showId }),
  channels: [],

  ...createAnnouncementSubscriptions(set, get),

  refreshShowAnnouncements: async showId => {
    if (!get().currentShowIds.includes(showId)) return;
    // Only the newest read for a show may apply; an older response arriving late is dropped.
    const ticket = (refreshTickets.get(showId) ?? 0) + 1;
    refreshTickets.set(showId, ticket);
    try {
      const fresh = await getAnnouncementsByShow(showId);
      if (refreshTickets.get(showId) !== ticket) return;
      if (!get().currentShowIds.includes(showId)) return;
      const known = new Map(get().announcements.map(a => [a.id, a]));
      const added = fresh.filter(a => !known.has(a.id));
      set(state => {
        const others = state.announcements.filter(a => a.show_id !== showId);
        const readLocally = new Set(
          state.announcements.filter(a => a.show_id === showId && a.is_read).map(a => a.id)
        );
        const merged = [
          ...others,
          ...fresh.map(a => (readLocally.has(a.id) ? { ...a, is_read: true } : a)),
        ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        return { announcements: merged, unreadCount: computeUnreadCount(merged) };
      });
      for (const ann of added) {
        // Trigger toast for high/urgent announcements (per spec: realtime flow step 4)
        if (!ann.is_read && (ann.priority === 'high' || ann.priority === 'urgent')) {
          useToastStore.getState().addToast({
            id: `ann-${ann.id}`,
            type: 'announcement',
            title: ann.title,
            body: ann.content,
            priority: ann.priority,
            timestamp: Date.now(),
          });
        }
      }
    } catch (err) {
      logger.error('Failed to refresh announcements:', 'announcements', { data: err });
    }
  },

  createAnnouncement: async (input, authorId, authorRole, authorName) => {
    recentSubscribeReads.clear();
    // Optimistic add
    const tempId = crypto.randomUUID();
    const optimistic: ShowAnnouncement = {
      id: tempId,
      show_id: input.show_id,
      author_id: authorId,
      author_role: authorRole,
      author_name: authorName,
      title: input.title,
      content: input.content,
      priority: input.priority,
      expires_at: input.expires_at ?? null,
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      is_read: true, // Author has already "read" their own
    };

    set(state => {
      const updated = [optimistic, ...state.announcements];
      return { announcements: updated, unreadCount: computeUnreadCount(updated) };
    });

    try {
      const created = await createAnnouncementQuery(input, authorId, authorRole, authorName);
      const createdAnnouncement = { ...created, is_read: true };
      // Replace optimistic with real data (realtime may also fire — dedup by replacing temp)
      set(state => {
        // A live re-read can land first: it drops the temp row or already holds the real one.
        const withoutTemp = state.announcements.filter(a => a.id !== tempId);
        const hasReal = withoutTemp.some(a => a.id === created.id);
        const hadTemp = withoutTemp.length !== state.announcements.length;
        // The temp row is gone when a re-read or a show switch dropped it; only restore the real
        // row while its show is still the subscribed one.
        const stillSubscribed = state.currentShowIds.includes(created.show_id);
        const updated = hasReal
          ? withoutTemp.map(a => (a.id === created.id ? { ...a, is_read: true } : a))
          : hadTemp
            ? state.announcements.map(a => (a.id === tempId ? createdAnnouncement : a))
            : stillSubscribed
              ? [createdAnnouncement, ...withoutTemp]
              : withoutTemp;
        return { announcements: updated, unreadCount: computeUnreadCount(updated) };
      });
      return createdAnnouncement;
    } catch (err) {
      // Rollback optimistic
      set(state => {
        const updated = state.announcements.filter(a => a.id !== tempId);
        return { announcements: updated, unreadCount: computeUnreadCount(updated) };
      });
      throw err;
    }
  },

  updateAnnouncement: async (id, updates) => {
    // Optimistic update
    const prev = get().announcements.find(a => a.id === id);
    if (!prev) return;

    set(state => ({
      announcements: state.announcements.map(a => (a.id === id ? { ...a, ...updates } : a)),
    }));

    try {
      await updateAnnouncementQuery(id, updates);
    } catch (err) {
      // Rollback
      set(state => ({
        announcements: state.announcements.map(a => (a.id === id ? prev : a)),
      }));
      throw err;
    }
  },

  deleteAnnouncement: async id => {
    recentSubscribeReads.clear();
    const prev = get().announcements;

    set(state => {
      const updated = state.announcements.filter(a => a.id !== id);
      return { announcements: updated, unreadCount: computeUnreadCount(updated) };
    });

    try {
      await deleteAnnouncementQuery(id);
    } catch (err) {
      set({ announcements: prev, unreadCount: computeUnreadCount(prev) });
      throw err;
    }
  },

  markRead: async (id, userId) => {
    recentSubscribeReads.clear();
    set(state => {
      const updated = state.announcements.map(a => (a.id === id ? { ...a, is_read: true } : a));
      return { announcements: updated, unreadCount: computeUnreadCount(updated) };
    });

    try {
      await markAnnouncementRead(id, userId);
    } catch (err) {
      logger.error('Failed to mark announcement read:', 'announcements', { data: err });
    }
  },

  markAllRead: async userId => {
    recentSubscribeReads.clear();
    const unreadIds = get()
      .announcements.filter(a => !a.is_read)
      .map(a => a.id);
    if (unreadIds.length === 0) return;

    set(state => ({
      announcements: state.announcements.map(a => ({ ...a, is_read: true })),
      unreadCount: 0,
    }));

    try {
      await markAllAnnouncementsRead(unreadIds, userId);
    } catch (err) {
      logger.error('Failed to mark all announcements read:', 'announcements', { data: err });
    }
  },
}));
