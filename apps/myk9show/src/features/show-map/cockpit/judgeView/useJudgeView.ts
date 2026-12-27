import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';

import { waitListSettingsQueryOptions } from '@/components/shows/waitListSettingsQuery';
import { judgeDaysIfCurrent } from '@/hooks/queries/judgeDaysIfCurrent';
import { useJudgeDayCapacity } from '@/hooks/queries/useJudgeDayCapacity';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { SELECT_CLASSES } from '@/pages/secretary/selectClassesRoutes';
import { UNASSIGNED_JUDGE } from '../cockpitClassFilters';
import type { CockpitUrlState } from '../cockpitRoutes';
import type { SecretaryCockpitModel, SecretaryCockpitSnapshot } from '../secretaryCockpitTypes';

import { buildJudgeGroups, type JudgeGroup } from './judgeGroups';
import { judgeDayLoad, type JudgeDayLoad, type LoadClass } from './judgeWorkload';
import { useJudgeSelection } from './useJudgeSelection';
import { isJudgeLocked } from './useScheduleJudgeAssign';

/** Everything the judge view shows and does (MYK9-3662); inert while grouped by trial. */
export function useJudgeView({
  snapshot,
  model,
  state,
  canManageShow,
}: {
  snapshot: SecretaryCockpitSnapshot;
  model: SecretaryCockpitModel;
  state: CockpitUrlState;
  canManageShow: boolean;
}) {
  const enabled = state.groupBy === 'judge';
  const showId = snapshot.showId;
  const [searchParams] = useSearchParams();
  const linked = searchParams.get('select') === SELECT_CLASSES;

  const capacity = useJudgeDayCapacity(enabled ? showId : undefined);
  const isOnline = useIsOnline();
  const serverDays = enabled ? judgeDaysIfCurrent(capacity, isOnline) : null;
  const settings = useQuery({ ...waitListSettingsQueryOptions(showId), enabled });
  const defaultLimit = settings.data?.config.defaultJudgeDayCapacity ?? null;

  const groups: JudgeGroup[] = enabled
    ? buildJudgeGroups({
        scheduled: model.daySchedule,
        classes: snapshot.classes,
        trials: snapshot.trials,
        visibleIds: new Set(model.trialGroups.flatMap(group => group.classes.map(cls => cls.id))),
        timeZone: snapshot.timeZone,
      })
    : [];

  const [openChoices, setOpenChoices] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const filteredToSet = (state.classIds?.length ?? 0) > 0;
  const isOpen = (group: JudgeGroup) =>
    openChoices.get(group.key) ??
    (filteredToSet ||
      (linked && group.key === UNASSIGNED_JUDGE) ||
      group.days.some(day =>
        day.rows.some(row => row.item.id === state.anchor || row.item.id === state.pickedClassId)
      ));
  const setOpen = (key: string, open: boolean) =>
    setOpenChoices(current => new Map(current).set(key, open));

  const rowIds = (group: JudgeGroup) => group.days.flatMap(day => day.rows.map(row => row.item.id));
  const selection = useJudgeSelection({
    showId,
    enabled: enabled && canManageShow,
    visibleIds: new Set(groups.filter(isOpen).flatMap(rowIds)),
  });

  const sourceById = new Map(snapshot.classes.map(cls => [cls.id, cls]));
  const loadById = new Map<string, LoadClass>(
    snapshot.classes.map(cls => [
      cls.id,
      { entryCount: cls.seatCount ?? null, cancelled: cls.lifecycle === 'cancelled' },
    ])
  );
  const dateByTrial = new Map(snapshot.trials.map(trial => [trial.id, trial.date]));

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
    snapshot.classes
      .filter(cls => cls.judgeId === judgeId && dateByTrial.get(cls.trialId) === date)
      .map(cls => cls.id);

  /** The classes of a group whose judge can still change. */
  const movableIds = (group: JudgeGroup) =>
    rowIds(group).filter(id => {
      const source = sourceById.get(id);
      return source !== undefined && !isJudgeLocked(source);
    });

  const startOn = (group: JudgeGroup, kind: 'assign' | 'move') => {
    setOpen(group.key, true);
    selection.start(
      kind === 'assign' ? { kind } : { kind, sourceJudgeId: group.judgeId },
      movableIds(group)
    );
  };

  return {
    enabled,
    groups,
    isOpen,
    setOpen,
    selection,
    load,
    classIdsFor,
    movableIds,
    startOn,
    sourceById,
    dateByTrial,
    /** Whether this class's row is on screen, so the class header may lean on it. */
    isRowShowing: (classId: string | undefined) =>
      classId !== undefined &&
      groups.some(group => isOpen(group) && rowIds(group).includes(classId)),
  };
}

export type JudgeView = ReturnType<typeof useJudgeView>;
