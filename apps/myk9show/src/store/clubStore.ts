/**
 * Club Store - Offline-First State Management
 *
 * Uses @myk9/replication for offline-first data access with IndexedDB.
 * Syncs with Supabase when online.
 */

import { create } from 'zustand';
import { replicatedClubsTable, type ReplicatedClub } from '@/services/replication';
import type { Club } from '@/types/club-types';
import { logger } from '@/services/LoggingService';
import { DEFAULT_TIMEOUT_MS, withTimeout } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import {
  isNetworkClassAuthError,
  resolveGetSessionUser,
  resolveSessionUser,
} from '@/hooks/authSessionUser';

export type ClubReadinessStatus = 'loading' | 'fresh' | 'offline' | 'unavailable';

export interface ClubReadinessResult {
  status: ClubReadinessStatus;
  clubs: Club[];
}

/**
 * The clubs replica keeps rows per account (MYK9-2168), but this store holds a
 * copy of them in memory, and so do its freshness flag and its in-flight sync.
 * Each account change starts a new epoch: the list is emptied before any render
 * can show it to the new account, a read or sync started in an older epoch
 * publishes nothing, and "fresh" only ever means fresh for the current epoch.
 */
let clubAccountEpoch = 0;
/** The account the current epoch belongs to; undefined until auth first answers. */
let clubAccountId: string | null | undefined;
let clubFreshEpoch: number | null = null;
let clubSyncInFlight: { epoch: number; promise: Promise<{ success: boolean }> } | null = null;

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine;
}

/**
 * Convert ReplicatedClub to app Club type
 */
export function replicatedToClub(rc: ReplicatedClub): Club {
  // Parse address if it's a combined string
  const addressParts = rc.address?.split(', ') || [];

  return {
    id: rc.id,
    name: rc.name,
    email: rc.email || '',
    phone: rc.phone || '',
    website: rc.website,
    description: rc.description || '',
    logo: rc.logoUrl || '',
    coverImage: rc.coverImageUrl || '',
    accentColor: rc.accentColor || '',
    address: {
      street: addressParts[0] || '',
      city: rc.city || addressParts[1] || '',
      state: rc.state || addressParts[2]?.split(' ')[0] || '',
      zipCode: rc.zipCode || addressParts[2]?.split(' ')[1] || '',
      country: addressParts[3] || 'US',
    },
    upcomingShows: [],
    pastShows: [],
    // MYK9-572: keep UNDEFINED (field absent — a pre-deploy cached row with
    // no authorizedAt at all) distinct from NULL (explicitly unauthorized).
    // Collapsing the two here made every cached club show an "Unauthorized"
    // badge to its own admins right after deploy / while offline, since
    // there was no way to tell "never synced this field" from "revoked".
    authorizedAt: rc.authorizedAt,
    _syncStatus: rc._syncStatus,
    _version: rc._version,
    _lastModified: rc._lastModified,
    _lastModifiedBy: rc._lastModifiedBy,
    _localOnly: rc._localOnly,
  };
}

/**
 * Convert app Club type to ReplicatedClub
 */
export function clubToReplicated(club: Club): ReplicatedClub {
  const fullAddress = `${club.address.street}, ${club.address.city}, ${club.address.state} ${club.address.zipCode}, ${club.address.country}`;

  return {
    id: club.id,
    name: club.name,
    email: club.email,
    phone: club.phone,
    website: club.website,
    description: club.description,
    logoUrl: club.logo,
    coverImageUrl: club.coverImage || undefined,
    accentColor: club.accentColor || undefined,
    address: fullAddress,
    city: club.address.city,
    state: club.address.state,
    zipCode: club.address.zipCode,
    // MYK9-572: round-trip, not editable here — clubToReplicated feeds a
    // FULL object into ReplicatedClubsTable.updateClub's `{...current,
    // ...updates}` merge, so omitting this would overwrite a cached
    // authorizedAt with undefined on every unrelated club edit (name, logo,
    // ...). The RPC (set_club_authorization) is the only real write path;
    // this is purely preservation.
    authorizedAt: club.authorizedAt,
    _syncStatus: club._syncStatus,
    _version: club._version,
    _lastModified: club._lastModified,
    _lastModifiedBy: club._lastModifiedBy,
    _localOnly: club._localOnly,
  };
}

export interface ClubStoreState {
  clubs: Club[];
  selectedClubId: string;
  /**
   * The auth user who chose selectedClubId. This store is a singleton and is
   * not reset on sign-out, so consumers must ignore a selection made by a
   * different user rather than silently inheriting it (MYK9-138).
   */
  selectedClubUserId: string | null;
  isLoading: boolean;
  isSyncing: boolean;
  error: string | null;
  clubReadiness: ClubReadinessStatus;

  // Actions
  /** Resolves true when it published this account's clubs, false otherwise. */
  loadClubs: () => Promise<boolean>;
  syncClubs: () => Promise<void>;
  ensureClubsReady: (options?: {
    requestedClubId?: string | undefined;
    force?: boolean;
  }) => Promise<ClubReadinessResult>;
  selectClub: (id: string, userId?: string | null) => void;
  addClub: (club: Club) => Promise<string | undefined>;
  updateClub: (club: Club) => Promise<void>;

  // Subscription management
  _unsubscribe: (() => void) | null;
  subscribeToChanges: () => () => void;
  initializeSubscription: () => void;
  cleanup: () => void;
}

export const useClubStore = create<ClubStoreState>()((set, get) => ({
  clubs: [],
  selectedClubId: '',
  selectedClubUserId: null,
  isLoading: false,
  isSyncing: false,
  error: null,
  clubReadiness: 'loading',
  _unsubscribe: null,

  /**
   * Load clubs from local IndexedDB cache
   * This is instant and works offline
   */
  loadClubs: async () => {
    // Only show loading spinner on initial load, not on background refreshes
    const hasExistingData = get().clubs.length > 0;
    if (!hasExistingData) {
      set({ isLoading: true, error: null });
    }

    const epoch = clubAccountEpoch;
    try {
      // Read for the account this store shows clubs to, named explicitly: the
      // replica's own notion of "signed in" follows the device-wide persisted
      // session, which another tab can move first (MYK9-2168, Codex round 3).
      const account = await resolveClubViewer();
      const replicatedClubs =
        account === null ? [] : await replicatedClubsTable.getAllClubs(account);
      // Read for an account that has since signed out: publish nothing.
      if (epoch !== clubAccountEpoch) return false;
      const clubs = replicatedClubs.map(replicatedToClub);

      set({
        clubs,
        isLoading: false,
        error: null,
      });
      return true;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to load clubs';
      logger.error('Failed to load clubs', 'clubs', {}, error as Error);
      set({ error: errorMessage, isLoading: false });
      // A list that could not be read is not fresh, whatever an earlier read said.
      if (epoch === clubAccountEpoch && clubFreshEpoch === epoch) clubFreshEpoch = null;
      return false;
    }
  },

  /**
   * Sync clubs with Supabase server
   * Call this when online to fetch latest data
   */
  syncClubs: async () => {
    set({ isSyncing: true });

    try {
      // Sync with server (no license key needed for clubs)
      const result = await replicatedClubsTable.sync();

      if (result.success) {
        // Reload from local cache after sync
        await get().loadClubs();
      } else {
        logger.error('Sync failed', 'clubs', { error: result.error });
        set({ error: result.error || 'Clubs could not be updated' });
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Clubs could not be updated';
      logger.error('Sync error', 'clubs', {}, error as Error);
      set({ error: errorMessage });
    } finally {
      set({ isSyncing: false });
    }
  },

  /**
   * Make the narrow public club replica ready for a route or club-admin
   * context. The remote operation remains in flight after a caller-visible
   * timeout so concurrent callers cannot create duplicate sync work.
   */
  ensureClubsReady: async ({ requestedClubId, force = false } = {}) => {
    // Only announce 'loading' when there is nothing usable to show yet.
    //
    // Consumers conditionally MOUNT on this readiness — useValidatedClubContext
    // returns { status: 'loading' } (so clubId is undefined) whenever it is
    // 'loading', and ClubPaymentsPage renders <ClubPaymentsCard> only when
    // clubId is set. Flipping a ready store back to 'loading' therefore unmounts
    // that subtree and destroys its local state.
    //
    // This is a shared action: UnifiedAppLayout, useBrowseClubsData and
    // ClubDetailPage all call it. Any of them firing while a treasurer is part
    // way through the payment-setup checklist unmounted the card and reset
    // showChecklist to false, which presents as "the button did nothing"
    // (QA-CLUB-PAYMENTS-041). The `await` below guarantees React renders the dip,
    // and the fast path at `clubFreshEpoch` returns 'fresh' immediately after
    // — so the flap happened even when no work was needed.
    //
    // Mirrors what loadClubs already does with `isLoading`: a background refresh
    // does not get a spinner when cached data is on screen.
    const currentReadiness = get().clubReadiness;
    const hasUsableData =
      (currentReadiness === 'fresh' || currentReadiness === 'offline') && get().clubs.length > 0;
    if (!hasUsableData) {
      set({ clubReadiness: 'loading' });
    }
    // MYK9-2104: every path below must END in a settled status. 'loading' is set
    // above with no timer behind it, so a local read that never returns (a
    // blocked IndexedDB) or a sync call that throws before a promise exists
    // used to strand every club-context page on "Checking your club access".
    let readSucceeded: boolean;
    try {
      readSucceeded = await withTimeout(get().loadClubs(), DEFAULT_TIMEOUT_MS, 'Saved club read');
    } catch {
      logger.warn('Saved club read unavailable', 'clubs');
      set({ clubReadiness: 'unavailable' });
      return { status: 'unavailable', clubs: get().clubs };
    }

    const cachedClubs = get().clubs;
    // Known signed out: a signed-out reader sees no rows, and a sync with no
    // account is refused, so settle here instead of logging a failed refresh.
    if (clubAccountId === null) {
      set({ clubs: [], clubReadiness: 'unavailable' });
      return { status: 'unavailable', clubs: [] };
    }
    if (!isOnline()) {
      const status = cachedClubs.length > 0 ? 'offline' : 'unavailable';
      set({ clubReadiness: status });
      return { status, clubs: cachedClubs };
    }

    const requestedClubIsMissing =
      requestedClubId !== undefined && !cachedClubs.some(club => club.id === requestedClubId);
    const epoch = clubAccountEpoch;
    // Fresh only on this epoch's good read: a failed read just now falls through
    // to a refresh rather than reporting an unread list as current.
    if (!force && readSucceeded && clubFreshEpoch === epoch && !requestedClubIsMissing) {
      set({ clubReadiness: 'fresh' });
      return { status: 'fresh', clubs: cachedClubs };
    }

    // A sync started for an earlier account writes rows only that account can
    // read; this account starts its own.
    if (clubSyncInFlight?.epoch !== epoch) {
      // Promise.resolve().then wraps a synchronous throw from sync() as a
      // rejection, so the .catch below always settles the session.
      const inFlight = {
        epoch,
        promise: Promise.resolve()
          .then(() => replicatedClubsTable.sync())
          .then(async result => {
            if (result.success) {
              // Fresh only once this account's clubs are actually on screen: a
              // failed local read after a good download is not a usable list.
              const published = await get().loadClubs();
              if (!published) {
                logger.warn('Club data reload failed after refresh', 'clubs');
                return { success: false };
              }
              if (epoch === clubAccountEpoch) clubFreshEpoch = epoch;
            } else {
              if (clubFreshEpoch === epoch) clubFreshEpoch = null;
              logger.warn('Club data refresh failed', 'clubs');
            }
            return { success: result.success };
          })
          .catch(() => {
            if (clubFreshEpoch === epoch) clubFreshEpoch = null;
            logger.warn('Club data refresh failed', 'clubs');
            return { success: false };
          })
          .finally(() => {
            if (clubSyncInFlight === inFlight) clubSyncInFlight = null;
          }),
      };
      clubSyncInFlight = inFlight;
    }
    const syncForThisAccount = clubSyncInFlight.promise;

    try {
      const result = await withTimeout(syncForThisAccount, DEFAULT_TIMEOUT_MS, 'Club data refresh');
      const clubs = get().clubs;
      if (epoch !== clubAccountEpoch) {
        // The account changed while this waited: its answer is not the new
        // account's, so this caller waits for the new account's own refresh.
        return get().ensureClubsReady({ requestedClubId, force });
      }
      if (result.success) {
        set({ clubReadiness: 'fresh' });
        return { status: 'fresh', clubs };
      }
      set({ clubReadiness: 'unavailable' });
      return { status: 'unavailable', clubs };
    } catch {
      if (epoch !== clubAccountEpoch) return get().ensureClubsReady({ requestedClubId, force });
      // Keep cached clubs visible, but do not let stale cache validate a
      // club-admin scope after a failed freshness check.
      const clubs = get().clubs;
      logger.warn('Club data refresh unavailable', 'clubs', {
        hasCachedClubs: clubs.length > 0,
      });
      set({ clubReadiness: 'unavailable' });
      return { status: 'unavailable', clubs };
    }
  },

  selectClub: (id: string, userId: string | null = null) =>
    set({ selectedClubId: id, selectedClubUserId: userId }),

  /**
   * Add a new club (saves to local cache, queued for sync)
   */
  addClub: async (club: Club): Promise<string | undefined> => {
    try {
      const replicated = clubToReplicated(club);
      const created = await replicatedClubsTable.createClub(replicated);

      // Reload from cache
      await get().loadClubs();
      return created.id;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to add club';
      logger.error('Failed to add club', 'clubs', {}, error as Error);
      set({ error: errorMessage });
      return undefined;
    }
  },

  /**
   * Update an existing club (saves to local cache, queued for sync)
   */
  updateClub: async (club: Club) => {
    try {
      const replicated = clubToReplicated(club);
      await replicatedClubsTable.updateClub(club.id, replicated);

      // Reload from cache
      await get().loadClubs();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to update club';
      logger.error('Failed to update club', 'clubs', {}, error as Error);
      set({ error: errorMessage });
      // Callers confirm a save on resolve and report a failure on reject; a
      // swallowed failure made the edit panel close and announce a save that
      // never happened.
      throw error;
    }
  },

  /**
   * Subscribe to real-time changes from the replicated table
   * Returns unsubscribe function
   */
  // A change notice re-reads through loadClubs, whose epoch fence drops a read
  // that straddles an account change; the rows a notice carries were read for
  // whichever account was signed in when it was raised.
  subscribeToChanges: () => {
    return replicatedClubsTable.subscribe(() => {
      void get().loadClubs();
    });
  },

  initializeSubscription: () => {
    if (get()._unsubscribe) return;

    const unsubscribe = get().subscribeToChanges();

    set({ _unsubscribe: unsubscribe });
    get().loadClubs();
  },

  cleanup: () => {
    const unsubscribe = get()._unsubscribe;
    if (unsubscribe) {
      unsubscribe();
      set({ _unsubscribe: null });
    }
  },
}));

/**
 * Whom this store shows clubs to: the account its auth notifications last named,
 * or, before the first one arrives, the session as AuthContext reads it at boot
 * (only SIGNED_OUT ends a session, MYK9-1992). Null is signed out or unresolved:
 * no clubs are shown for it.
 */
async function resolveClubViewer(): Promise<string | null> {
  if (clubAccountId !== undefined) return clubAccountId;
  // The same boot identity useAuth renders (MYK9-1992): a network-class failure
  // keeps the persisted user, a definitive auth error is nobody.
  try {
    const { data, error } = await supabase.auth.getSession();
    return resolveGetSessionUser(data.session, error)?.id ?? null;
  } catch (error) {
    return isNetworkClassAuthError(error)
      ? (resolveSessionUser('GET_SESSION', null)?.id ?? null)
      : null;
  }
}

/**
 * A new signed-in account (or none). Runs synchronously inside Supabase's auth
 * notification, before React renders the new identity, so no render hands the
 * previous account's clubs to the next one (MYK9-2168).
 */
export function handleClubAccountChange(userId: string | null): void {
  // The first notification starts an epoch too: a read begun at boot, before
  // anyone was named, publishes nothing once the viewer is known (Codex round 4).
  if (clubAccountId !== undefined && clubAccountId === userId) return;
  clubAccountId = userId;
  clubAccountEpoch += 1;
  clubFreshEpoch = null;
  // Every sign-in downloads the whole list, the first notification of a page load
  // included (an OAuth return is a fresh page): what an account may see can change
  // while it is away, and a membership grant moves no updated_at. Clubs are a small
  // table, so one full read per sign-in is cheaper than tracking who was here last.
  if (userId !== null) replicatedClubsTable.requestFullSync();
  if (userId === null) {
    // Signed out: nobody's clubs to show and no account to sync for.
    useClubStore.setState({ clubs: [], clubReadiness: 'unavailable', error: null });
    return;
  }
  useClubStore.setState({ clubs: [], clubReadiness: 'loading', error: null });
  // Deferred: the refresh reads the session, and a Supabase call made inside an
  // auth notification can wait on the lock that notification holds.
  setTimeout(() => void useClubStore.getState().ensureClubsReady(), 0);
}

// The same identity AuthContext renders: only SIGNED_OUT ends a session, and a
// null session on any other event (an offline refresh) keeps the persisted user
// (MYK9-1992), so an offline token refresh never empties the list. Optional
// chaining: a test that mocks the client without auth events loads this module.
supabase.auth?.onAuthStateChange?.((event, session) => {
  handleClubAccountChange(resolveSessionUser(event, session)?.id ?? null);
});

/**
 * Reset the session marker between isolated tests and browser sessions.
 * `viewer` starts the store as if auth had already named that account (or
 * signed-out `null`); omitted, no notification has arrived yet.
 */
export function resetClubReadinessForTests(viewer?: string | null): void {
  clubAccountEpoch += 1;
  clubAccountId = viewer;
  clubFreshEpoch = null;
  clubSyncInFlight = null;
  useClubStore.setState({ clubReadiness: 'loading' });
}
