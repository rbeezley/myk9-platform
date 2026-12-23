import { useCallback, useMemo, useState } from 'react';

import { PanelSaveHandledError } from '@/components/panels/edit/panelSaveErrors';
import { normalizeJudgeId } from '@/components/classes/useClassJudgeAssignment';
import type { useClassJudgeAssignment } from '@/components/classes/useClassJudgeAssignment';
import { OPTIMISTIC_ID_PREFIX } from '@/hooks/queries/volunteerStewardQueries';
import { useAssignToClass, useUnassignFromClass } from '@/hooks/queries/volunteerQueries';
import { notifications } from '@/lib/notifications';
import { applyManualClassStatus } from '@/services/show-day/classStatusMutations';
import { setClassesScoreOnPaper } from '@/services/show-day/classScoringMutations';
import { setRevisedExpectedStart } from '@/services/show-day/classTimingMutations';
import { useShowStore } from '@/store/showStore';

import { statusConfirmation, useAskStatusConfirmation } from './ClassOperationalControls';
import {
  EMPTY_SHOW_DAY_DRAFT,
  classesWithDraftJudge,
  isShowDayDirty,
  lifecycleOfStatus,
  resolveScoring,
  statusOfLifecycle,
  type ClassShowDayDraft,
} from './classShowDayDraft';
import { judgeScoringModel, type ScoringPicks } from './classScoringModel';
import { clockTimeToInstant } from './cockpitTime';
import type {
  FocusedClassModel,
  SecretaryCockpitClass,
  SecretaryCockpitTrial,
} from './secretaryCockpitTypes';

/** What the draft is a draft of: the focused class and the show around it. */
export interface ClassShowDaySettings {
  focused: FocusedClassModel;
  sourceClass: SecretaryCockpitClass;
  trial: SecretaryCockpitTrial;
  timeZone: string;
  classes: readonly SecretaryCockpitClass[];
  judges: ReturnType<typeof useClassJudgeAssignment>;
}

export type ClassShowDayDraftApi = ReturnType<typeof useClassShowDayDraft>;

/**
 * MYK9-2805: the Show day section's draft for one open Edit class. It lives above the form (in
 * the dialog host) so Save Changes writes it with the class details, and Cancel throws it away
 * with them. `save` writes each part through the path its control used to write on its own; a
 * part that fails stays in the draft, the parts that saved are dropped.
 */
export function useClassShowDayDraft(showId: string, settings: ClassShowDaySettings | undefined) {
  const [draft, setDraft] = useState<ClassShowDayDraft>(EMPTY_SHOW_DAY_DRAFT);
  const assign = useAssignToClass(showId);
  const unassign = useUnassignFromClass(showId);
  const { ask: askStatus, dialog: statusDialog } = useAskStatusConfirmation();
  const usesDeviceScoring = useShowStore(
    state => state.shows.find(show => show.id === showId)?.usesDeviceScoring
  );

  const patch = useCallback(
    (change: Partial<ClassShowDayDraft>) => setDraft(prev => ({ ...prev, ...change })),
    []
  );
  // `undefined` clears a field: the control passes it when the pick is back to what is stored.
  const setStatus = useCallback(
    (status: ClassShowDayDraft['status']) => patch({ status }),
    [patch]
  );
  const setJudge = useCallback(
    (judgeId: string | undefined) =>
      // The judge's scoring choice was about the judge picked before.
      patch({ judgeId, judgeOnPaper: undefined }),
    [patch]
  );
  const setJudgeOnPaper = useCallback(
    // The judge's choice covers this class too, so an earlier pick for the class alone is replaced.
    (judgeOnPaper: boolean | undefined) => patch({ judgeOnPaper, classOnPaper: undefined }),
    [patch]
  );
  const setClassOnPaper = useCallback(
    (classOnPaper: boolean | undefined) => patch({ classOnPaper }),
    [patch]
  );
  /** Both scoring picks at once, for `scoringOnScreen`. */
  const setScoringPicks = useCallback((picks: ScoringPicks) => patch(picks), [patch]);
  const setExpectedStart = useCallback(
    (expectedStart: ClassShowDayDraft['expectedStart']) => patch({ expectedStart }),
    [patch]
  );
  const addSteward = useCallback((volunteerId: string, roleName: string) => {
    setDraft(prev => ({
      ...prev,
      stewardAdds: [
        ...prev.stewardAdds,
        { key: `draft-${crypto.randomUUID()}`, volunteerId, roleName },
      ],
    }));
  }, []);
  /** A chip's remove: a steward added in this draft just leaves it; a saved one is marked for removal. */
  const removeSteward = useCallback((assignmentId: string) => {
    // A chip still waiting for the database has no row to delete yet.
    if (assignmentId.startsWith(OPTIMISTIC_ID_PREFIX)) return;
    setDraft(prev =>
      prev.stewardAdds.some(add => add.key === assignmentId)
        ? { ...prev, stewardAdds: prev.stewardAdds.filter(add => add.key !== assignmentId) }
        : prev.stewardRemoves.includes(assignmentId)
          ? prev
          : { ...prev, stewardRemoves: [...prev.stewardRemoves, assignmentId] }
    );
  }, []);

  const dirty = isShowDayDirty(draft);

  const storedLifecycle = settings?.focused.lifecycle.value ?? null;
  const storedStatus = statusOfLifecycle(storedLifecycle);
  const storedJudgeId = normalizeJudgeId(settings?.sourceClass.judgeId);
  const draftJudgeId = draft.judgeId === undefined ? undefined : normalizeJudgeId(draft.judgeId);
  const effectiveJudgeId = draftJudgeId === undefined ? storedJudgeId : draftJudgeId;
  /** The classes as they will stand once the drafted judge is saved. */
  const projectedClasses = useMemo(
    () =>
      settings
        ? classesWithDraftJudge(settings.classes, settings.sourceClass.id, effectiveJudgeId)
        : [],
    [settings, effectiveJudgeId]
  );

  /**
   * Asked before anything is written, class details included: a "no" leaves the whole dialog as it
   * was. Rejects with a `PanelSaveHandledError` on "no".
   */
  const confirm = useCallback(async () => {
    if (!settings || !draft.status) return;
    const progress = settings.focused.progress.value;
    const question = statusConfirmation(draft.status, {
      unenteredScoreCount:
        progress === null ? null : Math.max(0, progress.total - progress.completed),
      className: settings.focused.name,
    });
    if (question && !(await askStatus(question))) throw new PanelSaveHandledError();
  }, [settings, draft.status, askStatus]);

  const save = useCallback(async () => {
    if (!settings || !isShowDayDirty(draft)) return;
    const { sourceClass, trial, timeZone, judges } = settings;
    const classId = sourceClass.id;

    const remaining: ClassShowDayDraft = { ...draft };
    const failed: string[] = [];
    const attempt = async (label: string, run: () => Promise<void>, settle: () => void) => {
      try {
        await run();
        settle();
      } catch {
        if (!failed.includes(label)) failed.push(label);
      }
    };

    if (draft.judgeId !== undefined) {
      const judgeId = draft.judgeId;
      await attempt(
        'the judge',
        async () => {
          await judges.assignJudgeAsync(sourceClass, judgeId);
        },
        () => {
          delete remaining.judgeId;
        }
      );
    }
    // Scoring is resolved once: the judge's choice for each of their classes, then this class's own
    // pick on top. One step, so a failure keeps both picks and a retry writes the same result.
    // The judge's classes follow the judge actually saved; a judge that did not save keeps this in the draft.
    const scoringWaitsOnJudge = draft.judgeOnPaper !== undefined && failed.includes('the judge');
    const hasScoring = draft.judgeOnPaper !== undefined || draft.classOnPaper !== undefined;
    // Skipped, not written: say so, or the "Not saved" message would claim the scoring went through.
    if (hasScoring && scoringWaitsOnJudge) failed.push('the scoring');
    if (hasScoring && !scoringWaitsOnJudge) {
      const finalScoring = resolveScoring({
        judgeTargets:
          draft.judgeOnPaper !== undefined && effectiveJudgeId
            ? judgeScoringModel(projectedClasses, effectiveJudgeId, usesDeviceScoring).targets.map(
                cls => cls.id
              )
            : [],
        judgeOnPaper: draft.judgeOnPaper,
        classId,
        classOnPaper: draft.classOnPaper,
      });
      await attempt(
        'the scoring',
        async () => {
          for (const onPaper of [true, false]) {
            const ids = [...finalScoring].filter(([, way]) => way === onPaper).map(([id]) => id);
            if (ids.length > 0) await setClassesScoreOnPaper(ids, onPaper);
          }
        },
        () => {
          delete remaining.judgeOnPaper;
          delete remaining.classOnPaper;
        }
      );
    }
    if (draft.status) {
      const status = draft.status;
      await attempt(
        'the status',
        () => applyManualClassStatus(classId, status),
        () => {
          delete remaining.status;
        }
      );
    }
    if (draft.expectedStart) {
      const start = draft.expectedStart;
      await attempt(
        'the expected start',
        () =>
          setRevisedExpectedStart(
            classId,
            start.kind === 'set' ? clockTimeToInstant(trial.date, start.clockTime, timeZone) : null
          ),
        () => {
          delete remaining.expectedStart;
        }
      );
    }
    if (draft.stewardRemoves.length > 0 || draft.stewardAdds.length > 0) {
      const removed = new Set<string>();
      const added = new Set<string>();
      for (const assignmentId of draft.stewardRemoves) {
        await attempt(
          'the stewards',
          async () => {
            await unassign.mutateAsync(assignmentId);
            removed.add(assignmentId);
          },
          () => undefined
        );
      }
      for (const add of draft.stewardAdds) {
        await attempt(
          'the stewards',
          async () => {
            await assign.mutateAsync({
              volunteerId: add.volunteerId,
              classId,
              roleName: add.roleName,
            });
            added.add(add.key);
          },
          () => undefined
        );
      }
      remaining.stewardRemoves = draft.stewardRemoves.filter(id => !removed.has(id));
      remaining.stewardAdds = draft.stewardAdds.filter(add => !added.has(add.key));
    }

    setDraft(remaining);
    if (failed.length > 0) {
      notifications.error(`Not saved: ${failed.join(', ')}. Everything else was saved.`);
      throw new PanelSaveHandledError();
    }
  }, [
    settings,
    draft,
    askStatus,
    effectiveJudgeId,
    projectedClasses,
    usesDeviceScoring,
    assign,
    unassign,
  ]);

  return {
    draft,
    dirty,
    confirm,
    save,
    statusDialog,
    storedStatus,
    storedJudgeId,
    effectiveJudgeId,
    effectiveLifecycle: draft.status ? lifecycleOfStatus(draft.status) : storedLifecycle,
    projectedClasses,
    setStatus,
    setJudge,
    setJudgeOnPaper,
    setClassOnPaper,
    setScoringPicks,
    setExpectedStart,
    addSteward,
    removeSteward,
  };
}
