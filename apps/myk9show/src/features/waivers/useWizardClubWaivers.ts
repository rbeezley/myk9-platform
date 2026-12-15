import { useCallback, useMemo, useState } from 'react';
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { cacheStrategies, queryKeys } from '@/lib/queryClient';
import {
  allWaiversAccepted,
  fetchShowWaivers,
  recordOwnWaiverAcceptances,
  sameWaiverVersions,
  waiverAcceptanceKey,
  WAIVER_CHECK_OFFLINE_MESSAGE,
  WAIVER_LIST_CHANGED_MESSAGE,
  WAIVER_RECORD_FAILED_MESSAGE,
  type ShowWaiver,
} from '@/features/waivers/clubWaivers';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';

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
  /**
   * Record the ticks right before filing or paying. Reads the show's list fresh first: a waiver
   * the club added or removed since she read the page stops here (ticks cleared, list reloaded).
   * Throws a worded `PlainEntryError`.
   */
  record: () => Promise<void>;
  /**
   * Reload the list after a refusal. A tick belongs to one version and one set of dogs, so a
   * changed or added waiver asks for its own tick while ticks for unchanged versions stay.
   */
  refresh: () => void;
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
  const sortedDogIds = useMemo(() => [...dogIds].sort(), [dogIds]);
  // A tick is consent for this entry's dogs as they are now. Any change to the set (a dog added,
  // removed, or the entry emptied) drops every tick, so nothing comes back pre-ticked when she
  // rebuilds an entry (Codex PR 5286 round 4; same lifetime as useEntryAgreementScope's untick).
  // Adjusted during render (React's "state from the previous render" pattern), not in an effect.
  const dogKey = sortedDogIds.join(',');
  const [acceptedKeys, setAcceptedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [ticksForDogs, setTicksForDogs] = useState(dogKey);
  if (ticksForDogs !== dogKey) {
    setTicksForDogs(dogKey);
    setAcceptedKeys(new Set());
  }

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

  const reload = useCallback(() => {
    if (showId) void queryClient.invalidateQueries({ queryKey: queryKeys.showWaivers(showId) });
  }, [showId, queryClient]);
  const reset = useCallback(() => {
    setAcceptedKeys(new Set());
    reload();
  }, [reload]);

  const record = useCallback(async () => {
    if (!enabled || !showId) return;
    // The page may hold an old list (cached, or the club changed it since): read it fresh, and
    // record nothing unless she was shown exactly what the show requires now (Codex PR 5286).
    // Read directly, not through React Query: its online network mode would PAUSE offline and
    // leave Submit spinning until the connection came back (Codex PR 5286 round 2). Offline is
    // refused at once; she submits again once connected.
    if (!onlineManager.isOnline() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      throw new PlainEntryError(WAIVER_CHECK_OFFLINE_MESSAGE);
    }
    let current: ShowWaiver[];
    try {
      current = await fetchShowWaivers(showId);
      queryClient.setQueryData(queryKeys.showWaivers(showId), current);
    } catch (error) {
      console.error('Re-reading the club waivers failed:', error);
      throw new PlainEntryError(WAIVER_RECORD_FAILED_MESSAGE);
    }
    if (!sameWaiverVersions(current, waivers)) {
      setAcceptedKeys(new Set());
      throw new PlainEntryError(WAIVER_LIST_CHANGED_MESSAGE);
    }
    if (current.length === 0) return;
    await recordOwnWaiverAcceptances({
      showId,
      dogIds: sortedDogIds,
      waivers: current,
      onChanged: reset,
    });
  }, [enabled, showId, sortedDogIds, waivers, queryClient, reset]);

  return {
    status,
    waivers,
    dogIds: sortedDogIds,
    isAccepted,
    setAccepted,
    retry: () => void query.refetch(),
    blockedReason,
    record,
    refresh: reload,
  };
}
