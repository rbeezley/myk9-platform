import type { SyncCacheWriter } from './syncCacheWriter';
import type { DirtyRowComparePolicy } from './conflict/detectDirtyRowConflict';
import type { SyncOptions } from './types';

export interface SyncScope {
  /**
   * Domain-specific scope for this sync, such as a myK9Q license key or a
   * myK9Show Show ID. The adapter decides how to apply it.
   */
  value?: string;
}

export interface RemoteFetchContext<TLocal extends { id: string }> {
  scope: SyncScope;
  since: number;
  localRows: TLocal[];
  forceFullSync: boolean;
  /** Every delete in this hook goes through here (a cancelled sync deletes nothing). */
  cache: SyncCacheWriter<TLocal>;
  /** Aborts this sync; hand it to the query builder's `.abortSignal(...)`. */
  signal?: AbortSignal;
}

export interface RemoteRowCountContext {
  scope: SyncScope;
  signal?: AbortSignal;
}

export interface SyncReplicatedTableAdapter<TRemote, TLocal extends { id: string }> {
  fetchRemoteRows(context: RemoteFetchContext<TLocal>): Promise<TRemote[]>;
  /**
   * Fetch exactly these rows, through the same client, source and column list
   * as `fetchRemoteRows`. Used after a stale OCC rejection of a full-row UPDATE
   * to reconcile that one row (`refetchDirtyRowsById`, MYK9-771). Omit it and
   * such a write keeps its current behavior: it backs off until a download or
   * the user reconciles it.
   */
  fetchRowsById?(ids: string[]): Promise<TRemote[]>;
  /**
   * MYK9-3017: true when this sync must read even though the pass's probe said nothing moved
   * (work the adapter still owes, such as enrichment retries). Omit it when the delta read is the
   * adapter's only remote work.
   */
  mustReadDespiteChangeProbe?(): boolean | Promise<boolean>;
  /**
   * MYK9-3198: true when the probe answers about more rows than this pass's read covers (a device
   * that keeps only the shows it attends, while the probe checks every show it may read). Lets an
   * empty read move the watermark to the probe's clock instead of leaving it behind a row the read
   * can never return.
   */
  changeProbeCoversMoreThanRead?(): boolean | Promise<boolean>;
  /**
   * Return the server-side row count visible to this sync scope. This count is
   * persisted separately from the local cache count so lost local rows cannot
   * make a partial replica appear complete.
   */
  /**
   * Rows `fetchRemoteRows` returns per page (MYK9-1301). A delta that fills a
   * page may be truncated, so the next pass counts instead of waiting for the
   * count cadence. Unpaginated app adapters set PostgREST's `max_rows` (1000,
   * supabase/config.toml); omit it only when the adapter has no cap, and it never
   * triggers the full-page count.
   */
  remotePageSize?: number;
  getRemoteRowCount?: (context: RemoteRowCountContext) => Promise<number | undefined>;
  /**
   * Which fetched rows belong to the population counted by getRemoteRowCount.
   * Defaults to all rows. Adapters fetching tombstones alongside live rows but
   * counting only live rows must exclude tombstones here, or a capped fetch
   * could appear complete and authorize deletion of unfetched live rows.
   */
  countsTowardRemoteCoverage?: (remote: TRemote) => boolean;
  /**
   * Ids of this scope's server rows the device deleted and has a DELETE queued
   * for. Read after the row count and added back to the local side of the
   * coverage check, so a pending delete never reads as a missing row (MYK9-762).
   */
  getPendingDeleteIds?: (context: RemoteRowCountContext) => Promise<ReadonlySet<string>>;
  getRemoteId(remote: TRemote): string;
  toLocalRow(remote: TRemote): TLocal;
  /**
   * The server columns a local row stands for (the inverse of `toLocalRow`).
   * Optional: with it, an acknowledged write that leaves its row dirty moves the
   * row's merge base forward to include that write (MYK9-1220). Without it the
   * base stays put, which is the behaviour before MYK9-1220.
   */
  toRemoteRow?(local: TLocal): Record<string, unknown>;

  /**
   * Server-side `updated_at` for a fetched remote row, as epoch milliseconds
   * (or null/undefined when the row carries no usable timestamp). When provided,
   * the engine advances the incremental watermark to the maximum value actually
   * observed from the server — never the client's wall clock — which eliminates
   * the clock-skew and round-trip-race classes of silently dropped rows. Omit to
   * keep the legacy client-clock (`Date.now()`) watermark behavior.
   *
   * Returning a non-finite number / null for a row means "do not advance the
   * watermark past this row"; the row is still cached as data, only excluded
   * from the watermark max so a bad timestamp can't poison it.
   */
  getRemoteUpdatedAt?(remote: TRemote): number | null | undefined;

  filterLocalRows?: (rows: TLocal[], scope: SyncScope) => TLocal[];
  /**
   * The index that bounds `filterLocalRows` to the scope: 'show' when it keeps a
   * show's rows, 'trial' when it keeps a trial's (MYK9-2579). The engine reads
   * through it only for a concrete `scope.value`; an unscoped pass (empty value)
   * and an adapter that omits this read the whole table. `filterLocalRows` still
   * runs after the indexed read, so extra conditions (a tombstone) keep working.
   */
  localScopeIndex?: 'show' | 'trial';
  resolveConflict?: (local: TLocal, remote: TLocal) => TLocal;

  /**
   * Opt into merging server-authoritative fields into a dirty row. Omit this to
   * preserve dirty local rows exactly until their pending mutation succeeds.
   */
  mergeDirtyRow?: (local: TLocal, remote: TLocal) => TLocal;

  /**
   * Rebuild the full Supabase UPDATE payload from a (reconciled) local row.
   * Typically `row => this.toSupabaseRow(row)`. Used after a non-conflicting dirty
   * sync-down reconciliation so a QUEUED full-row direct UPDATE can be refreshed to
   * the merged payload — otherwise advancing its OCC token would let the stale
   * full-row write clobber server-changed untouched fields. Adapters whose UPDATEs
   * always route through a delta RPC don't need this (the RPC delta never clobbers).
   */
  rebuildUpdatePayload?: (local: TLocal) => Record<string, unknown>;

  /**
   * How a dirty row's same-field check reads two spellings of one value, and
   * which server-stamped fields yield once the rest converged (MYK9-1104).
   * Omit for plain comparison.
   */
  dirtyRowComparePolicy?: DirtyRowComparePolicy;

  /**
   * MYK9-3796: asked only when a dirty row would be marked as a conflict. `true` says the
   * snapshot has not caught up with writes this device made to OTHER rows (the server
   * derives this row from them), so there is nothing to ask yet: the row is left as it is
   * and a later snapshot decides.
   */
  isSnapshotBehindDevice?: (sides: {
    fields: string[];
    local: TLocal;
    remote: TLocal;
  }) => Promise<boolean>;

  shouldSkipRemoteRow?: (remote: TRemote, context: { local: TLocal | null }) => boolean;
  shouldCleanupStaleRows?: boolean;
  /**
   * Remove clean local rows the server no longer has, but ONLY after a FULL
   * fetch (an incremental fetch returns changed rows only, so its ids prove
   * nothing about the rest). Also forces a full sync whenever this device holds
   * more server-backed rows than the server counts, so a server-side hard
   * delete leaves the device on its next sync rather than the 24h self-heal.
   *
   * Only for adapters whose full fetch returns every row `filterLocalRows`
   * keeps for the scope; rows outside the scope are never removed (MYK9-762).
   * MYK9-775 (judge_assignments).
   */
  cleanupStaleRowsOnFullSync?: boolean;
  /**
   * A server count below the device's server-backed rows forces a full sync,
   * but the engine does NOT clean stale rows itself; the table's own post-sync
   * id scan prunes with its guards (MYK9-1302). Mutually exclusive with
   * cleanupStaleRowsOnFullSync in practice.
   */
  detectOverReplica?: boolean;
  /**
   * Independent proof that the scope really holds zero server rows, from a
   * source NOT subject to the RLS the fetch and `getRemoteRowCount` read
   * through. The count and the fetch share one policy, so a transient RLS gap
   * reads as a complete empty fetch (0 of 0). Stale cleanup therefore never
   * runs on a zero-row fetch over a scope that still holds server-backed rows
   * unless this returns true. Omit it (or return false / throw) and the cleanup
   * is skipped: stale rows linger until a non-empty full sync (MYK9-880).
   */
  verifyScopeEmpty?: (context: RemoteRowCountContext) => Promise<boolean>;
  afterSuccessfulSync?: (context: {
    scope: SyncScope;
    serverIds: Set<string>;
    localRows: TLocal[];
    staleCleanupCompleted: boolean;
    /** Every delete in this hook goes through here (a cancelled sync deletes nothing). */
    cache: SyncCacheWriter<TLocal>;
  }) => Promise<void> | void;
}

export interface SyncReplicatedTableOptions extends Partial<SyncOptions> {
  uploadPendingMutations?: () => Promise<unknown>;
  incrementalBufferMs?: number;
  /** Force a full re-sync when the last full sync is older than this many ms.
   *  Self-heals a partially-stale replica that incremental sync would otherwise
   *  never re-fetch (forceFullSync alone only fires on a fully empty replica).
   *  Default 24h. */
  fullSyncIntervalMs?: number;
  /** Phase 4 kill switch (docs/plan-show-presence.md §12). When false (default),
   *  same-field collisions are silently resolved last-write-wins, matching the
   *  pre-Phase-4 behavior exactly. Flip to true to surface conflicts as
   *  `replication:conflict` events instead.
   *
   *  Per-call override takes precedence over `configureConflictSurfacing()`. */
  conflictSurfacingEnabled?: boolean;
}
