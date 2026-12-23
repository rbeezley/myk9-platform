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
  const stored = isClassOnPaper(sourceClass.scoresOnPaper, usesDeviceScoring);
  if (!canSwitchScoring(sourceClass.lifecycle)) {
    return (
      <span className="font-medium">
        {stored === null ? '' : stored ? SCORING_COPY.donePaper : SCORING_COPY.donePhone}
      </span>
    );
  }
  const { classOnPaper, judgeOnPaper } = draft.draft;
  const onPaper = classOnPaper ?? judgeOnPaper ?? stored;
  const checked = judgeOnPaper !== undefined;
  // Back to what is stored is no change at all.
  const draftClass = (next: boolean) => draft.setClassOnPaper(next === stored ? undefined : next);

  const judgeId = draft.effectiveJudgeId;
  const model = judgeId
    ? judgeScoringModel(draft.projectedClasses, judgeId, usesDeviceScoring)
    : null;
  // With only this class to switch, the box would say nothing the buttons do not.
  const reachesFurther = model?.targets.some(target => target.id !== sourceClass.id) ?? false;

  return (
    <div className="space-y-2">
      <ClassScoringSwitch
        className={className}
        onPaper={onPaper}
        showUsesDeviceScoring={usesDeviceScoring}
        onChoose={next => (checked ? draft.setJudgeOnPaper(next) : draftClass(next))}
      />
      {model && reachesFurther && (
        <JudgeScoringChoice
          judgeName={judgeName || 'this judge'}
          model={model}
          onPaper={onPaper}
          checked={checked}
          onToggle={next => {
            if (onPaper === null) return;
            draft.setJudgeOnPaper(next ? onPaper : undefined);
            // Unchecking keeps what the buttons show for this class.
            if (!next) draftClass(onPaper);
          }}
        />
      )}
    </div>
  );
}
