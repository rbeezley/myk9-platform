/**
 * @myk9/replication
 *
 * Offline-first replication system for the myK9 Platform.
 *
 * This package provides:
 * - Core types for replication (ReplicatedRow, SyncMetadata, PendingMutation, etc.)
 * - Constants for timing and configuration
 * - Base classes for implementing replicated tables
 * - Database and cache management
 */

// Types
export type {
  ReplicatedRow,
  ReplicationConflictSnapshot,
  ReplicationConflictEventDetail,
  ReplicationConflictResolution,
  SyncStatus,
  SyncMetadata,
  ScopeSyncState,
  PendingMutation,
  UploadedMutation,
  UploadCompleteEventDetail,
  MutationOperation,
  MutationStatus,
  SyncResult,
  ShortReplicaReport,
  SyncOperation,
  SyncOptions,
  PerformanceReport,
  SyncProgress,
  SyncFailure,
  TableFilter,
  QueryOptions,
  CacheStats,
  ReplicatedReadResult,
} from './types';

// Conflict detection
export {
  detectDirtyRowConflict,
  type DirtyRowComparePolicy,
  type DirtyRowConflictInput,
  type DirtyRowConflictResult,
} from './conflict/detectDirtyRowConflict';

// Dependency injection interfaces
export type {
  Logger,
  DiagnosticReport,
  LogDiagnostics,
  HandleDatabaseCorruption,
  ReplicatedTableDependencies,
  DatabaseManagerDependencies,
} from './dependencies';

export { noopLogger } from './dependencies';

// Constants
export {
  // Database
  DB_NAME,
  DB_VERSION,
  // Batch Operations
  MAX_CHUNK_SIZE,
  // Sync Engine
  SYNC_INTERVAL_MS,
  // Debouncing
  NOTIFY_DEBOUNCE_MS,
  // Initialization
  DB_INIT_TIMEOUT_MS,
  INIT_RETRY_DELAY_MS,
  GET_ALL_TIMEOUT_MS,
  CIRCUIT_BREAKER_THRESHOLD,
  // Optimistic Updates
  MAX_OPTIMISTIC_UPDATE_RETRIES,
} from './constants';

// Core classes
export {
  DamagedDatabaseError,
  DatabaseManager,
  databaseManager,
  REPLICATION_STORES,
  REPLICATION_SCHEMA,
  trackTransaction,
  getActiveTransactionCount,
  waitForActiveTransactions,
} from './core/DatabaseManager';
export { onStaleSchema, getStaleSchemaLatch } from './core/staleSchema';
export type { StaleSchemaReason, StaleSchemaListener } from './core/staleSchema';
export type {
  ReplicationIndexDefinition,
  ReplicationStoreDefinition,
} from './core/DatabaseManager';

export {
  ReplicatedTableCacheManager,
  type ReplicatedTableSubscriptionOptions,
} from './core/ReplicatedTableCache';
export { ReplicatedTableBatchManager } from './core/ReplicatedTableBatch';
export { ReplicatedTable } from './core/ReplicatedTable';
export { promptTokenOf, type ConflictPromptToken } from './core/commitConflictChoice';
export {
  ShowScopedColdInsertError,
  composeRetrySetOptions,
  isColdInsertAllowed,
  QUOTA_EVICTION_RETRY_REASON,
} from './core/coldInsertGuard';
export type {
  ColdInsertGuardMode,
  ReplicatedSetOptions,
  ReplicatedSetResult,
  ReplicatedSetSkipReason,
} from './core/coldInsertGuard';
export { isQuotaExceededError, withQuotaEviction, setEvictionPlanner } from './quota-eviction';
export type { EvictionPlanner, EvictionRank } from './quota-eviction';
export {
  syncReplicatedTable,
  configureConflictSurfacing,
  countServerBackedRows,
} from './syncReplicatedTable';
export { ABORTED_SYNC_MESSAGE, abortableWait } from './abortable';
export {
  resetChangeProbeReads,
  configureChangeProbeReadStore,
  getChangeProbeEpoch,
  planDeltaReadFrom,
} from './changeProbeSkip';
export type { ChangeProbeReadStore } from './changeProbeSkip';
export type { ChangeProbeAnswer } from './changeProbeSkip';
export { SyncCacheWriter } from './syncCacheWriter';
export type { SyncDeleteAuthority } from './core/syncDeleteAuthority';
export { countCoveredRows } from './replicaCoverage';
export {
  isShortOnlyFailure,
  setShortReplicaReporter,
  type ShortReplicaObservation,
  type ShortReplicaReporter,
} from './shortReplicaReporter';
export {
  DEFAULT_REMOTE_COUNT_INTERVAL_MS,
  configureRemoteCountCadence,
  decideRemoteCount,
  recordRemoteCountPass,
  type RemoteCountDecision,
  markRealtimeReconnected,
  resetRemoteCountCadenceForTests,
  shouldCountRemoteRows,
  type RemoteCountCadenceConfig,
} from './remoteCountCadence';
export { refetchDirtyRowsById } from './refetchDirtyRowsById';
export type { RowRefetchAdapter } from './refetchDirtyRowsById';
export type {
  RemoteFetchContext,
  RemoteRowCountContext,
  SyncReplicatedTableAdapter,
  SyncReplicatedTableOptions,
  SyncScope,
} from './syncReplicatedTable';
export {
  parseUpdatedAtMs,
  REPLICATION_INCREMENTAL_BUFFER_MS,
  REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN,
} from './parseUpdatedAt';

// Mutation utilities
export {
  TimeoutError,
  withTimeout,
  abortReason,
  calculateBackoffDelay,
  backoffDelay,
  isRetryableError,
  TIMEOUT_PRESETS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_RETRIES,
  DEFAULT_BACKOFF_BASE_MS,
  MAX_BACKOFF_MS,
  BACKOFF_JITTER,
} from './mutation-utils';
export { describeError, UNKNOWN_ERROR_MESSAGE } from './error-message';

// MutationManager
export { MutationManager } from './MutationManager';
export { QueueOwnerChangedError } from './mutation-identity';
export { QUEUE_MAX_SIZE, QUEUE_WARNING_THRESHOLD } from './mutation-queue-capacity';
export type { MutationManagerOptions, MutationUploadAuthContext } from './MutationManager';
export type { DiscardResult } from './mutation-retry-commit';
export type { AdoptHeldMutationsOptions } from './mutation-adopt';

// Perf instrumentation
export { markPerf, measurePerf } from './perf';
