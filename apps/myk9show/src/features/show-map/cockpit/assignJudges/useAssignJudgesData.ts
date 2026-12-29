import { useMemo } from 'react';

import { useSecretaryShowEntriesQuery } from '@/hooks/queries/useEntriesDatabase';
import { useLaptopClassLifecycles } from '@/features/placements/useLaptopClassLifecycles';
import { associateShowTrials } from '@/pages/secretary/associateShowTrials';
import {
  countSeatsByClass,
  tallyEntriesByClass,
} from '@/pages/secretary/showDeskEntryAvailability';
import { useShowDeskScheduleRead } from '@/pages/secretary/useShowDeskScheduleRead';

import { lifecycleFor } from '../buildSecretaryCockpitSnapshot';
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
    return associateShowTrials(schedule.trials, showId).map(trial => ({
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
            name: [cls.element, cls.level, cls.section === '-' ? '' : cls.section]
              .filter(Boolean)
              .join(' '),
            judgeId: cls.judgeId || null,
            judgeName: cls.judgeName || null,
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
