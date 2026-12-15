import { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { cacheStrategies, queryKeys } from '@/lib/queryClient';
import {
  allWaiversAccepted,
  fetchShowWaivers,
  recordOwnWaiverAcceptances,
  waiverAcceptanceKey,
  type ShowWaiver,
} from '@/features/waivers/clubWaivers';

export const WAIVERS_LOADING_REASON =
  'Loading the club waivers. They will appear here in a moment.';
export const WAIVERS_UNAVAILABLE_REASON =
  'We could not load the club waivers, so we cannot take this entry yet. Check your connection, then use Try again in the message above.';
export const WAIVERS_UNACCEPTED_REASON = 'Read and accept each club waiver to continue.';

export type ClubWaiversStatus = 'none' | 'loading' | 'unavailable' | 'ready';

export interface WizardClubWaivers {
  status: ClubWaiversStatus;
  waivers: ShowWaiver[];
  /** The dogs one tick covers: every dog in this entry. */
  dogIds: string[];
  isAccepted: (versionId: string) => boolean;
  setAccepted: (versionId: string, accepted: boolean) => void;
  retry: () => void;
  /** Why Next is off because of the waivers, or null. */
  blockedReason: string | null;
  /** Record the ticks right before filing or paying. Throws a worded `PlainEntryError`. */
  record: () => Promise<void>;
}

/**
 * MYK9-3064: the club waivers an exhibitor accepts on the Payment step. Only her own entry asks
 * (`enabled`): staff keying an entry hold a paper copy, which the desk records separately.
 * A failed or paused read blocks the entry, never waives the requirement.
 */
export function useWizardClubWaivers({
  showId,
  dogIds,
  enabled,
}: {
  showId: string | undefined;
  dogIds: readonly string[];
  enabled: boolean;
}): WizardClubWaivers {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.showWaivers(showId ?? '');
  const query = useQuery({
    queryKey,
    queryFn: () => fetchShowWaivers(showId as string),
    enabled: enabled && !!showId,
    ...cacheStrategies.moderate,
  });
  const [acceptedKeys, setAcceptedKeys] = useState<ReadonlySet<string>>(() => new Set());

  const sortedDogIds = useMemo(() => [...dogIds].sort(), [dogIds]);
  // A global placeholder can carry another show's answer across a key change; only this
  // show's own answer counts.
  const answered = query.isSuccess && !query.isPlaceholderData;
  const waivers = useMemo(() => (answered ? (query.data ?? []) : []), [answered, query.data]);

  let status: ClubWaiversStatus;
  if (!enabled || !showId) status = 'none';
  else if (answered) status = waivers.length > 0 ? 'ready' : 'none';
  else if (query.isError || query.fetchStatus === 'paused') status = 'unavailable';
  else status = 'loading';

  const isAccepted = useCallback(
    (versionId: string) => acceptedKeys.has(waiverAcceptanceKey(versionId, sortedDogIds)),
    [acceptedKeys, sortedDogIds]
  );
  const setAccepted = useCallback(
    (versionId: string, accepted: boolean) => {
      setAcceptedKeys(prev => {
        const next = new Set(prev);
        const key = waiverAcceptanceKey(versionId, sortedDogIds);
        if (accepted) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    [sortedDogIds]
  );

  let blockedReason: string | null = null;
  if (status === 'loading') blockedReason = WAIVERS_LOADING_REASON;
  else if (status === 'unavailable') blockedReason = WAIVERS_UNAVAILABLE_REASON;
  else if (status === 'ready' && !allWaiversAccepted(waivers, sortedDogIds, acceptedKeys)) {
    blockedReason = WAIVERS_UNACCEPTED_REASON;
  }

  const record = useCallback(async () => {
    if (status !== 'ready' || !showId) return;
    await recordOwnWaiverAcceptances({
      showId,
      dogIds: sortedDogIds,
      waivers,
      onChanged: () => {
        setAcceptedKeys(new Set());
        void queryClient.invalidateQueries({ queryKey: queryKeys.showWaivers(showId) });
      },
    });
  }, [status, showId, sortedDogIds, waivers, queryClient]);

  return {
    status,
    waivers,
    dogIds: sortedDogIds,
    isAccepted,
    setAccepted,
    retry: () => void query.refetch(),
    blockedReason,
    record,
  };
}
