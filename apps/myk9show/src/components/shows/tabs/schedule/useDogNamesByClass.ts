import { useMemo } from 'react';
import { useDogsByOwnerQuery } from '@/hooks/queries/useDogsDatabase';
import { useAuthContext } from '@/hooks/useAuthContext';
import { isActiveSubmittedEntryStatus } from '@/services/entryDisplay/entryDisplaySelectors';
import {
  toSubmittedEntryProjectionRow,
  type SubmittedEntryDbRow,
} from '@/features/exhibitor-entry/submittedEntryProjection';

/** Which of the viewer's dogs are in each class, by call name. */
export function dogNamesByClass(
  rows: readonly SubmittedEntryDbRow[],
  names: ReadonlyMap<string, string>
): Map<string, string[]> {
  const byClass = new Map<string, string[]>();
  for (const raw of rows) {
    const row = toSubmittedEntryProjectionRow(raw);
    if (!row || row.deletedAt) continue;
    if (!isActiveSubmittedEntryStatus(row.status, row.checkInStatus)) continue;
    // The entry carries its dog's name, which covers a dog this account handles but does not own.
    const name =
      (typeof raw.dog_call_name === 'string' && raw.dog_call_name) || names.get(row.dogId);
    if (!name) continue;
    const list = byClass.get(row.classId) ?? [];
    if (!list.includes(name)) byClass.set(row.classId, [...list, name]);
  }
  return byClass;
}

export function useDogNamesByClass(
  rows: readonly SubmittedEntryDbRow[]
): ReadonlyMap<string, readonly string[]> {
  const { userWithRoles, personId } = useAuthContext();
  const ownerId = userWithRoles?.databaseUserId ?? personId;
  // The same read the page's own entry projection makes, so it costs nothing more.
  const { data } = useDogsByOwnerQuery(ownerId ?? '', Boolean(ownerId));
  return useMemo(
    () =>
      dogNamesByClass(
        rows,
        new Map((data ?? []).map(dog => [String(dog.id), String(dog.call_name || dog.name || '')]))
      ),
    [rows, data]
  );
}
