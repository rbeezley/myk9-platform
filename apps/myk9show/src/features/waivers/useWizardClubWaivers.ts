import { useCallback, useMemo, useState } from 'react';
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import {
  isSignedNameValid,
  PAPER_WAIVER_LIST_CHANGED_MESSAGE,
  PAPER_WAIVER_OFFLINE_MESSAGE,
  PAPER_WAIVER_RECORD_FAILED_MESSAGE,
  PaperWaiverUnreachableError,
  recordOwnWaiverAcceptances,
  recordPaperWaiverAcceptances,
  sameWaiverVersions,
  signatureKey,
  WAIVER_CHECK_OFFLINE_MESSAGE,
  WAIVER_LIST_CHANGED_MESSAGE,
  WAIVER_RECORD_FAILED_MESSAGE,
  type ShowWaiver,
} from '@/features/waivers/clubWaivers';
import { hasUnsentDog } from '@/features/registration/entrySaveTarget';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import {
  deviceIsOffline,
  knownShowRequiresWaivers,
  knownShowWaiverList,
} from '@/features/waivers/knownShowWaivers';
import { fetchAndRemember, showWaiversQueryOptions } from '@/features/waivers/showWaiversQuery';
import type { PaperWaiverFiling } from '@/features/waivers/queuePaperWaivers';
import { serverUnreachable } from '@/services/database/registrations/serverUnreachable';

export const WAIVERS_LOADING_REASON =
  'Loading the club waivers. They will appear here in a moment.';
export const WAIVERS_UNAVAILABLE_REASON =
  'We could not load the club waivers, so we cannot take this entry yet. Check your connection, then use Try again in the message above.';
export const WAIVERS_UNACCEPTED_REASON =
  'Read the club waivers, then type your full name to accept them.';

/** Staff keying a paper form: one tick per waiver, never pre-ticked (approved mockup). */
export const PAPER_WAIVERS_UNTICKED_REASON =
  "Tick each club waiver once you have the owner's signed paper copy.";

/** Staff keying a paper form whose dogs do not all have one owner on file here. */
export const PAPER_WAIVERS_OWNER_UNKNOWN_REASON =
  "Club waivers are signed by the dogs' owner, and not every dog in this entry has the same owner on file. Enter only dogs of one owner.";

/**
 * 'unread': staff keying an entry before the list could be read (still loading, offline, or the
 * server unreachable) with no saved copy to tick. Never blocks keying; Submit refuses a show this
 * device knows requires waivers, and the server refuses an uncovered entry when it files.
 * A desk that can file offline shows the copy saved on this device instead (MYK9-3109).
 */
export type ClubWaiversStatus = 'none' | 'loading' | 'unavailable' | 'unread' | 'ready';

/** online: the exhibitor signs by typing her name. paper: staff tick the owner's signed copies. */
export type ClubWaiversMode = 'online' | 'paper';

export interface WizardClubWaivers {
  mode: ClubWaiversMode;
  status: ClubWaiversStatus;
  waivers: ShowWaiver[];
  /** The dogs the signature covers: every dog with a class in this entry. */
  dogIds: string[];
  /** Her typed full name, the one signature for every waiver shown (Richard, 2026-12-15). */
  signedName: string;
  setSignedName: (name: string) => void;
  /** Paper mode: the versions staff ticked as held on paper. */
  tickedVersionIds: readonly string[];
  setTicked: (versionId: string, ticked: boolean) => void;
  retry: () => void;
  /** Why Next is off because of the waivers, or null. */
  blockedReason: string | null;
  /**
   * Record the signature right before filing or paying. Reads the show's list fresh first: a
   * waiver the club added or removed since she read the page stops here (name cleared, list
   * reloaded).
   * Throws a worded `PlainEntryError`. Resolves to the paper ticks when they could not be
   * recorded now and the entry must queue them ahead of itself (MYK9-3109).
   */
  record: () => Promise<PaperWaiverFiling | undefined>;
  /**
   * Reload the list after a refusal. The signature belongs to the exact versions and dogs shown,
   * so a changed list clears it and she signs again; an unchanged list keeps it.
   */
  refresh: () => void;
}

/** How long Submit waits for the fresh waiver list before treating the server as unreachable. */
export const WAIVER_REREAD_DEADLINE_MS = 8_000;

/** The fresh read before recording gave no answer in time: venue Wi-Fi with no uplink, say. */
class WaiverRereadTimeout extends Error {
  constructor() {
    super('Failed to fetch: the club waiver list did not answer in time');
    this.name = 'WaiverRereadTimeout';
  }
}

/**
 * The re-read at Submit, bounded (Codex PR 5309 r6): get_show_waivers is not one of the reads
 * readDeadlineFetch deadlines, and on Wi-Fi with no working uplink an unbounded request would
 * hold Submit forever. Expiry reads as unreachable, so the known-waiver policy decides.
 */
async function rereadWithDeadline(showId: string): Promise<ShowWaiver[]> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Raced as well as aborted, so no layer that ignores the signal can hold Submit.
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new WaiverRereadTimeout());
    }, WAIVER_REREAD_DEADLINE_MS);
  });
  try {
    return await Promise.race([fetchAndRemember(showId, controller.signal), deadline]);
  } catch (error) {
    if (controller.signal.aborted) throw new WaiverRereadTimeout();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Who signs: the exhibitor online on her own entry; on an entry staff key, the dogs' owner on
 * paper. Every entered dog must be on file here with that one owner (Codex PR 5309 r9): a dog
 * found only by a system-wide search is not in the roster, and would otherwise be recorded under
 * the other dogs' owner without being named on the waiver. No signer blocks the entry.
 */
export function clubWaiverSigner(
  workflowMode: string,
  dogs: readonly { id: string; ownerId?: string | null | undefined }[],
  enteredDogIds: readonly string[]
): { mode: ClubWaiversMode; signerPersonId: string | undefined } {
  if (workflowMode === 'exhibitor') return { mode: 'online', signerPersonId: undefined };
  const ownerOf = new Map(dogs.map(dog => [dog.id, dog.ownerId]));
  const owners = new Set(enteredDogIds.map(dogId => ownerOf.get(dogId)));
  const [only] = [...owners];
  const signerPersonId = owners.size === 1 && only ? only : undefined;
  return { mode: 'paper', signerPersonId };
}

/**
 * MYK9-3064: the club waivers for an entry, on the Payment step. An exhibitor's own entry signs
 * by typing her full name (mode 'online'); staff keying a mailed or desk entry tick each waiver
 * they hold the owner's signed paper copy of (mode 'paper', signer = the dogs' owner).
 * A failed or paused read blocks the entry, never waives the requirement.
 */
export function useWizardClubWaivers({
  showId,
  dogIds,
  enabled,
  mode = 'online',
  signerPersonId,
  canFileOffline = false,
}: {
  showId: string | undefined;
  dogIds: readonly string[];
  enabled: boolean;
  mode?: ClubWaiversMode | undefined;
  /** Paper mode: the dogs' owner, who signed the paper copy. */
  signerPersonId?: string | undefined;
  /** This entry is staff-keyed and can be saved on the device, so its ticks can be too. */
  canFileOffline?: boolean | undefined;
}): WizardClubWaivers {
  const queryClient = useQueryClient();
  const query = useQuery({
    ...showWaiversQueryOptions(showId ?? ''),
    enabled: enabled && !!showId,
  });
  const sortedDogIds = useMemo(() => [...dogIds].sort(), [dogIds]);

  // A global placeholder can carry another show's answer across a key change; only this
  // show's own answer counts.
  const answered = query.isSuccess && !query.isPlaceholderData;
  const offlinePaper = canFileOffline && mode === 'paper' && enabled && !answered;
  const savedCopy = useMemo(
    () => (offlinePaper && showId ? knownShowWaiverList(showId) : null),
    [offlinePaper, showId]
  );
  const waivers = useMemo(
    () => (answered ? (query.data ?? []) : (savedCopy ?? [])),
    [answered, query.data, savedCopy]
  );

  let status: ClubWaiversStatus;
  if (!enabled || !showId) status = 'none';
  else if (answered || savedCopy) status = waivers.length > 0 ? 'ready' : 'none';
  // Staff: a list not (yet) read never blocks keying. One rule decides, at submit only: a show
  // this device KNOWS requires waivers refuses until the list is read and ticked; any other
  // show files and the server refuses an uncovered entry (Codex PR 5309 r1-r4, restructured
  // at the convergence stop: no render-time gate, so no stuck or retry-less state).
  else if (mode === 'paper') status = 'unread';
  else if (query.isError || query.fetchStatus === 'paused') status = 'unavailable';
  else status = 'loading';

  // The typed name signs exactly the versions shown for exactly these dogs. Any change to either
  // (a dog added or removed, the entry emptied, the club changing the list) clears it, so nothing
  // comes back pre-signed (Codex PR 5286 round 4; same lifetime as useEntryAgreementScope).
  // Adjusted during render (React's "state from the previous render" pattern), not in an effect.

  // Paper ticks belong to the owner who signed, too.
  const key = `${signatureKey(waivers, sortedDogIds)}|${mode === 'paper' ? (signerPersonId ?? '') : ''}`;
  const [signedName, setSignedNameState] = useState('');
  const [tickedVersionIds, setTickedVersionIds] = useState<readonly string[]>([]);
  const [signedFor, setSignedFor] = useState(key);
  if (signedFor !== key) {
    setSignedFor(key);
    setSignedNameState('');
    setTickedVersionIds([]);
  }
  const setSignedName = useCallback((name: string) => setSignedNameState(name), []);
  const setTicked = useCallback((versionId: string, ticked: boolean) => {
    setTickedVersionIds(prev =>
      ticked
        ? prev.includes(versionId)
          ? prev
          : [...prev, versionId]
        : prev.filter(id => id !== versionId)
    );
  }, []);
  const allTicked = waivers.every(waiver => tickedVersionIds.includes(waiver.versionId));

  let blockedReason: string | null = null;
  if (status === 'loading') blockedReason = WAIVERS_LOADING_REASON;
  else if (status === 'unavailable') blockedReason = WAIVERS_UNAVAILABLE_REASON;
  else if (status === 'ready' && mode === 'paper') {
    if (!signerPersonId) blockedReason = PAPER_WAIVERS_OWNER_UNKNOWN_REASON;
    else if (!allTicked) blockedReason = PAPER_WAIVERS_UNTICKED_REASON;
  } else if (status === 'ready' && !isSignedNameValid(signedName)) {
    blockedReason = WAIVERS_UNACCEPTED_REASON;
  }

  const reload = useCallback(() => {
    if (showId) void queryClient.invalidateQueries({ queryKey: queryKeys.showWaivers(showId) });
  }, [showId, queryClient]);
  const reset = useCallback(() => {
    setSignedNameState('');
    setTickedVersionIds([]);
    reload();
  }, [reload]);

  const record = useCallback(async () => {
    if (!enabled || !showId) return undefined;
    // The page may hold an old list (cached, or the club changed it since): read it fresh, and
    // record nothing unless she was shown exactly what the show requires now (Codex PR 5286).
    // Read directly, not through React Query: its online network mode would PAUSE offline and
    // leave Submit spinning until the connection came back (Codex PR 5286 round 2). Offline is
    // refused at once; she submits again once connected.
    const paper = mode === 'paper';
    if (!paper && deviceIsOffline(onlineManager.isOnline())) {
      throw new PlainEntryError(WAIVER_CHECK_OFFLINE_MESSAGE);
    }
    // Paper: every version ticked, for the owner shown (Next is off otherwise); checked again here.
    const paperFiling = (
      versions: readonly ShowWaiver[]
    ): PaperWaiverFiling & { signerPersonId: string } => {
      if (!signerPersonId) throw new PlainEntryError(PAPER_WAIVERS_OWNER_UNKNOWN_REASON);
      if (!versions.every(waiver => tickedVersionIds.includes(waiver.versionId))) {
        throw new PlainEntryError(PAPER_WAIVERS_UNTICKED_REASON);
      }
      return { waiverVersionIds: versions.map(waiver => waiver.versionId), signerPersonId };
    };
    let current: ShowWaiver[];
    try {
      if (deviceIsOffline(onlineManager.isOnline())) throw new TypeError('Failed to fetch');
      current = await rereadWithDeadline(showId);
      queryClient.setQueryData(queryKeys.showWaivers(showId), current);
    } catch (error) {
      if (paper && serverUnreachable(error)) {
        // The server cannot be reached (offline, or venue Wi-Fi without an uplink). Staff keep
        // keying entries at a show this device knows has no waivers; the server refuses an
        // uncovered entry when it files. Waivers on screen are saved with the entry and filed
        // ahead of it (MYK9-3109); a show known to need waivers this device cannot show, or an
        // entry it cannot save, asks the desk to reconnect.
        if (waivers.length === 0 && knownShowRequiresWaivers(showId) !== true) return undefined;
        if (canFileOffline && waivers.length > 0) return paperFiling(waivers);
        throw new PlainEntryError(PAPER_WAIVER_OFFLINE_MESSAGE);
      }
      console.error('Re-reading the club waivers failed:', error);
      throw new PlainEntryError(
        paper ? PAPER_WAIVER_RECORD_FAILED_MESSAGE : WAIVER_RECORD_FAILED_MESSAGE
      );
    }
    // A list read only now (the page was offline before) was never shown: stop and show it.
    if (!sameWaiverVersions(current, waivers)) {
      setSignedNameState('');
      setTickedVersionIds([]);
      throw new PlainEntryError(
        paper ? PAPER_WAIVER_LIST_CHANGED_MESSAGE : WAIVER_LIST_CHANGED_MESSAGE
      );
    }
    if (current.length === 0) return undefined;
    if (paper) {
      const filing = paperFiling(current);
      // MYK9-3666: the server refuses a waiver for a dog it has not received. This entry is kept on
      // the device behind the dog, and so are its ticks.
      if (canFileOffline && (await hasUnsentDog(sortedDogIds))) return filing;
      try {
        await recordPaperWaiverAcceptances({
          showId,
          dogIds: sortedDogIds,
          waivers: current,
          signerPersonId: filing.signerPersonId,
          onChanged: reset,
        });
      } catch (error) {
        // The connection dropped after the re-read: queue it (a resend adds no second row).
        if (canFileOffline && error instanceof PaperWaiverUnreachableError) return filing;
        throw error;
      }
      return undefined;
    }
    await recordOwnWaiverAcceptances({
      showId,
      dogIds: sortedDogIds,
      waivers: current,
      signedName,
      onChanged: reset,
    });
    return undefined;
  }, [
    canFileOffline,
    enabled,
    showId,
    mode,
    sortedDogIds,
    waivers,
    signedName,
    signerPersonId,
    tickedVersionIds,
    queryClient,
    reset,
  ]);

  return {
    mode,
    status,
    waivers,
    dogIds: sortedDogIds,
    signedName,
    setSignedName,
    tickedVersionIds,
    setTicked,
    retry: () => void query.refetch(),
    blockedReason,
    record,
    refresh: reload,
  };
}
