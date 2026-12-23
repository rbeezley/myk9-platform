import { useEffect } from 'react';

import { normalizeJudgeId } from '@/components/classes/useClassJudgeAssignment';
import { useClassFormSlots } from '@/components/panels/edit/classFormSlots';
import { useShowStore } from '@/store/showStore';
import { ClassScoringSwitch, JudgeScoringChoice } from './FocusedClassScoring';
import {
  SCORING_COPY,
  canSwitchScoring,
  isClassOnPaper,
  judgeScoringModel,
} from './classScoringModel';
import type { SecretaryCockpitClass } from './secretaryCockpitTypes';
import type { ClassShowDayDraftApi } from './useClassShowDayDraft';

/**
 * The show's device-scoring switch, read from the live replica so a flip in Edit show reaches the
 * panel at once (the route's show lags a local save until sync). Unknown stays undefined.
 */
function useShowUsesDeviceScoring(showId: string): boolean | undefined {
  return useShowStore(state => state.shows.find(show => show.id === showId)?.usesDeviceScoring);
}

/**
 * The class panel's Scoring field: how this class is scored, and, when its judge has other classes
 * still to run, a box that copies that to all of them (MYK9-2856). Plain words once the class is
 * over or off. Everything is a draft until Save Changes (MYK9-2805).
 */
export function FocusedClassScoringField({
  showId,
  sourceClass,
  className,
  judgeName,
  draft,
}: {
  showId: string;
  sourceClass: SecretaryCockpitClass;
  className: string;
  /** The name of the judge the class will have once saved. */
  judgeName: string | null | undefined;
  draft: ClassShowDayDraftApi;
}) {
  const usesDeviceScoring = useShowUsesDeviceScoring(showId);
  const formJudgeId = useClassFormSlots().judgeId;
  const stored = isClassOnPaper(sourceClass.scoresOnPaper, usesDeviceScoring);
  const switchable = canSwitchScoring(sourceClass.lifecycle);
  const { classOnPaper, judgeOnPaper } = draft.draft;
  const onPaper = classOnPaper ?? judgeOnPaper ?? stored;
  const checked = judgeOnPaper !== undefined;
  // Back to what is stored is no change at all.
  const draftClass = (next: boolean) => draft.setClassOnPaper(next === stored ? undefined : next);

  const judgeId = draft.effectiveJudgeId;
  const model = judgeId
    ? judgeScoringModel(draft.projectedClasses, judgeId, usesDeviceScoring)
    : null;
  // A judge changed in the form's own field is not the one this box would reach.
  const sameJudge = formJudgeId === undefined || normalizeJudgeId(formJudgeId) === judgeId;
  // With only this class to switch, the box would say nothing the buttons do not.
  const offered =
    switchable && sameJudge && (model?.targets.some(t => t.id !== sourceClass.id) ?? false);

  // A box that is not on screen must not save: drop its choice and keep this class's own.
  const { setJudgeOnPaper, setClassOnPaper } = draft;
  useEffect(() => {
    if (offered || judgeOnPaper === undefined) return;
    const kept = classOnPaper ?? judgeOnPaper;
    setJudgeOnPaper(undefined);
    if (switchable && kept !== stored) setClassOnPaper(kept);
  }, [offered, switchable, stored, classOnPaper, judgeOnPaper, setJudgeOnPaper, setClassOnPaper]);

  if (!switchable) {
    return (
      <span className="font-medium">
        {stored === null ? '' : stored ? SCORING_COPY.donePaper : SCORING_COPY.donePhone}
      </span>
    );
  }

  return (
    <div className="space-y-2">
      <ClassScoringSwitch
        className={className}
        onPaper={onPaper}
        showUsesDeviceScoring={usesDeviceScoring}
        onChoose={next => {
          if (checked) draft.setJudgeOnPaper(next);
          // Kept under the box's choice too, so it outlives a change of judge.
          draftClass(next);
        }}
      />
      {model && offered && (
        <JudgeScoringChoice
          judgeName={judgeName || 'this judge'}
          model={model}
          onPaper={onPaper}
          checked={checked}
          onToggle={next => {
            if (onPaper === null) return;
            draft.setJudgeOnPaper(next ? onPaper : undefined);
            draftClass(onPaper);
          }}
        />
      )}
    </div>
  );
}
