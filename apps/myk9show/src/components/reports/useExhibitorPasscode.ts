import { useQuery } from '@tanstack/react-query';
import { fetchShowAccessCodes } from '@/components/secretary/fetchShowAccessCodes';
import { readinessOf } from '@/hooks/queries/reportReadiness';

/** A printout never waits on a stalled connection longer than this. */
const READ_TIMEOUT_MS = 8000;

/**
 * The show's exhibitor passcode, for the printouts that carry it (MYK9-3465). Online-only:
 * offline, refused or timed out leaves `code` undefined and the printout carries no code.
 * Codes can be regenerated at any time, so a cached one is never printed.
 */
export function useExhibitorPasscode(showId: string | undefined, enabled: boolean) {
  const query = useQuery({
    queryKey: ['report-exhibitor-passcode', showId ?? ''] as const,
    queryFn: async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Show code read timed out')), READ_TIMEOUT_MS);
      });
      try {
        const { data, error } = await Promise.race([
          fetchShowAccessCodes(showId as string),
          timeout,
        ]);
        if (error) throw new Error(error.message);
        return data?.find(row => row.role === 'exhibitor')?.passcode ?? null;
      } finally {
        clearTimeout(timer);
      }
    },
    enabled: enabled && Boolean(showId),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });

  // A saved code may since have been regenerated, so it counts only once the read in front
  // of it has finished: not while reading again, nor while an offline read sits paused.
  const isCurrent = enabled && query.fetchStatus === 'idle' && !query.isError;

  return {
    code: isCurrent ? (query.data ?? undefined) : undefined,
    /** Any read in flight: the printout must not be produced yet. */
    isReading: query.isFetching,
    /** The first read is in flight. A paused (offline) read is not: it will print no code. */
    isFirstRead: query.isLoading,
    /** A failed or offline read settles: the printout goes out without a code, never blocked. */
    readiness: readinessOf(query, {
      hasData: query.data !== undefined || query.isError || query.fetchStatus === 'paused',
      isError: false,
    }),
    refetch: query.refetch,
  };
}
