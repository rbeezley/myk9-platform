import { useEffect, useMemo } from 'react';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { useShowLandingData } from '@/hooks/useShowLandingData';
import { useTrialStore } from '@/store/trialStore';
import type { ClassInfo } from '@/components/shows/tabs/classInfo';
import { CLASS_STATUS } from '@myk9/core';
import { resolveEntryClassInventory } from '@/pages/ShowDetailsPage.entryInventory';
import { entryPendingReasonFor, getEntryStatus } from '@/utils/entryStatusUtils';
import { withHiddenShowStatus } from '@/utils/hiddenShowEntryStatus';

/** What the public landing needs to draw a saved show, for a manager's in-picker preview. */
export function useLandingPreviewData(showId: string) {
  const { show, isLoading } = useFastShowDetails(showId);
  const trials = useTrialStore(s => s.trials);
  const trialClasses = useTrialStore(s => s.trialClasses);
  const trialClassesReadStatus = useTrialStore(s => s.trialClassesReadStatus);
  const loadTrials = useTrialStore(s => s.loadTrials);
  const loadTrialClasses = useTrialStore(s => s.loadTrialClasses);

  useEffect(() => {
    void loadTrials();
    void loadTrialClasses();
  }, [loadTrials, loadTrialClasses]);

  const storeTrials = useMemo(
    () =>
      trials
        .filter(t => t.showId === showId)
        .sort(
          (a, b) =>
            Number(a.order || 0) - Number(b.order || 0) ||
            (a.trialDate || '').localeCompare(b.trialDate || '')
        ),
    [trials, showId]
  );
  const { landingTrials, publicShowClasses, publicClassInventoryResolved } = useShowLandingData(
    showId,
    storeTrials,
    null,
    false
  );
  const storeClasses = useMemo(
    () =>
      storeTrials.flatMap(trial =>
        (trialClasses[trial.id] ?? []).map(cls => ({
          id: cls.id,
          trialId: trial.id,
          name: `${cls.element} ${cls.level}`,
          element: cls.element,
          level: cls.level,
          section: cls.section || '',
          status: cls.status || CLASS_STATUS.SCHEDULED,
          reopenedAfterCloseoutAt: cls.reopenedAfterCloseoutAt ?? null,
          resultsReleasedAt: cls.resultsReleasedAt ?? null,
          trialDate: trial.trialDate || '',
        }))
      ) as unknown as ClassInfo[],
    [storeTrials, trialClasses]
  );
  const hasEntryClassInventory = resolveEntryClassInventory({
    storeTrialCount: storeTrials.length,
    effectiveTrialCount: landingTrials.length,
    effectiveClassCount: storeClasses.length || publicShowClasses.length,
    trialClassesReadStatus,
    publicClassInventoryResolved,
  });

  if (!show) return { data: null, isLoading };

  const status = withHiddenShowStatus(
    getEntryStatus(show, false, { hasEntryClassInventory }),
    show.status,
    true
  ).status;

  return {
    isLoading,
    data: {
      show,
      landingTrials,
      offeredClasses: publicShowClasses,
      resultClasses: storeClasses.length > 0 ? storeClasses : publicShowClasses,
      hasEntryClassInventory,
      entryPendingReason: entryPendingReasonFor(status),
    },
  };
}
