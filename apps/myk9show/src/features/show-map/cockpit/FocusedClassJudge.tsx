import { isUnsetJudgeName, judgeNameOrUnsetLabel } from '@/utils/classJudgeDisplay';
import { JudgeChangeWarning } from '@/components/classes/JudgeChangeWarning';
import { ClassJudgeSelect, UNASSIGNED_JUDGE_VALUE } from '@/components/classes/ClassJudgeSelect';
import type { JudgeListStatus } from '@/components/classes/useClassJudgeAssignment';
import { NoJudgesNotice } from '@/components/shows/NoJudgesNotice';
import { SubstituteJudgeEmailOffer } from './SubstituteJudgeEmailOffer';

/**
 * The class panel's Judge setting (MYK9-1323): the shared picker (also behind Select classes' bulk
 * Assign judge). In Edit class a pick is a draft that Save Changes writes (MYK9-2805), so the
 * picker shows `selectedJudgeId` while the stored judge (`assignedJudgeId`) stays the one a change
 * replaces. Before the class starts only; after that it reads as text and points at Edit class
 * (see `judgeLockReason`).
 */
export function FocusedClassJudge({
  showId,
  classId,
  classLabel,
  judgeName,
  assignedJudgeId,
  selectedJudgeId,
  availableJudges,
  organization,
  judgeListStatus,
  lockReason,
  classStatus,
  offerSubstituteEmails = false,
  onJudgeChange,
}: {
  showId: string;
  classId: string;
  classLabel: string;
  judgeName: string | null;
  /** The judge the class has now (saved). */
  assignedJudgeId: string | null;
  /** The judge the picker shows: the drafted pick, else the saved judge. */
  selectedJudgeId: string | null;
  availableJudges: Array<{ id: string; name: string }>;
  /** The show's organization; names the registry when the assigned judge is not qualified for it. */
  organization?: string | null | undefined;
  judgeListStatus: JudgeListStatus;
  /** Why the judge cannot be changed here (`judgeLockReason`); null while it can. */
  lockReason: string | null;
  /** The class's stored status, for the judge-change warning. */
  classStatus?: string | null | undefined;
  /** MYK9-2161: offer the secretary the email telling the class's exhibitors who the new judge is. */
  offerSubstituteEmails?: boolean;
  /** The picked judge id ('TBD' for none); a draft until the dialog saves. */
  onJudgeChange: (judgeId: string) => void;
}) {
  // A judge can be assigned before their name resolves; that is not "not set".
  const name = (
    <span className="font-medium">
      {isUnsetJudgeName(judgeName) && assignedJudgeId
        ? 'Judge assigned'
        : judgeNameOrUnsetLabel(judgeName)}
    </span>
  );

  const substituteOffer = offerSubstituteEmails ? (
    <SubstituteJudgeEmailOffer
      classId={classId}
      classLabel={classLabel}
      assignedJudgeId={assignedJudgeId}
      judgeName={judgeName}
    />
  ) : null;

  if (lockReason) {
    return (
      <div className="space-y-1">
        {name}
        <p className="text-xs text-muted-foreground">{lockReason}</p>
        {substituteOffer}
      </div>
    );
  }

  // The judge list is an online read. Until it arrives the picker could only label the
  // assigned judge "unavailable", so show the name; offline or failed, also say why.
  if (judgeListStatus !== 'ready') {
    return (
      <div className="space-y-1">
        {name}
        {judgeListStatus === 'error' && (
          <p className="text-xs text-muted-foreground">
            We couldn&apos;t load the judge list. Try again when you&apos;re back online.
          </p>
        )}
        {substituteOffer}
      </div>
    );
  }

  if (availableJudges.length === 0 && selectedJudgeId === null) {
    return (
      <NoJudgesNotice
        showId={showId}
        message="No judges are available to assign to this class yet."
      />
    );
  }

  return (
    <div className="space-y-1">
      <ClassJudgeSelect
        classId={classId}
        classLabel={classLabel}
        assignedJudgeId={selectedJudgeId}
        availableJudges={availableJudges}
        organization={organization}
        canAssign
        onJudgeChange={(changedClassId, judgeId) => {
          if (changedClassId === classId) onJudgeChange(judgeId);
        }}
      />
      <JudgeChangeWarning
        classId={classId}
        classStatus={classStatus}
        outgoingJudgeId={assignedJudgeId}
        outgoingJudgeName={judgeName}
        selectedJudgeId={selectedJudgeId ?? UNASSIGNED_JUDGE_VALUE}
      />
      {substituteOffer}
    </div>
  );
}
