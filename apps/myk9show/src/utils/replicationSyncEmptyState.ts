import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';

type SyncStatus = ReplicationSyncContextValue['status'];

const PENDING_TABLE_STATUSES = new Set(['idle', 'syncing']);

/**
 * Is a caller still waiting for replicated data that may yet arrive?
 *
 * Callers gate a loading skeleton on this, so the answer has to mean "something
 * is coming" — not merely "nothing has happened yet".
 *
 * MYK9-365: those are not the same thing offline. `ReplicationSyncProvider`
 * returns early when `!isOnline` WITHOUT touching `tablesStatus`, so every table
 * sits at its initial `'idle'` for as long as the device has no signal. Reading
 * `'idle'` as pending therefore meant pending *forever*: an exhibitor who cold
 * booted at a venue got an animated skeleton with no text in it, permanently,
 * with their entries already in IndexedDB underneath. The connectivity test
 * belongs here rather than at each call site — it was hand-rolled correctly at
 * two of five call sites and missed at the other three, which is how the same
 * skeleton reached My Shows and both at-show entry lists.
 *
 * A table left at `'error'` is deliberately NOT pending: the sync ran and
 * failed, which is an answer. Only `'idle'`/`'syncing'` are open questions.
 */
export function areReplicationTablesPendingFirstSync(
  status: SyncStatus,
  tableNames: readonly string[]
): boolean {
  // Offline there is nothing to wait for: a run cannot finish and the device has
  // what it has. Checked BEFORE `isSyncing`, which a pass stuck on a dead
  // connection leaves true (that cleanup is MYK9-1550). Let the caller render
  // what it has, or its own offline/unknown state.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  // Online, a run that is genuinely underway is a bounded wait with a real end, but only for the
  // tables the caller reads. MYK9-2906: the pass publishes each table as it lands, so a screen
  // whose own tables are 'success' stops waiting on unrelated slow ones (armbands, waitlist). A
  // table at 'error' still waits while a pass retries it.
  if (status.isSyncing) return tableNames.some(name => status.tablesStatus[name] !== 'success');

  return tableNames.some(tableName => PENDING_TABLE_STATUSES.has(status.tablesStatus[tableName]));
}
