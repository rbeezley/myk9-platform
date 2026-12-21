import { buildShowArmbandMaps, resolveEntryArmband } from '@/features/_shared/entryArmband';
import { replicatedArmbandsTable, replicatedEntriesTable } from '@/services/replication';

/**
 * Whether an entry this screen shows has no armband on this device (MYK9-3338). Entry rows carry
 * their own armband, so the armbands replica only fills gaps: with none, a download changes
 * nothing on screen. An unreadable replica counts as a gap. No class ids means the whole show.
 */
export async function lacksAnArmband(
  showId: string,
  classIds: ReadonlySet<string>
): Promise<boolean> {
  try {
    const [entries, armbands] = await Promise.all([
      replicatedEntriesTable.getEntriesByShow(showId),
      replicatedArmbandsTable.getByShow(showId),
    ]);
    const maps = buildShowArmbandMaps(armbands);
    return entries.some(
      entry =>
        // MYK9-2477: a soft-deleted row is never listed, so its missing number shows nowhere.
        (entry.deletedAt ?? entry.deleted_at) == null &&
        (classIds.size === 0 || classIds.has(entry.classId ?? '')) &&
        resolveEntryArmband(entry, maps) === null
    );
  } catch {
    return true;
  }
}
