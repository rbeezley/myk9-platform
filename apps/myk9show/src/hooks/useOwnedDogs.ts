import { useMemo } from 'react';
import { useDogsByOwnerQuery } from '@/hooks/queries/useDogsDatabase';
import type { OwnableDog } from '@/utils/dogOwnership';

/**
 * The dogs one person owns, and nothing else (MYK9-2975).
 *
 * For a caller that only asks "which dogs are this person's" (the message subscription, the
 * exhibitor entry projection). `useDogStoreCompat` reads the role's WHOLE roster for those, which
 * for staff is every dog on the system with its registrations and owners, downloaded on every
 * page; a cold secretary device spent most of its first sync on it.
 */
export function useOwnedDogs(ownerId: string | null | undefined): OwnableDog[] {
  const { data } = useDogsByOwnerQuery(ownerId ?? '', Boolean(ownerId));
  return useMemo(
    () =>
      (data ?? []).map(row => ({
        id: String(row.id),
        ownerId: typeof row.owner_id === 'string' ? row.owner_id : null,
      })),
    [data]
  );
}
