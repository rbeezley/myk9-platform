/**
 * Who owns each waiting dog (MYK9-3712), so a secretary knows whom to contact. Read the way the
 * Waitlist Report reads names: the replica's dog, then the offline-aware people lookup. A name that
 * cannot be read is simply absent.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useHandlerPeopleRevisionChange,
  useReplicaNotices,
} from '@/hooks/queries/useReplicaNotices';
import { loadHandlerPeople } from '@/services/database/entries/handlerHydration';
import { replicatedDogsTable } from '@/services/replication/ReplicatedDogsTable';

const OWNER_NAMES_KEY = ['waitlist-owner-names'] as const;
const NOTICE_SOURCES = [replicatedDogsTable];

async function loadOwnerNames(dogIds: readonly string[]): Promise<Record<string, string>> {
  const dogs = await Promise.all(dogIds.map(id => replicatedDogsTable.getDogById(id)));
  const ownerIds = dogs.map(dog => dog?.ownerId ?? '');
  const people = await loadHandlerPeople(ownerIds);
  return Object.fromEntries(
    dogIds.flatMap((dogId, i) => {
      const person = people.get(ownerIds[i]!);
      const name = [person?.first_name, person?.last_name].filter(Boolean).join(' ').trim();
      return name ? [[dogId, name]] : [];
    })
  );
}

export function useWaitlistOwnerNames(dogIds: readonly string[]): Record<string, string> {
  const ids = [...new Set(dogIds)].sort();
  const queryClient = useQueryClient();
  // The first answer may be what the device already had: read again when a dog changes or the
  // people finish loading.
  const reread = () => void queryClient.invalidateQueries({ queryKey: OWNER_NAMES_KEY });
  useReplicaNotices(ids.length > 0, NOTICE_SOURCES, reread);
  useHandlerPeopleRevisionChange(reread);
  const { data } = useQuery({
    queryKey: [...OWNER_NAMES_KEY, ids],
    queryFn: () => loadOwnerNames(ids),
    enabled: ids.length > 0,
    // Both reads answer from the device when offline.
    networkMode: 'always',
    // A dog joining the queue changes the key; keep the names already shown.
    placeholderData: previous => previous,
  });
  return data ?? {};
}
