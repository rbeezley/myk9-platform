/**
 * ReplicatedClubsTable - Offline-first club data replication for myK9Show
 *
 * Manages club/organization data with offline support using @myk9/replication.
 *
 * Conflict Resolution:
 * - Server-authoritative: Club configuration comes from server
 * - Local edits queue as mutations for later sync
 */

import {
  ReplicatedTable,
  syncReplicatedTable,
  parseUpdatedAtMs,
  REPLICATION_INCREMENTAL_BUFFER_MS,
  type RowRefetchAdapter,
  type SyncReplicatedTableAdapter,
  type SyncResult,
  type SyncOptions,
  SyncCacheWriter,
} from '@myk9/replication';
import { logger } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import { fetchKeysetPages } from './keysetPager';
import { POSTGREST_MAX_ROWS } from './postgrestMaxRows';
import { idScanEpoch, idScanKey, markIdScanCompleted, shouldRunIdScan } from './idScanCadence';
import { getSyncErrorMessage, isAbortSyncError } from './syncErrorUtils';

/**
 * Database row type for clubs table
 * Note: Using manual type because Supabase types file has incorrect table name ('club' vs 'clubs')
 */
interface ClubRow {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  zip_code: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  logo_url: string | null;
  description: string | null;
  license_key?: string | null;
  created_at: string | null;
  updated_at: string | null;
  deleted_at: string | null;
  deleted_by: string | null;
  // MYK9-572
  authorized_at: string | null;
  // Add other common fields returned by Supabase to avoid type mismatch
  [key: string]: string | null | undefined;
}

/**
 * App-level Club type with camelCase fields and sync metadata
 */
export interface ReplicatedClub {
  id: string;
  name: string;
  email: string;
  phone: string;
  website?: string | undefined;
  description?: string | undefined;
  logoUrl?: string | undefined;
  address?: string | undefined;
  city?: string | undefined;
  state?: string | undefined;
  zipCode?: string | undefined;
  coverImageUrl?: string | undefined;
  accentColor?: string | undefined;
  // Timestamps
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
  // MYK9-572: null = not yet authorized by a site admin. See the matching
  // field on the app-level Club type (club-types.ts) for the full contract —
  // set/cleared only by set_club_authorization(), never written by the
  // client.
  authorizedAt?: string | null | undefined;
  // Sync metadata
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _lastModifiedBy?: string | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

/**
 * Convert database row to app Club type
 */
export function rowToClub(row: ClubRow): ReplicatedClub {
  return {
    id: String(row.id),
    name: row.name,
    email: row.email ?? '',
    phone: row.phone ?? '',
    website: row.website ?? undefined,
    description: row.description ?? undefined,
    logoUrl: row.logo_url ?? undefined,
    address: row.address ?? undefined,
    city: row.city ?? undefined,
    state: row.state ?? undefined,
    zipCode: row.zip_code ?? undefined,
    coverImageUrl: row.cover_image_url ?? undefined,
    accentColor: row.accent_color ?? undefined,
    createdAt: row.created_at ?? undefined,
    updatedAt: row.updated_at ?? undefined,
    authorizedAt: row.authorized_at,
  };
}

export class ReplicatedClubsTable extends ReplicatedTable<ReplicatedClub> {
  /** Most recent mutation ID from a create/update operation */
  private _lastMutationId: string | null = null;
  // MYK9-572 round 2 (P1-1): set after reconcileVisibility prunes any row,
  // consumed by the NEXT sync() call to force a full re-fetch instead of an
  // incremental one. A visibility EXPANSION (a club becomes visible again —
  // the caller signs back in, or a site admin re-authorizes it) has no
  // tombstone-equivalent signal on the incremental path (`updated_at >
  // since`), so without this a pruned club would not come back until a
  // background full sync happened to run anyway (up to 24h later).
  private _forceFullSyncNext = false;
  constructor() {
    super('clubs', { logger });
  }

  /**
   * Rows are kept per signed-in account (MYK9-2168, using MYK9-1133): every
   * reader sees only its own account's rows, and a sync by an account that did
   * not stamp the replica downloads it in full. This replaces an in-memory
   * principal check a reload lost, and keeps one account's restricted clubs
   * (pending, member-only) away from the next account on a shared browser.
   */
  override usesAccountOwnedRows(): boolean {
    return true;
  }

  /**
   * Make the next sync a full download (MYK9-2168, Codex round 5). The clubs
   * store calls it on every change of signed-in account: a returning account
   * still owns the replica's stamp, but a membership granted while it was away
   * need not move the club's `updated_at`, so an incremental pass would miss it.
   */
  requestFullSync(): void {
    this._forceFullSyncNext = true;
  }

  /** Get the mutation ID from the last create/update operation */
  get lastMutationId(): string | null {
    return this._lastMutationId;
  }

  /**
   * Convert app-level Club to Supabase row format (snake_case).
   * Strips sync metadata fields. Clubs have no FK dependencies.
   */
  private toSupabaseRow(club: ReplicatedClub): Record<string, unknown> {
    return {
      id: club.id,
      name: club.name,
      email: club.email || null,
      phone: club.phone || null,
      website: club.website ?? null,
      description: club.description ?? null,
      logo_url: club.logoUrl ?? null,
      address: club.address ?? null,
      city: club.city ?? null,
      state: club.state ?? null,
      zip_code: club.zipCode ?? null,
      cover_image_url: club.coverImageUrl ?? null,
      accent_color: club.accentColor ?? null,
      updated_at: new Date().toISOString(),
    };
  }

  protected override rebuildUpdatePayload(club: ReplicatedClub): Record<string, unknown> {
    return this.toSupabaseRow(club);
  }

  /**
   * Sync clubs from Supabase.
   * Note: clubs have no license_key scope — all clubs are visible.
   */
  /**
   * Reads rows by id the way `sync` does, so a full-row UPDATE rejected for a
   * stale OCC token can re-fetch its row and rebase or surface (MYK9-771).
   */
  protected override getRowRefetchAdapter(): RowRefetchAdapter<ClubRow, ReplicatedClub> {
    return {
      fetchRowsById: async ids => {
        const { data, error } = await supabase
          .from('clubs')
          .select('*')
          .is('deleted_at', null)
          .in('id', ids);
        if (error) throw new Error(`Supabase query failed: ${error.message}`);
        return (data ?? []) as unknown as ClubRow[];
      },
      getRemoteId: remote => String(remote.id),
      toLocalRow: rowToClub,
      rebuildUpdatePayload: club => this.toSupabaseRow(club),
    };
  }

  async sync(_syncScopeId?: string, options?: Partial<SyncOptions>): Promise<SyncResult> {
    logger.log(`[${this.getTableName()}] Starting sync`);

    // MYK9-572 round 4 (P1-2): a Supabase ANONYMOUS session (the at-show
    // passcode flow) never prunes; see the reconcile block below.
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const isAuthenticated = Boolean(session?.user) && session?.user?.is_anonymous !== true;
    // The account whose rows this sync writes and may prune (MYK9-2168). The
    // engine captures the same account for its writes; the prune below is
    // pinned to it, so it can never remove another account's rows.
    const owner = await this.getCurrentAuthUserId();
    // MYK9-2168 (Codex round 4): download only with a live session for that
    // same account. An expired token leaves the persisted account (fine for
    // offline reads) while the client reads as anon; a pull then would stamp
    // the account's replica complete with only the public clubs in it.
    if (owner === null || session?.user?.id !== owner) {
      return {
        tableName: this.getTableName(),
        success: false,
        operation: 'incremental-sync',
        rowsAffected: 0,
        duration: 0,
        error: 'No live session for the signed-in account; clubs were not refreshed.',
      };
    }
    // A visibility prune last pass leaves a club this account may see again
    // (re-authorized, or membership restored) with no `updated_at` signal; the
    // next pass downloads in full. A change of account needs no flag here: the
    // engine downloads in full for any account that did not stamp the replica.
    const forceFullSync = this._forceFullSyncNext;

    // An unsent club edit made before clubs kept owners is ownerless, so even its
    // author could not read it; hand it back to the account that queued it
    // before the download (which skips another account's dirty row) runs.
    try {
      await this.adoptOwnerlessRowsWithQueuedWork();
    } catch (err) {
      logger.warn(`[${this.getTableName()}] ownerless-row recovery skipped`, err);
    }

    const adapter: SyncReplicatedTableAdapter<ClubRow, ReplicatedClub> = {
      ...this.getRowRefetchAdapter(),
      // MYK9-2252: paged by keyset on (updated_at, id) until an empty page. One
      // request returned only the oldest 1,000 clubs and never advanced.
      fetchRemoteRows: async ({ since, signal }) =>
        (await fetchKeysetPages({
          base: () => supabase.from('clubs').select('*').is('deleted_at', null),
          since,
          signal,
        })) as unknown as ClubRow[],
      getRemoteUpdatedAt: remote => parseUpdatedAtMs(remote.updated_at),
      resolveConflict: (_local, remote) => remote,
    };

    const result = await syncReplicatedTable(
      this,
      adapter,
      {},
      {
        incrementalBufferMs: REPLICATION_INCREMENTAL_BUFFER_MS,
        forceFullSync,
        ...(options?.signal ? { signal: options.signal } : {}),
      }
    );

    if (!result.success && result.error && !isAbortSyncError(result.error)) {
      logger.error(`[${this.getTableName()}] Sync failed:`, result.error);
      return { ...result, error: getSyncErrorMessage(result.error) };
    }

    // MYK9-572 round 4 (P3-4): only consume the pending-force flag once the
    // sync has actually SUCCEEDED, so a failed sync still forces the next one.
    if (result.success) {
      this._forceFullSyncNext = false;
    }

    // MYK9-572: reconcile against RLS visibility. The incremental pull above
    // only ever ADDS/UPDATES rows still visible to this caller — it has no
    // tombstone signal for a row that fell OUT of clubs_select (a club whose
    // authorization was revoked, or whose caller's own club_members row
    // lapsed), so without this a revoked club would linger forever in a
    // guest's cached public directory (BrowseClubsPage). Side-effect only
    // and fully guarded: a failure here must never turn a successful
    // download into a failed sync.
    //
    // MYK9-572 round 2 (P1-1): NEVER prune while anon. `/clubs` is a public
    // route and useBrowseClubsData.ts calls ensureClubsReady({force:true})
    // signed OUT — anon's clubs_select visibility is narrower than an
    // authenticated club_admin/secretary's (it cannot see their own
    // unauthorized club, or a club it's merely a member of), and this
    // replica is DEVICE-WIDE, shared with that same person's signed-in
    // session. Pruning here as anon would delete a secretary's own
    // brand-new club from local storage, and nothing clears the replica on
    // sign-out to protect against it. Every other caller of ensureClubsReady
    // (UnifiedAppLayout, ClubDetailPage) runs signed in, so this only ever
    // skips the guest path — exactly the one that must not prune.
    if (result.success) {
      if (!isAuthenticated || owner === null) {
        return result;
      }
      try {
        // MYK9-1302: the count and id read run when due, not after every pass.
        const removed = shouldRunIdScan(idScanKey(this.getTableName()), { result })
          ? await this.reconcileVisibility(new SyncCacheWriter(this, options?.signal), owner)
          : 0;
        if (removed > 0) {
          logger.log(`[${this.getTableName()}] reconcileVisibility removed ${removed} stale rows`);
          this._forceFullSyncNext = true;
        }
      } catch (err) {
        logger.warn(`[${this.getTableName()}] reconcileVisibility skipped`, err);
      }
    }

    return result;
  }

  /**
   * Remove locally-cached clubs this caller can no longer see under
   * clubs_select — a club whose authorization was revoked, or whose caller's
   * own club_members/club_admin grant lapsed. Strategy mirrors
   * ReplicatedDogsTable.reconcileDeleted(): fetch the complete set of
   * currently-visible ids and drop any non-dirty local row not in it
   * (removeStaleEntries preserves dirty rows, so a pending local edit is
   * never wiped). The ids are keyset-paged on `id` until an empty page
   * (MYK9-2252), and a `count: 'exact', head: true` probe (same filter, no row
   * body) gets the TRUE total: a set smaller than the count is partial, so nothing
   * is pruned. Never trust a short page to mean "done": the hosted `max_rows` can
   * be lower than the page size. See the count-column LESSON
   * (docs/lessons/README.md#postgrest-count-column): the column must be named,
   * never `*`, or an allowlisted table 403s.
   *
   * @returns number of stale rows removed.
   */
  async reconcileVisibility(
    cache: SyncCacheWriter<ReplicatedClub> = new SyncCacheWriter(this),
    owner?: string
  ): Promise<number> {
    // MYK9-2168: the prune removes only the rows of the account whose session
    // read the visible ids. Settled before the read and re-checked after it, so
    // a sign-in mid-scan never prunes one account's rows against another's ids.
    const ownerAuthUserId = owner ?? (await this.getCurrentAuthUserId());
    if (ownerAuthUserId === null) return 0;
    const { signal } = cache;
    const startedEpoch = idScanEpoch();

    let countQuery = supabase.from('clubs').select('id', { count: 'exact', head: true });
    if (signal) countQuery = countQuery.abortSignal(signal);
    const { count, error: countError } = await countQuery.is('deleted_at', null);
    if (countError || count == null) {
      // Any fetch failure → prune nothing. Pruning against a partial/absent
      // set could wipe rows that are still perfectly visible.
      return 0;
    }

    // MYK9-2252: the visible ids are paged by keyset on `id` until an empty page,
    // so a set past one response (or a hosted max_rows below 1,000) is read whole.
    const liveIds = new Set<string>();
    let lastId: string | undefined;
    for (;;) {
      let idsQuery = supabase.from('clubs').select('id');
      if (signal) idsQuery = idsQuery.abortSignal(signal);
      idsQuery = idsQuery.is('deleted_at', null);
      if (lastId !== undefined) idsQuery = idsQuery.gt('id', lastId);
      const { data, error } = await idsQuery
        .order('id', { ascending: true })
        .limit(POSTGREST_MAX_ROWS);
      if (error || !data) return 0;
      if (data.length === 0) break;
      for (const row of data) liveIds.add(String((row as { id: string }).id));
      const pageLastId = String((data[data.length - 1] as { id: string }).id);
      // A page ending on the id the cursor already sits on means the server ignored it;
      // the count check below then refuses to prune against whatever was read.
      if (pageLastId === lastId) break;
      lastId = pageLastId;
    }

    // A set smaller than the server's count is partial: pruning against it would
    // wipe every still-visible club that was not read. (Clubs added during the read
    // only make the set larger, which is safe.) The count column is named, never
    // `*`: see the count-column LESSON (docs/lessons/README.md#postgrest-count-column).
    if (liveIds.size < count) {
      logger.warn(
        `[${this.getTableName()}] reconcileVisibility: read ${liveIds.size} of ${count} ids, skipping prune`
      );
      return 0;
    }

    if ((await this.getCurrentAuthUserId()) !== ownerAuthUserId) return 0;
    const removed = await cache.removeStale(liveIds, { ownerAuthUserId });
    if (!cache.aborted) markIdScanCompleted(idScanKey(this.getTableName()), startedEpoch);
    return removed;
  }

  /**
   * Conflict resolution: Server-authoritative
   * Club configuration always comes from server
   */
  protected resolveConflict(_local: ReplicatedClub, remote: ReplicatedClub): ReplicatedClub {
    return remote;
  }

  /**
   * Get all clubs sorted by name: the signed-in account's, or `ownerAuthUserId`'s
   */
  async getAllClubs(ownerAuthUserId?: string): Promise<ReplicatedClub[]> {
    // MYK9-2168: a caller that knows whom it shows clubs to names that account,
    // so the read never follows another tab's sign-in to a different account.
    const allClubs =
      ownerAuthUserId === undefined
        ? await this.getAllOrThrow()
        : await this.ownedRowsOrThrow(ownerAuthUserId);
    return allClubs.sort((a, b) => a.name.localeCompare(b.name));
  }

  private async ownedRowsOrThrow(ownerAuthUserId: string): Promise<ReplicatedClub[]> {
    const result = await this.getAllWithStatusOwnedBy(ownerAuthUserId);
    if (!result.ok) {
      throw result.error instanceof Error ? result.error : new Error('Saved clubs unreadable');
    }
    return result.rows;
  }

  /**
   * Get club by ID
   */
  async getClubById(clubId: string): Promise<ReplicatedClub | null> {
    return this.get(clubId);
  }

  /**
   * Search clubs by name
   */
  async searchClubs(searchTerm: string): Promise<ReplicatedClub[]> {
    const allClubs = await this.getAllOrThrow();
    const term = searchTerm.toLowerCase();
    return allClubs
      .filter(
        club =>
          club.name.toLowerCase().includes(term) ||
          club.email?.toLowerCase().includes(term) ||
          club.city?.toLowerCase().includes(term)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Update club (marks as dirty for later sync)
   * @returns mutation ID if queued, null if no MutationManager
   */
  async updateClub(clubId: string, updates: Partial<ReplicatedClub>): Promise<string | null> {
    const currentClub = await this.get(clubId);
    if (!currentClub) {
      throw new Error(`Club ${clubId} not found`);
    }

    const updatedClub: ReplicatedClub = {
      ...currentClub,
      ...updates,
      _lastModified: new Date(),
      _syncStatus: 'pending',
    };

    const { mutationId } = await this.writeAndQueue(clubId, updatedClub, {
      operation: 'UPDATE',
      payload: this.toSupabaseRow(updatedClub),
    });
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Updated club ${clubId}`);
    return mutationId;
  }

  /**
   * Create a new club locally (queued for sync)
   * Clubs have no FK dependencies — uploaded independently.
   * The mutation ID is available via `lastMutationId`.
   */
  async createClub(club: Omit<ReplicatedClub, 'id'>): Promise<ReplicatedClub> {
    const id = crypto.randomUUID();
    const newClub: ReplicatedClub = {
      ...club,
      id,
      _version: 1,
      _lastModified: new Date(),
      _syncStatus: 'pending',
      _localOnly: true,
    };

    const { mutationId } = await this.writeAndQueue(id, newClub, {
      operation: 'INSERT',
      payload: this.toSupabaseRow(newClub),
    });
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Created new club ${id}`);
    return newClub;
  }
}

// Singleton export
export const replicatedClubsTable = new ReplicatedClubsTable();
