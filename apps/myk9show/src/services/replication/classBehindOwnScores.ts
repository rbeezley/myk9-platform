/**
 * MYK9-3796: the server derives a class's status from its entries, so a pull taken
 * while this device's scores are still landing reads `in_progress` against a queued
 * "Mark class complete". That is not another person's change, and must not ask the
 * judge to choose.
 *
 * Only that shape is waived, and only until the server has caught up: a status a
 * person set (`manual`) still asks, and so does a class still not complete once the
 * server counts every score this device holds (a dog added or un-pulled elsewhere).
 */
import { logger } from '@myk9/core';
import { foldClassStatus, type ReplicatedClass } from './replicatedClassRow';

export async function isClassBehindOwnScores(
  { fields, local, remote }: { fields: string[]; local: ReplicatedClass; remote: ReplicatedClass },
  unsentEntryIds: () => Promise<ReadonlySet<string>>
): Promise<boolean> {
  if (fields.length !== 1 || fields[0] !== 'classStatus') return false;
  if (foldClassStatus(local.classStatus ?? '') !== 'completed') return false;
  if (foldClassStatus(remote.classStatus ?? '') !== 'in_progress') return false;
  if (remote.statusSource === 'manual') return false;

  try {
    const { replicatedEntriesTable } = await import('./ReplicatedEntriesTable');
    const entries = await replicatedEntriesTable.getEntriesByClass(local.id);
    const unsent = await unsentEntryIds();
    if (entries.some(entry => unsent.has(entry.id))) return true;
    // Counted as the server counts `classes.scored_count`.
    const scoredHere = entries.filter(entry => entry.isScored && !entry.deletedAt).length;
    return (remote.scoredCount ?? 0) < scoredHere;
  } catch (error) {
    // Unreadable entries prove nothing: ask, as before.
    logger.warn(`[classes] Could not check class ${local.id} against its scores`, error);
    return false;
  }
}
