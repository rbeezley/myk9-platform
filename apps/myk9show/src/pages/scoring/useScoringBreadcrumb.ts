import { useState, useEffect } from 'react';
import { formatTrialLabel } from '@myk9/core';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { fetchScoringHierarchy } from '@/services/database/classes/scoringHierarchy';

export interface ScoringBreadcrumbData {
  showId: string | undefined;
  showName: string | undefined;
  /** The show's club, for the show-scoped manage gate. */
  clubId: string | undefined;
  trialId: string | undefined;
  trialLabel: string | undefined;
  trialDate: string | undefined;
  classId: string;
  className: string | undefined;
  isLoading: boolean;
}

/**
 * Fetches the show → trial → class hierarchy for breadcrumb navigation
 * on scoring pages. Uses replicated tables for offline-first access.
 */
export function useScoringBreadcrumb(classId: string | undefined): ScoringBreadcrumbData {
  const [data, setData] = useState<ScoringBreadcrumbData>({
    showId: undefined,
    showName: undefined,
    clubId: undefined,
    trialId: undefined,
    trialLabel: undefined,
    trialDate: undefined,
    classId: classId || '',
    className: undefined,
    isLoading: true,
  });

  useEffect(() => {
    async function loadHierarchy() {
      if (!classId) return;

      try {
        const cls = await replicatedClassesTable.getClassById(classId);
        if (!cls) {
          // F27 (second pass): a cold replica returns null WITHOUT throwing, and
          // `showId` is DERIVED from this row -- so reporting undefined here left
          // every caller unable to hydrate the show that would contain the class.
          // Resolve the hierarchy from the server instead; callers can then sync
          // the right scope. Mirrors the self-fall-through in
          // services/database/classes/reads.ts.
          const remote = await fetchScoringHierarchy(classId);
          setData({
            showId: remote?.showId,
            showName: remote?.showName,
            clubId: remote?.clubId,
            trialId: remote?.trialId,
            trialLabel: remote?.trialLabel,
            trialDate: remote?.trialDate,
            classId,
            className: remote?.className,
            isLoading: false,
          });
          return;
        }

        const trialId = cls.trialId || cls.trial_id;
        const trial = trialId ? await replicatedTrialsTable.getTrialById(trialId) : null;
        const showId = trial?.showId;
        const show = showId ? await replicatedShowsTable.get(showId) : null;

        const trialLabel = trial
          ? formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber })
          : undefined;

        setData({
          showId: showId || undefined,
          showName: show?.name,
          clubId: show?.clubId,
          trialId: trialId || undefined,
          trialLabel,
          trialDate: trial?.date,
          classId,
          className: cls.name,
          isLoading: false,
        });
      } catch {
        setData({
          showId: undefined,
          showName: undefined,
          clubId: undefined,
          trialId: undefined,
          trialLabel: undefined,
          trialDate: undefined,
          classId,
          className: undefined,
          isLoading: false,
        });
      }
    }

    loadHierarchy();
  }, [classId]);

  return data;
}
