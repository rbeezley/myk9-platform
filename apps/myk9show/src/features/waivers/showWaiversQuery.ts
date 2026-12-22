/**
 * The wizard's read of a show's waivers. Every read through here leaves a copy on this device,
 * which an offline desk ticks from (MYK9-3109).
 */
import { useQuery } from '@tanstack/react-query';
import { cacheStrategies, queryKeys } from '@/lib/queryClient';
import { fetchShowWaivers, type ShowWaiver } from './clubWaivers';
import { rememberShowWaivers, showWaiverListKey } from './knownShowWaivers';

export async function fetchAndRemember(
  showId: string,
  signal?: AbortSignal
): Promise<ShowWaiver[]> {
  const key = showWaiverListKey(showId);
  const list = await fetchShowWaivers(showId, signal);
  rememberShowWaivers(showId, list, key);
  return list;
}

export function showWaiversQueryOptions(showId: string) {
  return {
    queryKey: queryKeys.showWaivers(showId),
    queryFn: () => fetchAndRemember(showId),
    ...cacheStrategies.moderate,
  };
}

/** A manager opening the show online leaves its waivers on this device. */
export function useWarmShowWaivers(showId: string | undefined, enabled: boolean): void {
  useQuery({ ...showWaiversQueryOptions(showId ?? ''), enabled: enabled && !!showId });
}
