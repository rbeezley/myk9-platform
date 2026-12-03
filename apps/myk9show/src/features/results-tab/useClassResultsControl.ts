import { useRef, useState } from 'react';
import { toast } from 'sonner';

import { useResultsVerifiedMutations } from '@/features/show-map/useResultsVerifiedMutations';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useReleaseResults } from '@/hooks/mutations/useReleaseResults';
import { useUnreleaseResults } from '@/hooks/mutations/useUnreleaseResults';
import type { ResultsClassRow } from './buildResultsClassRows';
import {
  OFFLINE_RELEASE_REASON,
  releaseClassRow,
  type ReleaseClassRowDeps,
  type ReleaseOutcome,
} from './releaseClassRow';
import { classRowSyncBlockedReason, useClassRowSyncState } from './useClassRowSyncState';
import { useClassUnsyncedScores } from './useClassUnsyncedScores';

export type ReleaseDepsFactory = (
  verifyBlocked: string | null,
  releaseBlocked: string | null,
  quietVerify?: boolean
) => ReleaseClassRowDeps;

/**
 * The one class's results controls (MYK9-2693, PR 1): post with its server check, hide, undo the
 * check and the coin-flip opener, with the gates that hold each back. Moved out of `ResultsTab.tsx`
 * unchanged so Show Desk's focused class can call the same path; there is still one release path
 * (MYK9-1318), `releaseClassRow`.
 */
export function useClassResultsControl(showId: string, classId: string | null) {
  const release = useReleaseResults();
  const unrelease = useUnreleaseResults();
  const verification = useResultsVerifiedMutations();
  const isOnline = useIsOnline();
  const [coinFlipOpen, setCoinFlipOpen] = useState(false);
  const unsyncedScores = useClassUnsyncedScores(classId);
  // The saved check reaches this device through a class sync, which a dirty or conflicted class row
  // refuses; say so up front instead of letting the click look like it did nothing (MYK9-1113).
  const classRowSync = useClassRowSyncState(classId);
  const verifyBlockedReason = classRowSyncBlockedReason(classRowSync);
  const [releaseChecking, setReleaseChecking] = useState(false);
  // Bumped whenever the check is taken back, so a Release already reading the server can tell.
  const checkGeneration = useRef(0);
  // Release asks the SERVER whether the class is checked, so it needs a connection and no score
  // change of the class still waiting to sync (the answer would describe older results).
  const releaseBlockedReason = !isOnline
    ? OFFLINE_RELEASE_REASON
    : unsyncedScores !== false
      ? 'Waiting for score changes to be sent'
      : null;

  // The deps one release needs; `checkChanged` is fixed at the moment the release starts.
  const releaseDeps: ReleaseDepsFactory = (verifyBlocked, releaseBlocked, quietVerify = false) => {
    const generationAtClick = checkGeneration.current;
    return {
      showId,
      verification,
      release,
      quietVerify,
      checkChanged: () => checkGeneration.current !== generationAtClick,
      verifyBlockedReason: verifyBlocked,
      releaseBlockedReason: releaseBlocked,
    };
  };

  /** Posts the class and reports what happened; the toasts are said here. */
  const handleRelease = async (row: ResultsClassRow): Promise<ReleaseOutcome> => {
    if (unrelease.isPending) return { kind: 'skipped', reason: null };
    // Held for the WHOLE verify and preflight, so Undo and the button stay disabled until the
    // release is queued or the preflight gives up.
    setReleaseChecking(true);
    try {
      const outcome = await releaseClassRow(
        row,
        releaseDeps(verifyBlockedReason, releaseBlockedReason)
      );
      if (outcome.kind === 'released' && outcome.announce) toast.success('Results posted');
      else if (outcome.kind === 'failed' && !outcome.toasted) toast.error(outcome.message);
      return outcome;
    } finally {
      setReleaseChecking(false);
    }
  };

  const handleHide = (row: ResultsClassRow) => {
    // The button is disabled in these states; this keeps a stale click from racing a release.
    if (release.isPending || releaseChecking || verification.isPending || !isOnline) return;
    unrelease.mutate(
      { classIds: [row.id], showId },
      {
        onSuccess: ({ unreleased }) =>
          unreleased.length > 0
            ? toast.success('Results hidden')
            : toast.error('Could not hide the results. Try again.'),
        onError: () => toast.error('Could not hide the results. Try again.'),
      }
    );
  };

  const undoVerify = (row: ResultsClassRow) => {
    checkGeneration.current += 1;
    verification.undo({ classId: row.id, trialId: row.trialId });
  };

  return {
    isOnline,
    releasing: release.isPending || releaseChecking,
    /** Any release, check or hide in flight: a second one must wait. */
    busy: release.isPending || releaseChecking || verification.isPending || unrelease.isPending,
    hiding: unrelease.isPending,
    verifying: verification.isPending,
    setReleaseChecking,
    releaseDeps,
    releaseBlockedReason,
    verifyBlockedReason,
    classRowSending: classRowSync === 'waiting',
    handleRelease,
    handleHide,
    undoVerify,
    coinFlipOpen,
    setCoinFlipOpen,
  };
}
