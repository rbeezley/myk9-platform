import { useQuery } from '@tanstack/react-query';

import { waitListSettingsQueryOptions } from '@/components/shows/waitListSettingsQuery';
import { judgeDaysIfCurrent } from '@/hooks/queries/judgeDaysIfCurrent';
import { useJudgeDayCapacity } from '@/hooks/queries/useJudgeDayCapacity';
import { useIsOnline } from '@/hooks/useNetworkStatus';

import { judgeDayLoad, type JudgeDayLoad, type LoadClass } from './judgeWorkload';

export interface JudgeLoadClass {
  id: string;
  trialId: string;
  judgeId?: string | null | undefined;
  seatCount?: number | null | undefined;
  lifecycle?: string | null | undefined;
}

/** Each judge's entries per day against the daily limit (MYK9-3662). */
export function useJudgeDayLoads({
  showId,
  enabled,
  classes,
  trials,
}: {
  showId: string;
  enabled: boolean;
  classes: readonly JudgeLoadClass[];
  trials: ReadonlyArray<{ id: string; date: string }>;
}) {
  const capacity = useJudgeDayCapacity(enabled ? showId : undefined);
  const isOnline = useIsOnline();
  const serverDays = enabled ? judgeDaysIfCurrent(capacity, isOnline) : null;
  const settings = useQuery({ ...waitListSettingsQueryOptions(showId), enabled });
  const defaultLimit = settings.data?.config.defaultJudgeDayCapacity ?? null;

  const loadById = new Map<string, LoadClass>(
    classes.map(cls => [
      cls.id,
      { entryCount: cls.seatCount ?? null, cancelled: cls.lifecycle === 'cancelled' },
    ])
  );
  const dateByTrial = new Map(trials.map(trial => [trial.id, trial.date]));

  /** One judge's day, optionally as it would be with more classes. */
  const load = (
    judgeId: string | null,
    date: string,
    classIds: readonly string[],
    addedClassIds: readonly string[] = []
  ): JudgeDayLoad =>
    judgeDayLoad({
      classIds,
      addedClassIds,
      classById: loadById,
      serverDay: serverDays?.find(day => day.judgeId === judgeId && day.showDate === date),
      // A judge known only by name has no server figure and no limit to hold them to.
      figuresCurrent: serverDays !== null && judgeId !== null,
      defaultLimit,
    });

  const classIdsFor = (judgeId: string, date: string) =>
    classes
      .filter(cls => cls.judgeId === judgeId && dateByTrial.get(cls.trialId) === date)
      .map(cls => cls.id);

  return { load, classIdsFor, dateByTrial };
}
