import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';

const CLASS_DATA_TABLES = ['shows', 'trials', 'classes'] as const;

/**
 * An empty picker is only a statement about the SHOW when a read actually reached the device.
 *
 *  - The first sync errored (venue wifi that associates but does not carry).
 *    `areReplicationTablesPendingFirstSync` counts only 'idle'/'syncing', so 'error' reads as
 *    settled, and `getAll()` catches every read failure and returns [] (ReplicatedTableQuery.ts),
 *    so `error` is null as well.
 *  - Persisted per-scope metadata (`classDataHydration`) does not prove every remote trial/class
 *    row is present. Process-local table status is ignored because it resets on every cold boot.
 *
 * MYK9-2917: the same persisted proof answers online and offline. A show whose classes are not
 * proven to be on the device is "not loaded", never "no classes"; while the show's own download
 * (or the proof re-read after it) is still running, the empty state waits behind the skeleton.
 */
export function getClassDataProof(options: {
  tablesStatus: ReplicationSyncContextValue['status']['tablesStatus'];
  classDataHydration: 'not-needed' | 'checking' | 'hydrated' | 'incomplete';
  isOnline: boolean;
  showDownloadRunning: boolean;
}) {
  const { tablesStatus, classDataHydration, isOnline, showDownloadRunning } = options;
  const classSyncFailed = CLASS_DATA_TABLES.some(table => tablesStatus[table] === 'error');
  return {
    classSyncFailed,
    classDataNeverReachedDevice: classSyncFailed || classDataHydration !== 'hydrated',
    // A proven-empty show stays on screen while a return visit refreshes it (INTENT s.226); the
    // wait covers missing proof only. An older app-wide error never skips this show's own download.
    isAwaitingClassProof:
      isOnline &&
      classDataHydration !== 'hydrated' &&
      (showDownloadRunning || classDataHydration === 'checking'),
  };
}
