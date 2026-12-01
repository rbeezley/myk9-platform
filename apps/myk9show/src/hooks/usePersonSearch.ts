import { useMemo } from 'react';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { useDebounce } from '@myk9/scoring-ui';
import { searchUsers } from '@/services/database/users';
import { mapDatabaseToUser } from '@/services/mappers/userMappers';
import type { User } from '@/types/user-types';
import { PEOPLE_PICKER_MIN_SEARCH_LENGTH } from '@/pages/club-admin/peoplePickerFilter';

/** Venue wifi can report online and still stall: past this the server search counts as failed. */
export const PERSON_SEARCH_DEADLINE_MS = 4000;

const NO_PEOPLE: readonly User[] = [];

async function searchWithDeadline(term: string): Promise<User[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('person search timed out')),
      PERSON_SEARCH_DEADLINE_MS
    );
  });
  try {
    const { data, error } = await Promise.race([searchUsers(term), deadline]);
    if (error) throw error;
    return data.map(row => mapDatabaseToUser(row as Record<string, unknown>));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The people a typed search finds: the ones this device already holds, plus (online) the
 * server's answer for the same text, the way the dog search in the entry form works (MYK9-2647).
 * `incomplete` is true whenever the list may be missing someone: offline, a failed or timed-out
 * server search, or a saved directory that came back short.
 */
export function usePersonSearch(
  search: string,
  localPeople: readonly User[],
  directoryIncomplete: boolean
) {
  const term = search.trim();
  const debounced = useDebounce(term, 300);
  const online = onlineManager.isOnline();
  const enabled = online && debounced.length >= PEOPLE_PICKER_MIN_SEARCH_LENGTH;
  const query = useQuery({
    queryKey: ['person-picker', 'search', debounced.toLowerCase()],
    queryFn: () => searchWithDeadline(debounced),
    enabled,
    staleTime: 60_000,
    retry: false,
  });

  const settled = enabled && debounced === term && !query.isFetching;
  const serverFailed = settled && query.isError;
  const serverPeople = (settled && !query.isError && query.data) || NO_PEOPLE;

  const people = useMemo(() => {
    const byId = new Map<string, User>();
    for (const person of localPeople) byId.set(person.id, person);
    for (const person of serverPeople) if (!byId.has(person.id)) byId.set(person.id, person);
    return [...byId.values()];
  }, [localPeople, serverPeople]);

  const isSearching = enabled && (debounced !== term || query.isFetching);
  const incomplete =
    term.length >= PEOPLE_PICKER_MIN_SEARCH_LENGTH &&
    (!online || serverFailed || directoryIncomplete);
  return { people, isSearching, serverFailed, offline: !online, incomplete };
}
