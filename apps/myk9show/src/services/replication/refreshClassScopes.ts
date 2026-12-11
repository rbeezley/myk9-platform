/**
 * Refresh the class replica after a class write (MYK9-2933).
 *
 * An unscoped class sync leaves completed shows out while `features.replicationSkipPastShows`
 * is on, so a class edited on a completed show would keep its old values in every
 * replica-backed view. After the unscoped pass, this also syncs the edited classes' own trial
 * scopes (a scoped pass is never filtered). Throws like `sync` does; callers keep their
 * best-effort handling.
 */
import { features } from '@/config/features';
import { replicatedClassesTable } from './ReplicatedClassesTable';

export async function refreshClassScopes(
  classIds: readonly string[],
  knownTrialId?: string
): Promise<void> {
  await replicatedClassesTable.sync('');
  if (!features.replicationSkipPastShows) return;
  const trialIds = new Set<string>();
  if (knownTrialId) trialIds.add(knownTrialId);
  for (const classId of classIds) {
    const row = await replicatedClassesTable.getClassById(classId);
    if (row?.trialId) trialIds.add(row.trialId);
  }
  for (const trialId of trialIds) await replicatedClassesTable.sync(trialId);
}
