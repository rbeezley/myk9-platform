/**
 * ReplicatedShowsTable - Offline-first show data replication for myK9Show
 *
 * Manages show/event containers with offline support using @myk9/replication.
 *
 * Conflict Resolution:
 * - Server-authoritative: Show configuration comes from server
 * - Local edits queue as mutations for later sync
 */

import { fetchKeysetPages } from './keysetPager';
import {
  ReplicatedTable,
  syncReplicatedTable,
  parseUpdatedAtMs,
  REPLICATION_INCREMENTAL_BUFFER_MS,
  type MutationManager,
  type RowRefetchAdapter,
  type SyncReplicatedTableAdapter,
  type SyncOptions,
  type SyncResult,
} from '@myk9/replication';
import { logger } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import { createInFlightSharer } from '@/services/database/_shared/shareInFlight';
import { readPersistedAuthUserId } from '@/services/database/persistedAuthUserId';
import { requireShowClubId } from '@/services/database/shows/requireShowClub';
import { getLiveShowCount } from './liveShowCount';
import { verifyShowsGone } from './showScopeProof';
import { getSyncErrorMessage, isAbortSyncError } from './syncErrorUtils';
import { invalidateVenuePinIfLocationChanged } from '@/features/maps/invalidateVenuePin';
import type { Database } from '@/types/supabase';
import { entryWindowTimeColumns, withStoredDays, withTypedDays } from './showCalendarDays';
import { needsPracticeFlag, rowToShow, SHOW_SELECT } from './showRowMapping';
import { SHOW_USES_FIELD_COLUMNS, showUsesColumns, withShowUsesDefaults } from './showUsesColumns';
import { holdOwnedSwitches } from './showUsesOwnership';
import { narrowShowUpdatePayload } from './showUpdatePayload';
import { showCloseRecordColumns, stripUnsetCloseRecordColumns } from './showCloseRecordColumns';
import { showAscaFactColumns } from './showAscaFactColumns';
import { mapShowStatusToDb } from './showStatusMapping';
import { SHOW_DIRTY_ROW_COMPARE_POLICY } from './showsDirtyRowComparePolicy';
import { formatDateLocal } from '@/utils/dateLocal';
import type { ReplicatedShow, ReplicatedShowCreateInput } from './replicatedShowTypes';

export type { ReplicatedShow, ReplicatedShowCreateInput };

/**
 * Database row type from Supabase schema
 */
type ShowRow = Database['public']['Tables']['shows']['Row'];

export { rowToShow };

export class ReplicatedShowsTable extends ReplicatedTable<ReplicatedShow> {
  /** Most recent mutation ID from a create/update operation */
  private _lastMutationId: string | null = null;

  private showMutationManager: MutationManager | null = null;

  /** MYK9-1919: the last queued `updateShow`; the next one starts after it settles. */
  private showUpdateTail: Promise<unknown> = Promise.resolve();

  constructor() {
    super('shows', { logger });
  }

  override setMutationManager(manager: MutationManager): void {
    super.setMutationManager(manager);
    this.showMutationManager = manager;
  }

  /** MYK9-1721: a switch with a queued write keeps its value against a pulled server copy. */
  override async reconcileDirtyRow(
    id: string,
    params: Parameters<ReplicatedTable<ReplicatedShow>['reconcileDirtyRow']>[1]
  ): Promise<boolean> {
    const owned = await holdOwnedSwitches(this, this.showMutationManager, id, params);
    return super.reconcileDirtyRow(id, owned);
  }

  /** Get the mutation ID from the last create/update operation */
  get lastMutationId(): string | null {
    return this._lastMutationId;
  }

  /**
   * Convert app-level Show to Supabase row format (snake_case).
   * Strips sync metadata fields (_version, _lastModified, etc.)
   */
  private toSupabaseRow(rawShow: ReplicatedShow): Record<string, unknown> {
    // Every date here is already a calendar day or a stored value: typed
    // dates were normalized when they entered the row (updateShow/createShow).
    const show = withStoredDays(rawShow);
    return {
      id: show.id,
      name: show.name,
      organization: show.organization,
      start_date: show.startDate,
      end_date: show.endDate,
      location: show.location ?? null,
      latitude: show.latitude ?? null,
      longitude: show.longitude ?? null,
      status: mapShowStatusToDb(show.status),
      entry_open_date: show.entryOpenDate || null,
      entry_close_date: show.entryCloseDate || null,
      ...entryWindowTimeColumns(show),
      pre_entry_fee: show.preEntryFee ?? null,
      day_of_show_fee: show.dayOfShowFee ?? null,
      ...(show.juniorHandlerFee !== undefined ? { junior_handler_fee: show.juniorHandlerFee } : {}),
      starting_armband_number: show.startingArmbandNumber ?? 100,
      club_id: show.clubId ?? null,
      max_entries_per_dog: show.maxEntriesPerDog ?? null,
      max_total_entries: show.maxTotalEntries ?? null,
      allow_non_owner_handlers: show.allowsNonOwnerHandlers ?? null,
      is_nationals: show.isNationals ?? null,
      accept_check_payments: show.acceptCheckPayments ?? null,
      accept_cash_payments: show.acceptCashPayments ?? null,
      // NOT NULL column: never send null; omitted, the row keeps its value.
      ...(show.onlineEntriesEnabled !== undefined
        ? { online_entries_enabled: show.onlineEntriesEnabled }
        : {}),
      ...showUsesColumns(show),
      ...showCloseRecordColumns(show),
      ...showAscaFactColumns(show),
      logo_url: show.logoUrl ?? null,
      cover_image_url: show.coverImageUrl ?? null,
      accent_color: show.accentColor ?? null,
      // Omitted when this copy never held it, so an unrelated edit cannot blank the note.
      ...(show.confirmationMessage !== undefined
        ? { confirmation_message: show.confirmationMessage }
        : {}),
      style: show.style ?? null,
      experience_is_published: show.experienceIsPublished ?? false,
      experience_published_at: show.experiencePublishedAt ?? null,
      experience_published_style: show.experiencePublishedStyle ?? null,
      experience_published_content: show.experiencePublishedContent ?? {},
      updated_at: new Date().toISOString(),
    };
  }

  /**
   * Conflict rebuilds replay a local row over the server's, so they must omit
   * the RPC-owned publication fields exactly as updateShow does: the local
   * copy may predate a publish from another device, and
   * guard_premium_publication_state rejects any non-RPC change to them
   * (MYK9-694), which would leave the edit unable to sync.
   */
  protected override rebuildUpdatePayload(show: ReplicatedShow): Record<string, unknown> {
    // A status the CHECK would reject must not abort the sync loop or become
    // 'draft': omit it so the UPDATE leaves the server's value alone (MYK9-983).
    let statusKnown = true;
    try {
      mapShowStatusToDb(show.status);
    } catch (error) {
      statusKnown = false;
      logger.error(`[${this.getTableName()}] Omitting status from rebuilt payload`, error);
    }
    const payload = this.toSupabaseRow(statusKnown ? show : { ...show, status: undefined });
    if (!statusKnown) delete payload.status;
    delete payload.experience_is_published;
    delete payload.experience_published_at;
    delete payload.experience_published_style;
    delete payload.experience_published_content;
    // MYK9-979: RPC-owned (set_show_online_entries). A rebuilt full row must
    // never carry a cached copy of it back over the server's value.
    delete payload.online_entries_enabled;
    return payload;
  }

  /**
   * Sync shows from Supabase
   */
  /**
   * Reads rows by id the way `sync` does, so a full-row UPDATE rejected for a
   * stale OCC token can re-fetch its row and rebase or surface (MYK9-771).
   */
  protected override getRowRefetchAdapter(): RowRefetchAdapter<ShowRow, ReplicatedShow> {
    return {
      fetchRowsById: async ids => {
        const { data, error } = await supabase
          .from('shows')
          .select(SHOW_SELECT)
          .is('deleted_at', null)
          .in('id', ids);
        if (error) throw new Error(`Supabase query failed: ${error.message}`);
        return (data ?? []) as unknown as ShowRow[];
      },
      getRemoteId: remote => String(remote.id),
      toLocalRow: rowToShow,
      rebuildUpdatePayload: show => this.rebuildUpdatePayload(show),
      dirtyRowComparePolicy: SHOW_DIRTY_ROW_COMPARE_POLICY,
    };
  }

  async sync(syncScopeId: string, options?: Partial<SyncOptions>): Promise<SyncResult> {
    logger.log(`[${this.getTableName()}] Starting sync`);

    const adapter: SyncReplicatedTableAdapter<ShowRow, ReplicatedShow> = {
      ...this.getRowRefetchAdapter(),
      getRemoteRowCount: ({ scope }) => getLiveShowCount(scope.value),
      // A soft-deleted show is filtered out of every fetch, so it is never
      // overwritten or removed here. Once a full fetch proves complete against
      // the count above, rows the server no longer returns leave the replica.
      cleanupStaleRowsOnFullSync: true,
      // The last show of a scope deleted elsewhere reads 0 of 0, the same as an
      // RLS gap (MYK9-880). Only a per-id server answer that none of the shows
      // this device holds still exists lets the replica clear (MYK9-913).
      verifyScopeEmpty: async ({ scope }) => {
        const held = (await this.getAllOrThrow()).filter(
          row => (row as { _localOnly?: unknown })._localOnly !== true
        );
        const inScope = scope.value ? held.filter(row => row.clubId === scope.value) : held;
        return verifyShowsGone(inScope.map(row => row.id));
      },
      fetchRemoteRows: async ({ scope, since, signal }) => {
        return (await fetchKeysetPages({
          background: true,
          base: () =>
            supabase
              .from('shows')
              // Explicit, not inherited. Soft-deleted shows were kept out of the
              // replica only because shows_select hid them from everyone; MYK9-233
              // lifted the site-admin arm out of that gate, so an admin's device
              // would otherwise start syncing deleted shows into IndexedDB and
              // every offline surface reading the replica would show them. A
              // deleted show has no show-day use, so the replica stays live-only
              // for every role. Behaviour is unchanged — the invariant is just
              // stated here now instead of being an accident of the policy.
              .select(SHOW_SELECT)
              .is('deleted_at', null),
          since,
          signal,
          scope: query => (scope.value ? query.eq('club_id', scope.value) : query),
        })) as unknown as ShowRow[];
      },
      getRemoteUpdatedAt: remote => parseUpdatedAtMs(remote.updated_at),
      filterLocalRows: (rows, scope) =>
        scope.value ? rows.filter(r => r.clubId === scope.value) : rows,
      resolveConflict: (_local, remote) => remote,
    };

    const result = await syncReplicatedTable(
      this,
      adapter,
      { value: syncScopeId },
      {
        forceFullSync:
          options?.forceFullSync === true || needsPracticeFlag(await this.getAllWithStatus()),
        incrementalBufferMs: REPLICATION_INCREMENTAL_BUFFER_MS,
        ...(options?.signal ? { signal: options.signal } : {}),
        ...(options?.changeProbe ? { changeProbe: options.changeProbe } : {}),
      }
    );

    if (!result.success && result.error && !isAbortSyncError(result.error)) {
      logger.error(`[${this.getTableName()}] Sync failed:`, result.error);
      return { ...result, error: getSyncErrorMessage(result.error) };
    }

    return result;
  }

  /**
   * Conflict resolution: Server-authoritative
   * Show configuration always comes from server
   */
  protected resolveConflict(_local: ReplicatedShow, remote: ReplicatedShow): ReplicatedShow {
    return remote;
  }

  /**
   * Get all shows sorted by start date
   */
  async getAllShows(): Promise<ReplicatedShow[]> {
    const allShows = await this.getAllOrThrow();
    return allShows.sort(
      (a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime()
    );
  }

  /**
   * Get show by ID
   */
  async getShowById(showId: string): Promise<ReplicatedShow | null> {
    return this.get(showId);
  }

  private readonly sharedShowPulls = createInFlightSharer();

  /**
   * Pulls ONE show by id through the refetch adapter and stores it as a clean server row, the
   * way a sync download does. Touches no watermark or scope metadata (MYK9-1348). A dirty local
   * row is never overwritten. Overlapping calls for a show share one request; the key carries
   * the signed-in account. Resolves `null` when the server returns no row; a failed fetch throws.
   */
  pullShowById(showId: string): Promise<ReplicatedShow | null> {
    return this.sharedShowPulls(
      `${readPersistedAuthUserId() ?? 'anon'}:show-by-id:${showId}`,
      async () => {
        if ((await this.getReplicatedRow(showId))?.isDirty) return this.get(showId);
        const adapter = this.getRowRefetchAdapter();
        const [remote] = await adapter.fetchRowsById([showId]);
        if (!remote) return this.dropShowProvenGone(showId).then(() => null);
        const version = (remote as { version?: number }).version;
        await this.batchSet(
          [{ ...adapter.toLocalRow(remote), id: showId }],
          version === undefined ? undefined : new Map([[showId, version]])
        );
        return this.get(showId);
      }
    );
  }

  /** MYK9-3233: a show gone on the server leaves the device, but only on `verifyShowsGone`'s proof (an empty answer can be an RLS gap) and never with unsent work. */
  private async dropShowProvenGone(showId: string): Promise<void> {
    if (!(await this.getReplicatedRow(showId)) || !(await verifyShowsGone([showId]))) return;
    await this.deleteRowsIfClean([showId]);
  }

  /**
   * Get shows by club
   */
  async getShowsByClub(clubId: string): Promise<ReplicatedShow[]> {
    const allShows = await this.getAllOrThrow();
    return allShows
      .filter(show => show.clubId === clubId)
      .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
  }

  /**
   * Get upcoming shows
   */
  async getUpcomingShows(): Promise<ReplicatedShow[]> {
    const allShows = await this.getAllOrThrow();
    // A DATE compared as a calendar day on this device: `new Date('YYYY-MM-DD')` is UTC
    // midnight, which dropped a show starting today (MYK9-1198; matches the PostgREST read).
    const today = formatDateLocal(new Date());

    return allShows
      .filter(show => (show.startDate ?? '').slice(0, 10) >= today)
      .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
  }

  /**
   * Update show (marks as dirty for later sync)
   * @returns mutation ID if queued, null if no MutationManager
   */
  async updateShow(showId: string, updates: Partial<ReplicatedShow>): Promise<string | null> {
    return this.serializeShowUpdate(() => this.applyShowUpdate(showId, updates));
  }

  /**
   * MYK9-1919: `applyShowUpdate` reads the row, builds the next row from that read, then writes it.
   * Two flips that overlap (a secretary tapping several "This show uses…" switches) would both read
   * the same row, and the later write would put back the earlier flip's old value in the replica,
   * which a rebase then rebuilds the queued write from. One update at a time keeps each read after
   * the previous write.
   */
  private serializeShowUpdate<R>(run: () => Promise<R>): Promise<R> {
    const result = this.showUpdateTail.then(run, run);
    this.showUpdateTail = result.catch(() => undefined);
    return result;
  }

  private async applyShowUpdate(
    showId: string,
    updates: Partial<ReplicatedShow>
  ): Promise<string | null> {
    const currentShow = await this.get(showId);
    if (!currentShow) {
      throw new Error(`Show ${showId} not found`);
    }

    const safeUpdates = { ...updates };
    delete safeUpdates.experienceIsPublished;
    delete safeUpdates.experiencePublishedAt;
    delete safeUpdates.experiencePublishedStyle;
    delete safeUpdates.experiencePublishedContent;
    // MYK9-979: online entries change only through set_show_online_entries
    // (an online RPC), never through a generic show write, local or queued.
    delete safeUpdates.onlineEntriesEnabled;
    const resolvedUpdates = invalidateVenuePinIfLocationChanged(currentShow.location, safeUpdates);
    // Style is an RPC-owned field. Never let a stale generic Show edit carry it
    // back to Supabase or overwrite a newer Preview save.
    delete resolvedUpdates.style;
    const updatedShow: ReplicatedShow = {
      ...currentShow,
      ...withTypedDays(resolvedUpdates, currentShow),
      _lastModified: new Date(),
      _syncStatus: 'pending',
    };

    const updatePayload = this.toSupabaseRow(updatedShow);
    // Style is owned exclusively by update_show_style. Omitting it from the
    // generic payload prevents a stale row from clobbering a concurrent style
    // mutation, even when the local row already contains a style value.
    delete updatePayload.style;
    if (!('experienceIsPublished' in resolvedUpdates)) delete updatePayload.experience_is_published;
    if (!('experiencePublishedAt' in resolvedUpdates)) delete updatePayload.experience_published_at;
    if (!('experiencePublishedStyle' in resolvedUpdates))
      delete updatePayload.experience_published_style;
    if (!('experiencePublishedContent' in resolvedUpdates))
      delete updatePayload.experience_published_content;
    // Same stale-replica clobber guard: a client whose cached show predates the
    // coordinate columns would otherwise null out a pin saved elsewhere.
    if (!('latitude' in resolvedUpdates)) delete updatePayload.latitude;
    if (!('longitude' in resolvedUpdates)) delete updatePayload.longitude;
    delete updatePayload.online_entries_enabled; // MYK9-979: RPC-owned, see above.
    // MYK9-1685: each "This show uses…" switch saves on its own, so an unrelated edit (a venue
    // pin, a fee) must not carry this device's cached copy over a toggle made elsewhere.
    for (const [field, column] of SHOW_USES_FIELD_COLUMNS) {
      if (!(field in resolvedUpdates)) delete updatePayload[column];
    }

    stripUnsetCloseRecordColumns(updatePayload, resolvedUpdates); // MYK9-1945

    // MYK9-1919 / MYK9-2081: every update sends only the columns it changes (see
    // showUpdatePayload), so a rebase can never carry this device's copy of anything else over
    // another device's change. The edit form names only its changed fields, and a switch the
    // caller set is kept even when the replica already holds that value.
    const queuedPayload = narrowShowUpdatePayload(
      updatePayload,
      this.toSupabaseRow(currentShow),
      new Set(SHOW_USES_FIELD_COLUMNS.map(([, column]) => column))
    );

    const { mutationId } = await this.writeAndQueue(showId, updatedShow, {
      operation: 'UPDATE',
      payload: queuedPayload,
    });
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Updated show ${showId}`);
    return mutationId;
  }

  /**
   * True while this show has work the server has not confirmed: created here
   * (`_localOnly`) or any mutation still queued for it, which may be mid-upload
   * or committed with the response lost. A server delete then cannot tell
   * "not found" from "not uploaded yet", so callers must wait. Reads only;
   * never touches the queue. Throws if the queue cannot be read.
   */
  async hasUnsyncedWork(showId: string): Promise<boolean> {
    const row = await this.get(showId);
    if ((row as { _localOnly?: boolean } | null)?._localOnly === true) return true;
    const manager = this.showMutationManager;
    if (!manager) return false;
    const pending = await manager.getPendingMutationsForRow(this.getTableName(), showId);
    return pending.length > 0;
  }

  /**
   * True when the server refused a write for this show: the upload runner moved it out of the
   * queue into the failed-mutations store, so `hasUnsyncedWork` no longer sees it. Reads only.
   */
  async hasRejectedWork(showId: string): Promise<boolean> {
    const manager = this.showMutationManager;
    if (!manager) return false;
    const failed = await manager.getFailedMutations();
    return failed.some(
      mutation => mutation.tableName === this.getTableName() && mutation.rowId === showId
    );
  }

  /**
   * Create a new show locally (queued for sync)
   * The mutation ID is available via `lastMutationId` for dependency tracking.
   *
   * MYK9-1008: a club is required. shows.club_id is NOT NULL, and a clubless
   * INSERT queued offline would only fail when it synced, so it is refused here,
   * before anything is written.
   */
  async createShow(show: ReplicatedShowCreateInput): Promise<ReplicatedShow> {
    const clubId = requireShowClubId(show.clubId);
    const id = crypto.randomUUID();
    const newShow: ReplicatedShow = {
      ...withShowUsesDefaults(withTypedDays(show)),
      clubId,
      id,
      _version: 1,
      _lastModified: new Date(),
      _syncStatus: 'pending',
      _localOnly: true,
    };

    const { mutationId } = await this.writeAndQueue(id, newShow, {
      operation: 'INSERT',
      payload: this.toSupabaseRow(newShow),
    });
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Created new show ${id}`);
    return newShow;
  }
}

// Singleton export
export const replicatedShowsTable = new ReplicatedShowsTable();
