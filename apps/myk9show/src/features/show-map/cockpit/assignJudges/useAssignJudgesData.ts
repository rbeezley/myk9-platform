import { useMemo } from 'react';

import { normalizeJudgeId } from '@/components/classes/useClassJudgeAssignment';
import { useSecretaryShowEntriesQuery } from '@/hooks/queries/useEntriesDatabase';
import { useLaptopClassLifecycles } from '@/features/placements/useLaptopClassLifecycles';
import { associateShowTrials } from '@/pages/secretary/associateShowTrials';
import {
  countSeatsByClass,
  tallyEntriesByClass,
} from '@/pages/secretary/showDeskEntryAvailability';
import { useShowDeskScheduleRead } from '@/pages/secretary/useShowDeskScheduleRead';

import { lifecycleFor } from '../buildSecretaryCockpitSnapshot';
import { buildCockpitClassLabelResolver } from '../secretaryCockpitClassLabel';
import type { JudgeLockClass } from '../judgeView/useScheduleJudgeAssign';

export interface AssignableClass extends JudgeLockClass {
  trialId: string;
  name: string;
  judgeId: string | null;
  judgeName: string | null;
  seatCount: number | null;
}

export interface AssignableTrial {
  id: string;
  date: string;
  number: string;
  classes: AssignableClass[];
}

/**
 * The show's trials and classes for the Assign judges panel, from the same device reads Show Desk
 * uses, so the panel works offline and locks exactly the classes the schedule locks.
 */
export function useAssignJudgesData(showId: string) {
  const schedule = useShowDeskScheduleRead();
  const { data: entries } = useSecretaryShowEntriesQuery(showId, true);
  const known = entries !== undefined;
  const list = useMemo(() => entries ?? [], [entries]);
  const laptop = useLaptopClassLifecycles(showId, list as unknown as Record<string, unknown>[]);

  const trials = useMemo<AssignableTrial[]>(() => {
    const tallies = tallyEntriesByClass(list);
    const seats = countSeatsByClass(list);
    const showTrials = associateShowTrials(schedule.trials, showId);
    // Show Desk's class label over the whole show, so two Interior Advanced classes stay apart.
    const identityOf = (trialId: string, cls: (typeof schedule.trialClasses)[string][number]) => ({
      trialId,
      name: cls.name ?? '',
      element: cls.element ?? null,
      level: cls.level ?? null,
      section: cls.section === '-' ? null : (cls.section ?? null),
    });
    const labelOf = buildCockpitClassLabelResolver(
      showTrials.flatMap(trial =>
        (schedule.trialClasses[trial.id] ?? []).map(cls => identityOf(trial.id, cls))
      )
    );
    return showTrials.map(trial => ({
      id: trial.id,
      date: trial.trialDate || '',
      number: trial.trialNumber || '',
      classes: [...(schedule.trialClasses[trial.id] ?? [])]
        .sort((a, b) => (a.displayOrder ?? Infinity) - (b.displayOrder ?? Infinity))
        .map(cls => {
          const stored = lifecycleFor(cls.status || 'scheduled');
          return {
            id: cls.id,
            trialId: trial.id,
            name: labelOf(identityOf(trial.id, cls)),
            judgeId: normalizeJudgeId(cls.judgeId),
            judgeName: normalizeJudgeId(cls.judgeName),
            lifecycle: stored === 'cancelled' ? stored : (laptop.get(cls.id) ?? stored),
            actualStart: cls.actualStartTime ?? null,
            entryCount: known ? (tallies.get(cls.id)?.total ?? 0) : null,
            scoredCount: known ? (tallies.get(cls.id)?.scored ?? 0) : null,
            seatCount: known ? (seats.get(cls.id) ?? 0) : null,
          };
        }),
    }));
  }, [known, laptop, list, schedule.trialClasses, schedule.trials, showId]);

  return {
    trials,
    loading: !schedule.hasConfirmedSnapshot && !schedule.readFailed,
    failed: !schedule.hasConfirmedSnapshot && schedule.readFailed,
    retry: schedule.retry,
  };
}
