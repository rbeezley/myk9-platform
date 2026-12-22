import { create } from 'zustand';
import type {
  ShowAnnouncement,
  CreateAnnouncementInput,
  UpdateAnnouncementInput,
  AnnouncementAuthorRole,
} from '@/types/announcement-types';
import {
  createAnnouncement as createAnnouncementQuery,
  updateAnnouncement as updateAnnouncementQuery,
  deleteAnnouncement as deleteAnnouncementQuery,
  markAnnouncementRead,
  markAllAnnouncementsRead,
} from '@/services/database/announcements';
import {
  computeUnreadCount,
  createAnnouncementSync,
  type AnnouncementPrincipal,
} from '@/store/announcementSync';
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
  /** Listens to exactly these shows for this account; unchanged shows are left alone. */
  subscribe: (showIds: string[], principal: AnnouncementPrincipal) => void;
  /** Stops listening and forgets everything read. */
  unsubscribe: () => void;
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

export const useAnnouncementStore = create<AnnouncementState>()((set, get) => ({
  announcements: [],
  unreadCount: 0,
  isLoading: false,
  error: null,
  currentShowIds: [],
  ringsideShowId: null,
  setRingsideShowId: showId => set({ ringsideShowId: showId }),

  ...createAnnouncementSync(set, get),

  createAnnouncement: async (input, authorId, authorRole, authorName) => {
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
