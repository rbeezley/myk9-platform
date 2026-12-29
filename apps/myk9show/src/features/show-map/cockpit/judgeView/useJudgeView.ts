import { useState } from 'react';

import type { CockpitUrlState } from '../cockpitRoutes';
import type { SecretaryCockpitModel, SecretaryCockpitSnapshot } from '../secretaryCockpitTypes';

import { buildJudgeGroups, type JudgeGroup } from './judgeGroups';
import { useJudgeDayLoads } from './useJudgeDayLoads';
import { isJudgeLocked } from './useScheduleJudgeAssign';

/** Everything the judge view shows and does (MYK9-3662); inert while grouped by trial. */
export function useJudgeView({
  snapshot,
  model,
  state,
}: {
  snapshot: SecretaryCockpitSnapshot;
  model: SecretaryCockpitModel;
  state: CockpitUrlState;
}) {
  const enabled = state.groupBy === 'judge';
  const showId = snapshot.showId;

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
      group.days.some(day =>
        day.rows.some(row => row.item.id === state.anchor || row.item.id === state.pickedClassId)
      ));
  const setOpen = (key: string, open: boolean) =>
    setOpenChoices(current => new Map(current).set(key, open));

  const rowIds = (group: JudgeGroup) => group.days.flatMap(day => day.rows.map(row => row.item.id));

  const sourceById = new Map(snapshot.classes.map(cls => [cls.id, cls]));

  const { load, classIdsFor, dateByTrial } = useJudgeDayLoads({
    showId,
    enabled,
    classes: snapshot.classes,
    trials: snapshot.trials,
  });

  /** The classes of a group whose judge can still change. */
  const movableIds = (group: JudgeGroup) =>
    rowIds(group).filter(id => {
      const source = sourceById.get(id);
      return source !== undefined && !isJudgeLocked(source);
    });

  return {
    enabled,
    groups,
    isOpen,
    setOpen,
    load,
    classIdsFor,
    movableIds,
    sourceById,
    dateByTrial,
    /** Whether this class's row is on screen, so the class header may lean on it. */
    isRowShowing: (classId: string | undefined) =>
      classId !== undefined &&
      groups.some(group => isOpen(group) && rowIds(group).includes(classId)),
  };
}

export type JudgeView = ReturnType<typeof useJudgeView>;
