import { logger } from '@/services/LoggingService';
import { hasUnsyncedLocalWrite } from '@/services/database/entries/secretaryLocalPlacements';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { getScopeOwnership } from '@/services/replication/scopeAccountStamp';

/** The `entries` columns the Add entry steps read, from either copy. */
export interface ExistingEntryRow {
  id: string;
  dog_id: string | null;
  class_id: string | null;
  registration_id: string | null;
  entry_status: string | null;
  check_in_status: string | null;
  payment_status: string | null;
  handler_id: string | null;
  handler: string | null;
}

export interface DeviceEntryRow extends ExistingEntryRow {
  deleted: boolean;
  /** Carries a change the server has not acknowledged, so the server's answer lacks it. */
  unsent: boolean;
}

export interface DeviceEntries {
  rows: DeviceEntryRow[];
  /** False when the show was never downloaded here: the rows are only what was typed on it. */
  complete: boolean;
}

function text(record: Record<string, unknown>, camel: string, snake: string): string | null {
  const value = record[camel] ?? record[snake];
  return typeof value === 'string' ? value : null;
}

/**
 * The show's entries as this device holds them, including ones not sent yet (MYK9-3726).
 * Null when they cannot be read or belong to another account: that is "unknown", never "none".
 */
export async function readDeviceEntries(showId: string): Promise<DeviceEntries | null> {
  try {
    const ownership = await getScopeOwnership(replicatedEntriesTable, showId);
    if (ownership === 'foreign' || ownership === 'unreadable') return null;
    const entries = await replicatedEntriesTable.getEntriesByShow(showId);
    const rows = entries.map(entry => {
      const record = entry as unknown as Record<string, unknown>;
      return {
        id: entry.id,
        dog_id: text(record, 'dogId', 'dog_id'),
        class_id: text(record, 'classId', 'class_id'),
        registration_id: text(record, 'registrationId', 'registration_id'),
        entry_status: text(record, 'entryStatus', 'entry_status'),
        check_in_status: text(record, 'checkInStatus', 'check_in_status'),
        payment_status: text(record, 'paymentStatus', 'payment_status'),
        handler_id: text(record, 'handlerId', 'handler_id'),
        handler: entry.handler ?? null,
        deleted: Boolean(record.deletedAt ?? record.deleted_at),
        unsent: hasUnsyncedLocalWrite(entry),
      };
    });
    const moves = await replicatedEntriesTable.unsentMoveUps();
    const byId = new Map(rows.map(row => [row.id, row]));
    for (const move of moves ?? []) {
      const source = byId.get(move.sourceEntryId);
      if (!source) continue;
      byId.set(move.newEntryId, {
        ...source,
        id: move.newEntryId,
        class_id: move.targetClassId,
        entry_status: 'submitted',
        check_in_status: null,
        deleted: false,
        unsent: true,
      });
    }
    return { rows: [...byId.values()], complete: ownership === 'owned' && moves !== null };
  } catch (error) {
    logger.warn('Could not read the saved entries for class selection', 'registration', {
      showId,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
