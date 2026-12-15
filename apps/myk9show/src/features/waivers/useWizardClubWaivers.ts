import { useCallback, useMemo, useState } from 'react';
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { cacheStrategies, queryKeys } from '@/lib/queryClient';
import {
  fetchShowWaivers,
  isSignedNameValid,
  recordOwnWaiverAcceptances,
  sameWaiverVersions,
  signatureKey,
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
export const WAIVERS_UNACCEPTED_REASON =
  'Read the club waivers, then type your full name to accept them.';

export type ClubWaiversStatus = 'none' | 'loading' | 'unavailable' | 'ready';

export interface WizardClubWaivers {
  status: ClubWaiversStatus;
  waivers: ShowWaiver[];
  /** The dogs the signature covers: every dog with a class in this entry. */
  dogIds: string[];
  /** Her typed full name, the one signature for every waiver shown (Richard, 2026-12-15). */
  signedName: string;
  setSignedName: (name: string) => void;
  retry: () => void;
  /** Why Next is off because of the waivers, or null. */
  blockedReason: string | null;
  /**
   * Record the signature right before filing or paying. Reads the show's list fresh first: a
   * waiver the club added or removed since she read the page stops here (name cleared, list
   * reloaded).
   * Throws a worded `PlainEntryError`.
   */
  record: () => Promise<void>;
  /**
   * Reload the list after a refusal. The signature belongs to the exact versions and dogs shown,
   * so a changed list clears it and she signs again; an unchanged list keeps it.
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

  // A global placeholder can carry another show's answer across a key change; only this
  // show's own answer counts.
  const answered = query.isSuccess && !query.isPlaceholderData;
  const waivers = useMemo(() => (answered ? (query.data ?? []) : []), [answered, query.data]);

  let status: ClubWaiversStatus;
  if (!enabled || !showId) status = 'none';
  else if (answered) status = waivers.length > 0 ? 'ready' : 'none';
  else if (query.isError || query.fetchStatus === 'paused') status = 'unavailable';
  else status = 'loading';

  // The typed name signs exactly the versions shown for exactly these dogs. Any change to either
  // (a dog added or removed, the entry emptied, the club changing the list) clears it, so nothing
  // comes back pre-signed (Codex PR 5286 round 4; same lifetime as useEntryAgreementScope).
  // Adjusted during render (React's "state from the previous render" pattern), not in an effect.
  const key = signatureKey(waivers, sortedDogIds);
  const [signedName, setSignedNameState] = useState('');
  const [signedFor, setSignedFor] = useState(key);
  if (signedFor !== key) {
    setSignedFor(key);
    setSignedNameState('');
  }
  const setSignedName = useCallback((name: string) => setSignedNameState(name), []);

  let blockedReason: string | null = null;
  if (status === 'loading') blockedReason = WAIVERS_LOADING_REASON;
  else if (status === 'unavailable') blockedReason = WAIVERS_UNAVAILABLE_REASON;
  else if (status === 'ready' && !isSignedNameValid(signedName)) {
    blockedReason = WAIVERS_UNACCEPTED_REASON;
  }

  const reload = useCallback(() => {
    if (showId) void queryClient.invalidateQueries({ queryKey: queryKeys.showWaivers(showId) });
  }, [showId, queryClient]);
  const reset = useCallback(() => {
    setSignedNameState('');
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
      setSignedNameState('');
      throw new PlainEntryError(WAIVER_LIST_CHANGED_MESSAGE);
    }
    if (current.length === 0) return;
    await recordOwnWaiverAcceptances({
      showId,
      dogIds: sortedDogIds,
      waivers: current,
      signedName,
      onChanged: reset,
    });
  }, [enabled, showId, sortedDogIds, waivers, signedName, queryClient, reset]);

  return {
    status,
    waivers,
    dogIds: sortedDogIds,
    signedName,
    setSignedName,
    retry: () => void query.refetch(),
    blockedReason,
    record,
    refresh: reload,
  };
}
