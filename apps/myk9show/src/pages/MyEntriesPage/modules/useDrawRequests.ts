/**
 * MYK9-3075: the exhibitor's draw requests for My Shows, and whether this device knows they exist.
 *
 * The device remembers, per signed-in account, that a FRESH successful read found requests. Keyed
 * on the persisted auth user id, not the exhibitor profile, so it works on a cold offline start
 * before the profile resolves. Only a fresh successful read writes it: a cached or failed read
 * never clears it, so a read that could not finish cannot make the requests look gone.
 */

import { useQuery } from '@tanstack/react-query';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';
import { readPersistedAuthUserId } from '@/services/database/persistedAuthUserId';
import { drawRequestsKey, readDrawRequests, type DrawRequestLine } from './drawRequestsRead';

const flagKey = (authUserId: string) => `myk9:has-draw-requests:${authUserId}`;

export function readHasDrawRequestsFlag(): boolean {
  try {
    const id = readPersistedAuthUserId();
    return !!id && window.localStorage.getItem(flagKey(id)) === '1';
  } catch {
    return false;
  }
}

function writeHasDrawRequestsFlag(authUserId: string | null, has: boolean): void {
  try {
    const id = authUserId;
    if (!id) return;
    if (has) window.localStorage.setItem(flagKey(id), '1');
    else window.localStorage.removeItem(flagKey(id));
  } catch {
    // Storage unavailable: the flag is a hint, the read itself is still shown.
  }
}

export interface DrawRequestsState {
  exhibitorId: string | undefined;
  lines: DrawRequestLine[];
  /** The device knows requests exist but this read did not finish (failed, offline, no profile yet). */
  unavailable: boolean;
  /** Not yet known to be absent: requests exist, or the first read is still running. */
  mayHaveRequests: boolean;
  retry: () => void;
}

export function useDrawRequests(): DrawRequestsState {
  const { profile, isLoading: profileLoading, refetch: refetchProfile } = useExhibitorProfile();
  const exhibitorId = profile?.id;

  const query = useQuery({
    queryKey: drawRequestsKey(exhibitorId),
    enabled: !!exhibitorId,
    // A request filed a moment ago must show on arrival, never a cached empty list.
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async () => {
      // The account is captured before the read, so a sign-in change mid-read cannot write to
      // the other account's key.
      const authUserId = readPersistedAuthUserId();
      const lines = await readDrawRequests(exhibitorId as string);
      writeHasDrawRequestsFlag(authUserId, lines.length > 0);
      return lines;
    },
  });

  const lines = query.data ?? [];
  const knownToExist = readHasDrawRequestsFlag();
  // Fresh success is the only answer: an offline read is paused (not an error), a failed one is an
  // error, and a missing profile leaves the query disabled.
  // Settled and not answered: the profile is not loading, no read is running, and the read has not
  // succeeded (it failed, it waits offline, or there is no profile to ask with).
  const unavailable =
    lines.length === 0 && knownToExist && !profileLoading && !query.isFetching && !query.isSuccess;
  // Not yet known to be absent. A read running over a cached empty list counts too: a request filed
  // a moment ago must not flash the first-run message while the arrival read is in flight.
  const mayHaveRequests = lines.length > 0 || knownToExist || profileLoading || query.isFetching;

  return {
    exhibitorId,
    lines,
    unavailable,
    mayHaveRequests,
    retry: () => {
      // With no profile there is nothing to ask the draw table with: ask for the profile again.
      void (exhibitorId ? query.refetch() : refetchProfile());
    },
  };
}

/**
 * The unfiltered "you haven't entered any shows yet" is false while draw requests may exist. A
 * filtered empty state explains why a filter matched nothing and stays.
 */
export function holdsBackUnfilteredEmptyState(
  draw: Pick<DrawRequestsState, 'mayHaveRequests'>,
  tab: string,
  status: string
): boolean {
  return draw.mayHaveRequests && tab === 'all' && status === 'any';
}
