/**
 * The one dog search of the Waitlist tab, for the waiting queues and the Offered group alike:
 * part of the call name or of a registered name (MYK9-3525). Filtering is for display only: the
 * spot calculation reads the unfiltered lists.
 */

import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { logger } from '@/services/LoggingService';
import { getRegisteredNamesByDog } from '@/services/database/waitlists';
import type { WaitlistEntry, WaitlistOffer } from './types';

export function useWaitlistDogSearch(
  queryKeyPrefix: readonly unknown[],
  listed: readonly (WaitlistEntry | WaitlistOffer)[],
  searchTerm: string,
  readOptions: Record<string, unknown>
) {
  const dogIds = [...new Set(listed.map(row => row.dog_id))].sort();
  const { data: registeredNames } = useQuery({
    queryKey: [...queryKeyPrefix, 'registered-names', dogIds],
    queryFn: async () => {
      try {
        return await getRegisteredNamesByDog(dogIds);
      } catch (error) {
        // The lists stay usable: the search still matches call names.
        logger.error('Error loading registered names:', 'secretary', {}, error as Error);
        throw error;
      }
    },
    enabled: dogIds.length > 0,
    ...readOptions,
  });

  return useCallback(
    ({ dog, dog_id }: WaitlistEntry | WaitlistOffer) => {
      const search = searchTerm.toLowerCase();
      return (
        !search ||
        [dog?.call_name, dog?.name, ...(registeredNames?.get(dog_id) ?? [])].some(name =>
          name?.toLowerCase().includes(search)
        )
      );
    },
    [searchTerm, registeredNames]
  );
}
