/**
 * MYK9-3666: the server's spots left as staff are held to them, for the class step of Add entry.
 * `useClassAvailability` names one judge per class and the online figure; a staff entry is held to
 * every judge and may use the spots reserved for mail-in entries. Nested under the availability key
 * so whatever refreshes that refreshes this.
 */
import { useQuery } from '@tanstack/react-query';
import { classAvailabilityQueryKey } from '@/hooks/classAvailabilityQueryKey';
import { staffLimitsFromServer } from '@/features/registration/entryCapacity';
import { fetchJudgeDayAvailability } from './useCartCapacity';

export function useStaffCapacity(showId: string, enabled: boolean) {
  const { data, isLoading } = useQuery({
    queryKey: [...classAvailabilityQueryKey(showId), 'staff'],
    queryFn: async () => staffLimitsFromServer(await fetchJudgeDayAvailability(showId)),
    enabled: enabled && Boolean(showId),
    // Asked again on Payment, and by every new entry: spots go while she types.
    staleTime: 0,
  });
  return { limits: data, isLoading };
}
