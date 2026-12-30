import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';

import { useLaptopClassLifecycles } from '@/features/placements/useLaptopClassLifecycles';
import { useShowDeskWaiting } from '@/features/waiting-for-you/useShowDeskWaiting';
import { getTrialTimezone } from '@/features/registries';
import { isShowClosedOut } from '@/features/show-workbench/showCloseOutShow';
import { formatTrialLabel } from '@/pages/secretary/WaitlistManagementPage/trialLabel';
import { buildSecretaryCockpitSnapshot } from './cockpit/buildSecretaryCockpitSnapshot';
import { useShowClassPaperwork } from './cockpit/useShowClassPaperwork';
import { useWaitlistSpotPending } from './cockpit/waitlistSpotAnswerable';
import { computeShowDeskPendingSignals } from './showDeskPendingSignals';
import { useShowMapWorkbenchState } from './useShowMapWorkbenchState';
import type { BuildShowMapTreeInput } from './showMapTypes';
import type { EntryManagementEntry } from '@/types/entry-management-types';

export interface UseShowDeskSnapshotInput extends BuildShowMapTreeInput {
  canManageShow: boolean;
  scopeNow?: Date | undefined;
  /** The stored entries by id, so a real Pull can be put back from the class table (MYK9-2038). */
  putBackEntries?: ReadonlyMap<string, EntryManagementEntry> | undefined;
}

/**
 * MYK9-3254: the Show Desk's whole read pipeline -- the show map tree, the waiting signals, the
 * paperwork read and the cockpit snapshot -- in one hook. Show Desk renders from it, and the
 * Needs attention tab and its badge read the SAME snapshot, so the strip, the tab and the count
 * cannot disagree. Moved out of ShowDeskPanel unchanged.
 */
export function useShowDeskSnapshot({
  show,
  trials,
  classes,
  entries,
  canManageShow,
  scopeNow,
  putBackEntries,
}: UseShowDeskSnapshotInput) {
  const location = useLocation();
  const state = useShowMapWorkbenchState({
    show,
    trials,
    classes,
    entries,
    showId: show.id,
    ...(scopeNow !== undefined && { scopeNow }),
    // Show Desk does not render the tree -- it renders the cockpit, and reads the
    // tree only for actions and counts. The 25-entry preview cap is a TREE-RENDERING
    // concern (the retired Show Map table), and applying it here silently truncated two
    // things: move-up was offered for a class's first 25 entries only, and the
    // attention count missed `review-entry` on every pending entry past the 25th.
    entryPreviewLimit: Number.POSITIVE_INFINITY,
  });
  const { tree, effectiveScopeNow } = state;

  const waiting = useShowDeskWaiting({
    showId: show.id,
    entries: canManageShow ? putBackEntries : undefined,
    showEndDate: show.endDate,
    timeZone: trials.length > 0 ? getTrialTimezone(trials[0]) : null,
    enabled: canManageShow,
    showClosed: isShowClosedOut(show.status),
  });
  const waitlistPending = useWaitlistSpotPending(canManageShow ? waiting.waitlist : null);
  const pendingSignals = useMemo(
    () =>
      canManageShow
        ? computeShowDeskPendingSignals({
            showId: show.id,
            tree,
            entries,
            currentDate: effectiveScopeNow,
            waiting,
            trials,
          })
        : [],
    [canManageShow, effectiveScopeNow, entries, show.id, tree, trials, waiting]
  );
  const returnTo = `${location.pathname}${location.search}`;
  const trialLabelById = useMemo(
    () =>
      new Map(
        trials.map(trialItem => [
          trialItem.id,
          formatTrialLabel({
            name: /^trial\b/i.test(trialItem.trialNumber?.trim() ?? '')
              ? (trialItem.trialNumber ?? '').trim()
              : `Trial ${trialItem.trialNumber}`,
            date: trialItem.trialDate,
          }),
        ])
      ),
    [trials]
  );
  const trialRefs = useMemo(
    () =>
      trials.map(trialItem => ({
        id: trialItem.id,
        trialDate: trialItem.trialDate,
        registryId: trialItem.registryId,
      })),
    [trials]
  );
  // One class projection for paperwork fingerprints, shared with Reports -- never the camelCase
  // tree rows, which lack the facts a fingerprint includes (time limit, area count).
  const paperwork = useShowClassPaperwork({
    showId: show.id,
    trials: trialRefs,
    classes,
    entries,
    returnTo,
  });
  const {
    byClassId: paperworkByClassId,
    available: paperworkAvailable,
    hasPrintRecords,
  } = paperwork;
  // A class this laptop placed offline is finished (or reopened) before the server says so (MYK9-3162).
  const lifecycleOverrides = useLaptopClassLifecycles(show.id, entries);
  const snapshot = useMemo(
    () =>
      buildSecretaryCockpitSnapshot({
        showId: show.id,
        trials,
        classes,
        tree,
        pendingSignals,
        returnTo,
        now: effectiveScopeNow,
        paperworkByClassId,
        paperworkAvailable,
        hasPrintRecords,
        lifecycleOverrides,
      }),
    [
      classes,
      lifecycleOverrides,
      effectiveScopeNow,
      hasPrintRecords,
      paperworkAvailable,
      paperworkByClassId,
      pendingSignals,
      returnTo,
      show.id,
      tree,
      trials,
    ]
  );
  // The waiting and paperwork reads feed the count, so it waits for them (MYK9-3254).
  const readsPending = canManageShow && (waiting.loading === true || paperwork.loading);
  // A failed paperwork read makes the count a floor ("N+" or "?"), never an exact number.
  const readsFailed = canManageShow && paperwork.failed;
  return {
    state,
    tree,
    readsPending,
    readsFailed,
    waiting,
    waitlistPending,
    pendingSignals,
    trialLabelById,
    paperwork,
    snapshot,
    effectiveScopeNow,
    returnTo,
  };
}
