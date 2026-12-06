import { FocusedClassFields } from './FocusedClassFields';
import { FocusedClassJudge } from './FocusedClassJudge';
import { judgeLockReason } from './focusedClassJudgeModel';
import { SubstituteJudgeEmailOffer } from './SubstituteJudgeEmailOffer';
import { FocusedClassStewards } from './FocusedClassStewards';
import { FocusedClassJudgeScoring, FocusedClassScoringField } from './FocusedClassScoringControls';
import { normalizeJudgeId } from '@/components/classes/useClassJudgeAssignment';
import type { useClassJudgeAssignment } from '@/components/classes/useClassJudgeAssignment';
import type { ClassShowDayDraftApi } from './useClassShowDayDraft';
import type { FocusedClassModel, SecretaryCockpitClass } from './secretaryCockpitTypes';

/**
 * The focused class's settings, built from the cockpit's own controls and shown in Edit class
 * (MYK9-2379). Each control keeps the write path it had in the pinned header, but a change is a
 * draft held in `draft` and written by Save Changes (MYK9-2805), never on the pick. Managers only:
 * the panel is not offered to anyone else.
 */
export function FocusedClassSettings({
  showId,
  focused,
  sourceClass,
  timeZone,
  judges,
  showJudge,
  draft,
}: {
  showId: string;
  focused: FocusedClassModel;
  sourceClass: SecretaryCockpitClass;
  timeZone: string;
  judges: ReturnType<typeof useClassJudgeAssignment>;
  /** False once the live judge control would be locked: Edit class's own Judge field takes over. */
  showJudge: boolean;
  draft: ClassShowDayDraftApi;
}) {
  // The judge the class will have once saved, for the scoring choice that follows the judge.
  const drafted = draft.draft.judgeId !== undefined;
  const judgeName = drafted
    ? (judges.availableJudges.find(judge => judge.id === draft.effectiveJudgeId)?.name ?? null)
    : (sourceClass.judgeName ?? null);
  return (
    <FocusedClassFields
      key={focused.id}
      focused={focused}
      sourceClass={sourceClass}
      timeZone={timeZone}
      draft={draft}
      canManageShow
      // The live picker is gated on the class not having started; the judge-related actions
      // keep their own eligibility checks, so they stay after it (MYK9-2379).
      {...(showJudge
        ? {
            judgeControl: (
              <>
                <FocusedClassJudge
                  showId={showId}
                  classId={sourceClass.id}
                  classLabel={focused.name}
                  judgeName={sourceClass.judgeName ?? null}
                  assignedJudgeId={sourceClass.judgeId ?? null}
                  selectedJudgeId={draft.effectiveJudgeId}
                  availableJudges={judges.availableJudges}
                  organization={judges.showOrganization}
                  judgeListStatus={judges.judgeListStatus}
                  lockReason={judgeLockReason(focused)}
                  classStatus={sourceClass.status ?? null}
                  offerSubstituteEmails
                  onJudgeChange={judgeId =>
                    draft.setJudge(
                      normalizeJudgeId(judgeId) === draft.storedJudgeId ? undefined : judgeId
                    )
                  }
                />
                <FocusedClassJudgeScoring showId={showId} judgeName={judgeName} draft={draft} />
              </>
            ),
          }
        : {
            judgeExtras: (
              <>
                <SubstituteJudgeEmailOffer
                  classId={sourceClass.id}
                  classLabel={focused.name}
                  assignedJudgeId={sourceClass.judgeId ?? null}
                  judgeName={sourceClass.judgeName ?? null}
                />
                <FocusedClassJudgeScoring showId={showId} judgeName={judgeName} draft={draft} />
              </>
            ),
          })}
      scoringControl={
        <FocusedClassScoringField
          showId={showId}
          sourceClass={sourceClass}
          className={focused.name}
          draft={draft}
        />
      }
      // A cancelled class has no ring to staff (MYK9-2328).
      {...(sourceClass.lifecycle !== 'cancelled' && {
        stewardControl: (
          <FocusedClassStewards showId={showId} classId={sourceClass.id} draft={draft} />
        ),
      })}
    />
  );
}
