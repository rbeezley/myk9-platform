/**
 * MYK9-3666: the server's spots left as staff are held to them, for the class and Payment steps of Add entry.
 * `useClassAvailability` names one judge per class and the online figure; a staff entry is held to
 * every judge and may use the spots reserved for mail-in entries. Nested under the availability key
 * so whatever refreshes that refreshes this.
 */
import { useQuery } from '@tanstack/react-query';
import { classAvailabilityQueryKey } from '@/hooks/classAvailabilityQueryKey';
import { staffLimitsFromServer, type CapacityLimits } from '@/features/registration/entryCapacity';
import { fetchJudgeDayAvailability } from './useCartCapacity';

export interface StaffCapacity {
  limits: CapacityLimits;
  /** The classes whose waitlist can be joined now. */
  waitlistClassIds: ReadonlySet<string>;
}

export function useStaffCapacity(
  showId: string,
  enabled: boolean
): {
  capacity: StaffCapacity | undefined;
  isLoading: boolean;
  isFetching: boolean;
  failed: boolean;
  retry: () => void;
} {
  const { data, isError, isLoading, isFetching, refetch } = useQuery({
    queryKey: [...classAvailabilityQueryKey(showId), 'staff'],
    queryFn: async () => {
      const rows = await fetchJudgeDayAvailability(showId);
      return {
        limits: staffLimitsFromServer(rows),
        waitlistClassIds: new Set(rows.filter(row => row.allow_waitlist).map(row => row.class_id)),
      };
    },
    enabled: enabled && Boolean(showId),
    // Asked again on Payment, and by every new entry: spots go while she types.
    staleTime: 0,
  });
  // A failed read keeps the last answer in the cache; that answer is no longer known to be true.
  return {
    capacity: isError ? undefined : data,
    isLoading,
    isFetching,
    failed: isError,
    retry: () => void refetch(),
  };
}
