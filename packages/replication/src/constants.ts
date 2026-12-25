/**
 * Replication System Constants
 *
 * Centralized configuration for timing, limits, and thresholds
 * used throughout the replication system.
 */

// ==================== Database Configuration ====================

/** Database name for local IndexedDB storage */
export const DB_NAME = 'myK9_Replication';

/**
 * Database schema version (v8, MYK9-616: dropped the unread `data.*` indexes;
 * v9, MYK9-788: added the read `tableName_showId` index; v10, MYK9-1366: added the
 * read `tableName_classId` and `tableName_trialId` indexes)
 */
export const DB_VERSION = 10;

// ==================== Batch Operations ====================

/** Maximum chunk size for batch operations */
export const MAX_CHUNK_SIZE = 100;

// ==================== Sync Engine ====================

/** Interval between sync attempts when online (milliseconds) */
export const SYNC_INTERVAL_MS = 60000; // 60 seconds

// ==================== Debouncing & Throttling ====================

/** Debounce time for listener notifications (milliseconds) */
export const NOTIFY_DEBOUNCE_MS = 100;

// ==================== Initialization ====================

/** Timeout for database initialization (milliseconds) */
export const DB_INIT_TIMEOUT_MS = 15000; // 15 seconds

/** Delay before retry after initialization failure (milliseconds) */
export const INIT_RETRY_DELAY_MS = 50;

/** Timeout for getAll() operations (milliseconds) */
export const GET_ALL_TIMEOUT_MS = 15000; // 15 seconds

/** Number of consecutive failures before circuit breaker trips */
export const CIRCUIT_BREAKER_THRESHOLD = 3;

// ==================== Optimistic Updates ====================

/** Maximum retries for optimistic update conflicts */
export const MAX_OPTIMISTIC_UPDATE_RETRIES = 3;
