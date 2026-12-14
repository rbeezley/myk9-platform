import type { ChangeProbeAnswer } from './changeProbeSkip';
/**
 * Type definitions for Full Table Replication System
 *
 * Core interfaces for replication infrastructure:
 * - ReplicatedRow: Wrapper for cached table rows
 * - SyncMetadata: Sync state tracking per table
 * - PendingMutation: Offline mutation queue
 * - SyncResult: Result of sync operations
 */

/**
 * Persisted row conflict snapshot for dirty local rows that diverge from the
 * clean base and remote replacement.
 */
export interface ReplicationConflictSnapshot<T = Record<string, unknown>> {
  tableName: string;
  rowId: string;
  fields: string[];
  localData: T;
  remoteData: T;
  baseData: T;
  baseVersion: number;
  localVersion: number;
  /** Server-side `version` column of the remote row — used to update the OCC
   *  precondition after the user chooses "Keep mine" so the next upload succeeds. */
  remoteServerVersion: number;
  detectedAt: number;
  /**
   * MYK9-2010: fields the table's compare policy already gave to the server (a pull). They stay
   * the server's whichever side the person keeps for the fields that collided.
   */
  serverWonFields?: string[];
}

export interface ReplicationConflictEventDetail<
  T = Record<string, unknown>,
> extends ReplicationConflictSnapshot<T> {}

export type ReplicationConflictResolution = 'keep-local' | 'take-remote';

/**
 * Generic replicated row wrapper
 * Wraps any table row with replication metadata
 */
export interface ReplicatedRow<T> {
  tableName: string; // e.g., 'entries', 'classes'
  id: string; // Primary key value
  data: T; // Actual row data
  version: number; // For conflict detection (increments on update)
  lastSyncedAt: number; // Timestamp of last successful sync
  lastAccessedAt: number; // For LRU eviction
  accessCount?: number; // For LFU eviction (access frequency)
  lastModifiedAt?: number; // Protect recently edited data
  isDirty: boolean; // Has local changes not yet synced
  syncStatus: SyncStatus;
  baseData?: T; // Clean row snapshot captured when the row first became dirty
  baseVersion?: number; // Version of the clean base snapshot
  /** The server `version` the base snapshot is a copy of. When it differs from
   *  `serverVersion` (an own upload or an OCC rejection moved the token while the
   *  row stayed dirty) the base is no longer the server's state (MYK9-1076). */
  baseServerVersion?: number;
  /** Server-side `version` column value from the last successful sync.
   *  Used as the OCC precondition on the next UPDATE: WHERE version = serverVersion.
   *  Updated by set() when a clean row arrives from the server. */
  serverVersion?: number;
  /**
   * The step this device's own last successful upload moved `serverVersion`
   * through (`from` → `to`). A write queued while that upload was in flight
   * read `from`; if the row still holds `to`, nothing else touched the server
   * row in between, so that write may move to `to` (MYK9-770). Any other
   * change of `serverVersion` breaks the `to` match and switches this off.
   */
  lastOwnUpload?: { from: number; to: number };
  conflict?: ReplicationConflictSnapshot<T>; // Persisted conflict snapshot
  /**
   * The auth user whose session wrote this row (a sync download, or a local
   * write), on tables that keep rows per account (MYK9-1133). A reader of such a
   * table sees only its own account's rows; a row with no owner (written before
   * this field existed) is visible to nobody until a sync rewrites it.
   */
  ownerAuthUserId?: string;
}

/**
 * Sync status for a row
 */
export type SyncStatus = 'synced' | 'pending' | 'conflict' | 'error';

/**
 * Truthful result for an all-rows read from a replicated table.
 *
 * `ok: true` with zero rows confirms an empty readable table. `ok: false`
 * means the local replica could not be read; callers must not treat it as an
 * empty dataset.
 */
export type ReplicatedReadResult<T> =
  { ok: true; rows: T[]; error: null } | { ok: false; rows: []; error: unknown };

/**
 * Per-scope sync state.
 *
 * A replicated table can be synced under multiple `SyncScope.value`s — e.g.
 * `entries` syncs globally (scope `''`, no `show_id` filter) from the provider
 * AND per-show from show-day pages. The incremental watermark and row count are
 * scope-specific: if they were shared, a sync under scope B would push scope A's
 * `since` past rows A hasn't seen yet, silently dropping them from A's view until
 * the next forced full sync. These fields live per-scope to prevent that.
 */
export interface ScopeSyncState {
  /** Max-observed incremental watermark for this scope (ms epoch). */
  lastIncrementalSyncAt: number;
  /** Rows cached for this scope at the last successful sync. */
  totalRows?: number;
  /** Server-reported rows visible to this scope at the last successful sync. */
  expectedRemoteRows?: number;
  /**
   * The auth user whose session performed the last successful sync of this
   * scope (MYK9-1133). Replicas survive sign-out (MYK9-202), so a scope's rows
   * belong to whoever synced them. Absent on a scope synced by a build that did
   * not stamp, or by a sync whose identity could not be settled; readers treat
   * both as "not this account's".
   */
  syncedByAuthUserId?: string;
}

/**
 * Sync metadata per table
 */
export interface SyncMetadata {
  tableName: string;
  lastFullSyncAt: number;
  /**
   * Table-global incremental watermark. Used for unscoped syncs (scope.value
   * `undefined`). Scoped syncs read/write `scopes[scope.value]` instead — see
   * {@link ScopeSyncState}.
   */
  lastIncrementalSyncAt: number;
  totalRows?: number; // Total rows cached
  /** Server-reported rows visible at the last successful sync. */
  expectedRemoteRows?: number;
  /** Scoped reads only: {@link ScopeSyncState.syncedByAuthUserId} of the projected scope. */
  syncedByAuthUserId?: string;
  syncStatus?: 'idle' | 'syncing' | 'error';
  errorMessage?: string | undefined;
  conflictCount?: number;
  pendingMutations?: number;
  /**
   * Per-(scope.value) watermark + row count. Keyed by `SyncScope.value`. Absent
   * for tables only ever synced unscoped. Populated lazily on first scoped sync.
   */
  scopes?: Record<string, ScopeSyncState>;
}

/**
 * Pending mutation queue item
 */
export interface PendingMutation {
  id: string; // UUID for mutation
  /** Auth user that created this durable write. Optional only for legacy rows
   *  persisted before owner isolation shipped; new mutations require it. */
  authUserId?: string;
  /** True when `authUserId` was a passcode (anonymous) session at enqueue time
   *  (MYK9-1205). Only such rows can be adopted by a later anonymous session for
   *  the same show. Absent on rows queued before the stamp existed: never adoptable. */
  ownerIsAnonymous?: boolean;
  /** The show a ringside RPC mutation belongs to, stamped at enqueue (MYK9-1205).
   *  Scopes adoption to the show a fresh passcode claim covers. Absent: never adoptable. */
  showId?: string;
  /** Which passcode claim queued a ringside RPC mutation (role and judge), stamped at enqueue
   *  (MYK9-2009). A new session adopts a dead letter only from the SAME claim, so one judge's
   *  refused scores are never handed to another judge on a shared device. */
  ringsideClaim?: string;
  tableName: string;
  operation: MutationOperation;
  rowId: string; // ID of affected row
  data: Record<string, unknown>; // Mutation data (generic object)
  /** Exact DB payload keys present when this mutation was first queued. Rebuilds
   *  use this to preserve deliberately supplied fields that an adapter normally
   *  omits from full-row resends. Optional for legacy persisted mutations; table
   *  adapters may identify omitted keys that must remain server-wins. */
  explicitDataKeys?: string[];
  timestamp: number; // When mutation was queued
  retries: number; // Retry attempts
  status: MutationStatus;
  error?: string; // Last error message
  /**
   * Why a mutation moved to the failed-mutation store. Preserved with the dead
   * letter so user-facing recovery does not have to parse display text.
   */
  failureKind?: 'authorization' | 'permanent' | 'max-retries';

  /** Causal dependency tracking */
  dependsOn?: string[]; // IDs of mutations that must complete before this one
  sequenceNumber?: number; // Global sequence for ordering

  /** OCC precondition: the server-side `version` column value when this mutation
   *  was queued. UPDATE carries WHERE version = serverVersion so a concurrent
   *  server write (version bumped by trigger) causes 0-row rejection rather than
   *  silent last-write-wins. Absent on INSERT/DELETE or legacy queued mutations. */
  serverVersion?: number;

  /** The local row revision (`ReplicatedRow.version`) this mutation's own dirty
   *  write produced. Discard reverts the row only while the row still holds this
   *  revision, so a newer local edit, queued or not, is never undone (MYK9-1076).
   *  Absent when the mutation was queued without a paired dirty write. */
  rowRevision?: number;

  /** @internal Set by MutationManager; do not read or mutate externally. */
  nextRetryAt?: number;

  /** @internal Count of transport-class failures (fetch TypeError, timeout, abort). Drives
   *  backoff growth only; never counts toward `maxRetries`, so a venue Wi-Fi drop cannot
   *  dead-letter a write (MYK9-1474). Absent on legacy persisted mutations (treated as 0). */
  transportRetries?: number;

  /** @internal Count of OCC (version-conflict) rejections for this mutation.
   *  Drives exponential backoff on the conflict path so an unresolved conflict
   *  is throttled (not dead-lettered — it stays queued for user reconciliation).
   *  Distinct from `retries`, which governs the dead-lettering retry cap. */
  occRetries?: number;

  /** When the mutation was moved to the failed_mutations store (permanent failure) */
  failedAt?: number;

  /**
   * Optional: apply this mutation through a SECURITY DEFINER RPC instead of the
   * direct table path. Existing UPDATE callers use `fields`; RPC-backed creates
   * can provide full `args`.
   */
  rpc?: {
    /** RPC function name, e.g. `ringside_update_entry`. */
    name: string;
    /** Delta payload passed as the RPC's `p_fields` argument. */
    fields?: Record<string, unknown>;
    /** Exact RPC argument object. If omitted, the legacy entry-update shape is used. */
    args?: Record<string, unknown>;
    /** When true, a UUID/string RPC return must match `rowId` or the mutation fails. */
    expectRowId?: boolean;
    /**
     * The RPC's row-id parameter for the default `fields` shape (e.g. `p_class_id`).
     * Defaults to `p_entry_id`. Unlike baked `args`, the default shape re-reads
     * `serverVersion` at upload, so an OCC rebase reaches the RPC.
     */
    idParam?: string;
  };
}

/**
 * Mutation operation types
 */
export const MUTATION_OPERATIONS = ['INSERT', 'UPDATE', 'DELETE', 'BATCH_UPDATE'] as const;
export type MutationOperation = (typeof MUTATION_OPERATIONS)[number];

/** Successful upload identity only — never expose the mutation payload to listeners. */
export interface UploadedMutation {
  tableName: string;
  rowId: string;
  operation: MutationOperation;
  rpcName?: string;
}

export interface UploadCompleteEventDetail {
  tables: string[];
  count: number;
  /** Optional for compatibility with older event producers. */
  mutations?: UploadedMutation[];
}

/**
 * Mutation processing status
 */
export type MutationStatus = 'pending' | 'syncing' | 'failed' | 'success';

/**
 * Sync result returned from sync operations
 */
export interface SyncResult {
  tableName: string;
  success: boolean;
  operation: SyncOperation;
  rowsAffected: number; // Rows inserted/updated/deleted
  conflictsResolved?: number;
  duration: number; // Milliseconds
  error?: string; // Error message if failed
  /** The `since` watermark (epoch ms) used for this fetch. Observability only. */
  since?: number;
  /** True when this sync ran a full re-sync because the local replica was empty
   *  despite metadata indicating it previously held rows — an unexpected eviction
   *  worth logging (it is the silent failure mode the watermark fix guards). */
  recoveredFromEmptyReplica?: boolean;
  /** Set when the Phase-1 mutation upload rejected but the download proceeded.
   *  `success` still reflects the download, but pending local writes remain
   *  unsynced — callers must not treat this as a fully healthy sync. */
  uploadError?: string;
  /**
   * Set (with `success: false`) when a full download left this device short of
   * the server's count, confirmed by a second count (MYK9-2254). The app reports it.
   */
  shortReplica?: ShortReplicaReport;
}

/** A scope whose full download came back short of the server's count. */
export interface ShortReplicaReport {
  tableName: string;
  scope: string | undefined;
  serverCount: number;
  deviceCount: number;
}

/**
 * Sync operation types
 */
export type SyncOperation =
  'full-sync' | 'incremental-sync' | 'INSERT' | 'UPDATE' | 'DELETE' | 'BATCH_UPDATE';

/**
 * Sync options for controlling sync behavior
 */
export interface SyncOptions {
  /** Force full sync even if incremental would be used */
  forceFullSync?: boolean;
  /** Skip uploading local mutations first */
  skipMutationUpload?: boolean;
  /** Priority level for this sync */
  priority?: 'critical' | 'high' | 'medium' | 'low';
  /** License key for multi-tenant filtering */
  licenseKey?: string;
  /**
   * Cancels this sync (MYK9-1624). The remote reads are released and nothing is
   * written, deleted or stamped from the moment it aborts.
   */
  signal?: AbortSignal;
  /**
   * MYK9-3017: this table's share of the pass's one "what changed?" probe. With it, an
   * incremental sync whose last read has settled skips the delta read when nothing the caller
   * can read moved (`changeProbeSkip.ts`). Absent, the table reads as before.
   */
  changeProbe?: ChangeProbeAnswer;
}

/**
 * Performance report for replication system
 */
export interface PerformanceReport {
  cacheHitRate: string; // e.g., "95.2%"
  avgSyncDuration: string; // e.g., "234ms"
  conflictsResolved: number;
  mutationSuccessRate: number; // 0-100
  storageUsedMB: string; // e.g., "12.4"
  tablesReplicated: number;
}

/**
 * Sync progress event (for UI progress indicators)
 */
export interface SyncProgress {
  tableName: string;
  operation: 'full-sync' | 'incremental-sync' | 'upload-mutations';
  processed: number; // Items processed so far
  total: number; // Total items to process
  percentage: number; // 0-100
  status?: 'synced' | 'syncing' | 'error';
}

/**
 * Sync failure notification (for error banner)
 */
export interface SyncFailure {
  count: number;
  mutations: PendingMutation[];
  message: string;
}

/**
 * Conflict resolution strategy
 */
export type ConflictStrategy =
  | 'last-write-wins' // Compare timestamps
  | 'server-authoritative' // Server always wins
  | 'client-authoritative' // Client always wins
  | 'field-level-merge'; // Merge specific fields

/**
 * Result of a conflict resolution operation
 */
export interface ConflictResolutionResult<T> {
  resolvedEntity: T;
  strategy: ConflictStrategy;
  hadConflict: boolean;
  conflictingFields?: string[];
  automatic: boolean;
}

/**
 * Context for resolving a conflict
 */
export interface ResolutionContext {
  userId?: string;
  userRole?: string;
  userPermissions?: string[];
  timestamp: Date;
  deviceId?: string;
}

/**
 * Detailed conflict object for history and manual resolution
 */
export interface Conflict<T = any> {
  id: string;
  entityId: string;
  entityType?: string;
  localData: T;
  remoteData: T;
  baseData?: T;
  localTimestamp?: number;
  remoteTimestamp?: number;
  detectedAt: Date;
  status: 'pending' | 'resolved' | 'ignored';
  resolution?: {
    strategy: ConflictStrategy;
    resolvedEntity: T;
    resolvedAt: Date;
    resolvedBy?: string;
  };
}

/**
 * Strategy for field-level authority
 */
export interface FieldAuthority {
  /** Fields where server is authoritative (e.g., scores, placements) */
  serverFields: string[];

  /** Fields where client is authoritative (e.g., check-in status, UI state) */
  clientFields: string[];
}

/**
 * Table query filter
 */
export interface TableFilter<T = Record<string, unknown>> {
  field: keyof T;
  operator: '=' | '!=' | '>' | '<' | '>=' | '<=' | 'in' | 'like';
  value: string | number | boolean | string[];
}

/**
 * Table query options
 */
export interface QueryOptions<T = Record<string, unknown>> {
  filters?: TableFilter<T>[];
  orderBy?: keyof T;
  orderDirection?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

/**
 * Cache statistics for a table
 */
export interface CacheStats {
  rowCount: number;
  sizeBytes: number;
  sizeMB: number;
  oldestAccess: number;
  newestAccess: number;
  dirtyCount: number;
}
