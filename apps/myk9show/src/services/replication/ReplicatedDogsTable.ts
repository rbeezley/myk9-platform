/**
 * ReplicatedDogsTable - Offline-first dog data replication for myK9Show
 *
 * Manages dog data with offline support using @myk9/replication.
 *
 * Conflict Resolution:
 * - Server-authoritative for registration data
 * - Local changes to optional fields preserved
 */

import { asBackgroundRead } from '@/services/database/requestScheduler/backgroundRead';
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
import { idScanEpoch, idScanKey, markIdScanCompleted, shouldRunIdScan } from './idScanCadence';
import { fetchChangedDogs } from './dogsServer';
import { observeFollowedPage } from './pagerServerLimit';
import { getSyncErrorMessage, isAbortSyncError } from './syncErrorUtils';
import { deriveDeceasedColumns } from '@/services/mappers/dogMappers';
import type { Database } from '@/types/supabase';
import { selectOwnedDogs } from '@/utils/dogOwnership';

interface DogRegistrationRpcInput {
  organization?: string | null;
  registered_name?: string | null;
  registration_number?: string | null;
  breed?: string | null;
  status?: string | null;
  /**
   * Ordered creation timestamp, so the identity resolver can pick the PRIMARY
   * registration by creation order after sync.
   *
   * The server RPC writes this value to preserve the same primary registration
   * on devices that do not have the creating device's local mirror.
   */
  created_at?: string | null;
}

/**
 * Database row type from Supabase schema
 */
type DogRow = Database['public']['Tables']['dogs']['Row'];

/**
 * App-level Dog type with camelCase fields and sync metadata
 */
export interface ReplicatedDog {
  id: string;
  name: string;
  callName?: string | undefined;
  breed: string;
  sex?: string | undefined;
  dateOfBirth?: string | undefined;
  ownerId?: string | undefined;
  /** Read-only here: `toSupabaseRow` never writes it back. */
  coOwnerId?: string | undefined;
  height?: string | undefined;
  weight?: string | undefined;
  color?: string | undefined;
  microchipNumber?: string | undefined;
  /** MYK9-3828: how the dog alerts. '' means cleared on this device. */
  alertBehavior?: string | undefined;
  isSpayedNeutered?: boolean | undefined;
  imageUrl?: string | undefined;
  status?: string | undefined;
  /**
   * The date behind `status: 'deceased'`. Replicated because it is data, unlike
   * the `dogs.deceased` boolean, which is `status === 'deceased'` restated and is
   * derived at write time in `toSupabaseRow`.
   */
  deceasedDate?: string | undefined;
  deletedAt?: string | null | undefined;
  deleted_at?: string | null | undefined;
  // Sync metadata
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _lastModifiedBy?: string | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

/**
 * Convert database row to app Dog type
 */
export function rowToDog(row: DogRow): ReplicatedDog {
  return {
    id: String(row.id),
    // MYK9-90 §5.2 — `dogs.name` is a nullable legacy alias and is NULL for
    // every dog created after that migration, so the replicated read falls back
    // to the (now NOT NULL) call name. This keeps the offline read identical to
    // the online one (`mapDatabaseToDog` applies the same fallback) and stops
    // any surface rendering `dog.name` from going blank. It is NOT a registered
    // name — that lives on `dog_registrations`.
    name: row.name ?? row.call_name ?? '',
    callName: row.call_name ?? undefined,
    breed: row.breed,
    sex: row.sex ?? undefined,
    dateOfBirth: row.date_of_birth ?? undefined,
    ownerId: row.owner_id ?? undefined,
    coOwnerId: row.co_owner_id ?? undefined,
    height: row.height ?? undefined,
    weight: row.weight ?? undefined,
    color: row.color ?? undefined,
    microchipNumber: row.microchip_number ?? undefined,
    alertBehavior: row.alert_behavior ?? undefined,
    isSpayedNeutered: row.spayed_neutered ?? undefined,
    imageUrl: row.image_url ?? undefined,
    status: row.status ?? undefined,
    deceasedDate: row.deceased_date ?? undefined,
    deletedAt: row.deleted_at ?? undefined,
    deleted_at: row.deleted_at ?? undefined,
  };
}

/**
 * MYK9-90 §5.1 — refuse to create a dog that cannot satisfy the `dogs.call_name`
 * NOT NULL constraint, BEFORE anything is written to IndexedDB or queued.
 *
 * This is the last line of defence, not the first: `addDogSchema` rejects a
 * blank or whitespace-only call name at the form, and `resolveRequiredCallName`
 * rejects it at the mapper. It exists because this layer is the point of no
 * return — past `set` + `queueMutation` the user has been told the dog is saved
 * and, on the offline-first show-day path, there is no rollback and nobody left
 * to correct a mutation that dies at the server whenever sync next runs.
 *
 * A whitespace-only name is rejected here too. Trimming it into `''` and then
 * omitting the column (what `toSupabaseRow` does) is right for an UPDATE and
 * catastrophic for an INSERT.
 */
function assertQueueableCallName(dog: ReplicatedDog): void {
  const callName = dog.callName?.trim() || dog.name?.trim() || '';
  if (!callName) {
    throw new Error('A dog needs a call name.');
  }
}

/** Options for the two INSERT paths. `createdFromShowId` is never sent on an UPDATE (MYK9-1059). */
export interface DogCreateOptions {
  dependsOn?: string[];
  /** The show whose add-entry flow created the dog; omitted everywhere else. */
  createdFromShowId?: string | undefined;
}

function withCreationShow(
  row: Record<string, unknown>,
  createdFromShowId: string | undefined
): Record<string, unknown> {
  return createdFromShowId ? { ...row, created_from_show_id: createdFromShowId } : row;
}

export class ReplicatedDogsTable extends ReplicatedTable<ReplicatedDog> {
  /** Most recent mutation ID from a create/update operation */
  private _lastMutationId: string | null = null;

  /** Discarding a refused dog edit puts the dog back as the server has it (MYK9-1076). */
  protected override readonly revertsOnDiscard = true;

  constructor() {
    super('dogs', { logger });
  }

  /** Get the mutation ID from the last create/update operation */
  get lastMutationId(): string | null {
    return this._lastMutationId;
  }

  /**
   * Convert app-level Dog to Supabase row format (snake_case).
   * Strips sync metadata fields. Dogs have no FK dependencies.
   */
  private toSupabaseRow(dog: ReplicatedDog): Record<string, unknown> {
    // MYK9-90 §5.1 — `dogs.call_name` is NOT NULL after 20260727110000. This
    // method returns `Record<string, unknown>`, so TypeScript cannot catch a
    // null here the way it does on the `DbDogInsert` paths — the queued
    // mutation would only fail when it reached the database, offline, after the
    // user had already been told the dog was saved. `ReplicatedDog.name` is a
    // derived non-empty display alias (see `rowToDog`), so it is the fallback.
    const callName = dog.callName?.trim() || dog.name?.trim() || '';

    return {
      id: dog.id,
      // MYK9-90 §5.3 — `name` is deliberately not written back. `ReplicatedDog.name`
      // is a read-side display alias that falls back to the call name (see
      // `rowToDog`), so writing it would copy the call name into the legacy
      // `dogs.name` column on every sync.
      //
      // Omitted rather than nulled when empty: on an UPDATE that leaves the
      // existing call name in place, and an INSERT with no name at all is
      // already prevented upstream (`mapDogInputToInsert` throws).
      ...(callName && { call_name: callName }),
      breed: dog.breed,
      sex: dog.sex ?? null,
      date_of_birth: dog.dateOfBirth ?? null,
      owner_id: dog.ownerId ?? null,
      height: dog.height ?? null,
      weight: dog.weight ?? null,
      color: dog.color ?? null,
      microchip_number: dog.microchipNumber ?? null,
      // Omitted when this device has no value, so a row cached before the column never clears it.
      ...(dog.alertBehavior !== undefined && { alert_behavior: dog.alertBehavior || null }),
      spayed_neutered: dog.isSpayedNeutered ?? null,
      image_url: dog.imageUrl ?? null,
      // A queued offline mutation rebuilds its payload here rather than through
      // `mapDogInputToUpdate`, so a status change reaches the server by whichever
      // path wins. `deriveDeceasedColumns` is shared with that mapper so the two
      // cannot write different things.
      ...(dog.status !== undefined && {
        status: dog.status,
        ...deriveDeceasedColumns(dog.status, dog.deceasedDate),
      }),
      ...(dog.deletedAt !== undefined
        ? { deleted_at: dog.deletedAt }
        : dog.deleted_at !== undefined
          ? { deleted_at: dog.deleted_at }
          : {}),
      updated_at: new Date().toISOString(),
    };
  }

  protected override rebuildUpdatePayload(dog: ReplicatedDog): Record<string, unknown> {
    return this.toSupabaseRow(dog);
  }

  /**
   * Reads rows by id the way `sync` does, so a full-row UPDATE rejected for a
   * stale OCC token can re-fetch its row and rebase or surface (MYK9-771).
   */
  protected override getRowRefetchAdapter(): RowRefetchAdapter<DogRow, ReplicatedDog> {
    return {
      fetchRowsById: async ids => {
        const { data, error } = await supabase.from('dogs').select('*').in('id', ids);
        if (error) throw new Error(`Supabase query failed: ${error.message}`);
        return data ?? [];
      },
      getRemoteId: remote => String(remote.id),
      toLocalRow: rowToDog,
      rebuildUpdatePayload: dog => this.toSupabaseRow(dog),
    };
  }

  async sync(syncScopeId: string, options?: Partial<SyncOptions>): Promise<SyncResult> {
    logger.log(`[${this.getTableName()}] Starting sync`);

    const adapter: SyncReplicatedTableAdapter<DogRow, ReplicatedDog> = {
      ...this.getRowRefetchAdapter(),
      // No remotePageSize: fetchChangedDogs pages to completion.
      fetchRemoteRows: ({ scope, since }) => fetchChangedDogs(since, scope.value || undefined),
      getRemoteUpdatedAt: remote => parseUpdatedAtMs(remote.updated_at),
      filterLocalRows: (rows, scope) =>
        scope.value ? rows.filter(r => r.ownerId === scope.value) : rows,
      resolveConflict: (local, remote) => this.resolveConflict(local, remote),
    };

    const result = await syncReplicatedTable(
      this,
      adapter,
      { value: syncScopeId },
      {
        incrementalBufferMs: REPLICATION_INCREMENTAL_BUFFER_MS,
        ...(options?.signal ? { signal: options.signal } : {}),
        ...(options?.changeProbe ? { changeProbe: options.changeProbe } : {}),
        // MYK9-3411: a widened read (directory access opened) changes no timestamps.
        ...(options?.forceFullSync ? { forceFullSync: true } : {}),
      }
    );

    if (!result.success && result.error && !isAbortSyncError(result.error)) {
      logger.error(`[${this.getTableName()}] Sync failed:`, result.error);
      return { ...result, error: getSyncErrorMessage(result.error) };
    }

    // Right-to-erasure / tombstone cleanup. The dogs sync is incremental and the
    // dogs_select policy keeps `deleted_at IS NULL` in USING, so RLS hides
    // soft-deleted rows from the sync query — the client never receives the
    // tombstone and a deleted dog would otherwise linger in every cached replica
    // forever. Reconcile against the live id set instead. Side-effect only and
    // fully guarded: a failure here must never turn a successful download into a
    // failed sync.
    if (
      result.success &&
      shouldRunIdScan(idScanKey(this.getTableName(), syncScopeId), { result })
    ) {
      try {
        const removed = await this.reconcileDeleted(
          syncScopeId || undefined,
          new SyncCacheWriter(this, options?.signal)
        );
        if (removed > 0) {
          logger.log(`[${this.getTableName()}] reconcileDeleted removed ${removed} stale rows`);
        }
      } catch (err) {
        logger.warn(`[${this.getTableName()}] reconcileDeleted skipped`, err);
      }
    }

    return result;
  }

  /**
   * Remove locally-cached dogs the server no longer exposes to this user —
   * soft-deleted dogs (RLS filters `deleted_at IS NOT NULL` out of every read, so
   * incremental sync can never observe the tombstone), hard-deleted dogs, or dogs
   * that left the user's visibility scope.
   *
   * Strategy: fetch the COMPLETE set of live, RLS-permitted dog ids (a cheap,
   * index-only `select('id')`) and drop any non-dirty local row not in that set.
   * `removeStaleEntries` preserves dirty rows, so a pending local create/edit is
   * never wiped.
   *
   * The id fetch is paginated: PostgREST caps a response at ~1000 rows, and a staff
   * user (is_show_manager → RLS exposes every dog) can exceed that. An unpaginated
   * `select('id')` would silently truncate, and pruning against a partial set would
   * delete every valid cached dog beyond the first page.
   *
   * Pagination is KEYSET (`id > lastId` ordered by `id`), not offset (`.range()`):
   * offset pages can skip or duplicate rows when dogs are inserted/deleted between
   * page fetches, producing an incomplete liveIds set that over-prunes. A keyset
   * cursor on the unique PK is immune to that concurrent-write drift. If ANY page
   * errors we abort and prune nothing — never reconcile against an incomplete result.
   *
   * @param scopeValue Optional owner_id scope, mirroring the sync fetch filter.
   * @returns number of stale rows removed.
   */
  async reconcileDeleted(
    scopeValue?: string,
    cache: SyncCacheWriter<ReplicatedDog> = new SyncCacheWriter(this)
  ): Promise<number> {
    const { signal } = cache;
    const PAGE_SIZE = 1000;
    let previousLength = 0;
    const startedEpoch = idScanEpoch();
    // Bound the loop so a server that keeps returning full pages can't spin forever.
    const MAX_PAGES = 100;
    const liveIds = new Set<string>();
    let lastId: string | undefined;

    for (let page = 0; page < MAX_PAGES; page++) {
      let query = asBackgroundRead(supabase.from('dogs').select('id'));
      if (signal) query = query.abortSignal(signal);
      query = query.is('deleted_at', null);
      if (scopeValue) {
        query = query.eq('owner_id', scopeValue);
      }
      if (lastId !== undefined) {
        // Keyset cursor: fetch the next page strictly after the last id we saw.
        query = query.gt('id', lastId);
      }

      const { data, error } = await query.order('id', { ascending: true }).limit(PAGE_SIZE);
      if (error || !data) {
        // Any fetch failure → abort. Pruning against a partial set could wipe the replica.
        return 0;
      }

      for (const row of data) {
        liveIds.add(String((row as { id: string }).id));
      }
      // A page after a non-empty page shows what the server caps a response at (MYK9-3234).
      if (data.length > 0 && previousLength > 0) observeFollowedPage(previousLength, PAGE_SIZE);
      previousLength = data.length;

      if (data.length === 0) {
        // Empty page → we have the complete live id set; safe to reconcile. Only an
        // empty page counts (MYK9-2252): a lower hosted max_rows returns short pages
        // with more ids behind them.
        // A dirty dog the server deleted stays until its write settles; the next
        // due scan (within the hour) prunes it, so the completed read is stamped.
        const removed = await cache.removeStale(liveIds);
        // A refused (cancelled) prune is not a completed scan.
        if (!cache.aborted) {
          markIdScanCompleted(idScanKey(this.getTableName(), scopeValue), startedEpoch);
        }
        return removed;
      }

      lastId = String((data[data.length - 1] as { id: string }).id);
    }

    // Hit the page cap without a short page — treat as incomplete and prune nothing.
    logger.warn(
      `[${this.getTableName()}] reconcileDeleted exceeded ${MAX_PAGES} pages; skipping prune`
    );
    return 0;
  }

  /**
   * Conflict resolution for dogs - server wins, preserve local image
   */
  protected resolveConflict(local: ReplicatedDog, remote: ReplicatedDog): ReplicatedDog {
    return {
      ...remote,
      imageUrl: remote.imageUrl || local.imageUrl,
    };
  }

  /**
   * Get all dogs
   */
  async getAllDogs(): Promise<ReplicatedDog[]> {
    return this.getAllOrThrow();
  }

  /**
   * Get all dogs, distinguishing "this exhibitor has no dogs" from "the local
   * store cannot answer yet". An unhydrated IndexedDB and a failed read both
   * return zero rows from getAll(), and callers that turn an empty roster into
   * a user-visible claim ("one or more dogs in this draft are unavailable")
   * must not make it from a cold store.
   */
  async getAllDogsWithStatus(): Promise<{ rows: ReplicatedDog[]; cold: boolean }> {
    const result = await this.getAllWithStatus();
    if (!result.ok) return { rows: [], cold: true };
    if (result.rows.length > 0) return { rows: result.rows, cold: false };
    // Empty AND never synced on this device: the store is cold, not empty.
    const metadata = await this.getSyncMetadata();
    return { rows: [], cold: !metadata?.lastFullSyncAt };
  }

  /**
   * Get dog by ID
   */
  async getDogById(dogId: string): Promise<ReplicatedDog | null> {
    return this.get(dogId);
  }

  /**
   * Get dogs by owner
   */
  async getDogsByOwner(ownerId: string): Promise<ReplicatedDog[]> {
    const allDogs = await this.getAllOrThrow();
    return selectOwnedDogs(allDogs, ownerId);
  }

  /**
   * Search dogs by name
   */
  async searchDogs(query: string): Promise<ReplicatedDog[]> {
    const allDogs = await this.getAllOrThrow();
    const lowerQuery = query.toLowerCase();

    return allDogs.filter(
      dog =>
        dog.name.toLowerCase().includes(lowerQuery) ||
        dog.callName?.toLowerCase().includes(lowerQuery) ||
        dog.breed.toLowerCase().includes(lowerQuery)
    );
  }

  /**
   * Get dogs by breed
   */
  async getDogsByBreed(breed: string): Promise<ReplicatedDog[]> {
    const allDogs = await this.getAllOrThrow();
    return allDogs.filter(dog => dog.breed.toLowerCase() === breed.toLowerCase());
  }

  /**
   * Update dog (marks as dirty for sync)
   * @returns mutation ID if queued, null if no MutationManager
   */
  async updateDog(dogId: string, updates: Partial<ReplicatedDog>): Promise<string | null> {
    const dog = await this.get(dogId);
    if (!dog) {
      throw new Error(`Dog ${dogId} not found`);
    }

    const updated: ReplicatedDog = {
      ...dog,
      ...updates,
      _lastModified: new Date(),
      _syncStatus: 'pending',
    };

    const { mutationId } = await this.writeAndQueue(dogId, updated, {
      operation: 'UPDATE',
      payload: this.toSupabaseRow(updated),
    });
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Updated dog ${dogId}`);
    return mutationId;
  }

  /**
   * Create a new dog locally with a caller-supplied id (queued for sync).
   * The mutation ID is available via `lastMutationId`.
   */
  async createDogWithId(
    dog: ReplicatedDog,
    options: DogCreateOptions = {}
  ): Promise<ReplicatedDog> {
    assertQueueableCallName(dog);

    const newDog: ReplicatedDog = {
      ...dog,
      _version: 1,
      _lastModified: new Date(),
      _syncStatus: 'pending',
      _localOnly: true,
    };

    const { mutationId } = await this.writeAndQueue(newDog.id, newDog, {
      operation: 'INSERT',
      payload: withCreationShow(this.toSupabaseRow(newDog), options.createdFromShowId),
      dependsOn: options.dependsOn,
    });
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Created new dog ${newDog.id}`);
    return newDog;
  }

  async createDogWithRegistrationsRpc(
    dog: ReplicatedDog,
    registrations: DogRegistrationRpcInput[],
    options: DogCreateOptions = {}
  ): Promise<ReplicatedDog> {
    assertQueueableCallName(dog);

    const newDog: ReplicatedDog = {
      ...dog,
      _version: 1,
      _lastModified: new Date(),
      _syncStatus: 'pending',
      _localOnly: true,
    };
    const dogRow = withCreationShow(this.toSupabaseRow(newDog), options.createdFromShowId);

    const { mutationId } = await this.writeAndQueue(newDog.id, newDog, {
      operation: 'INSERT',
      payload: dogRow,
      dependsOn: options.dependsOn,
      rpc: {
        name: 'create_dog_with_registrations',
        args: {
          p_dog: dogRow,
          p_registrations: registrations,
        },
        expectRowId: true,
      },
    });
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Created new dog ${newDog.id} via registration RPC`);
    return newDog;
  }

  /**
   * Create a new dog locally (queued for sync).
   * Dogs created without an owner dependency are uploaded independently.
   */
  async createDog(dog: Omit<ReplicatedDog, 'id'>): Promise<ReplicatedDog> {
    return this.createDogWithId({ ...dog, id: crypto.randomUUID() });
  }
}

// Singleton export
export const replicatedDogsTable = new ReplicatedDogsTable();
