import { useShallow } from 'zustand/react/shallow';
import { useUserStore } from '@/store/userStore';
import { countLabel } from '@/utils/pluralize';
import { ReviewWarningCard } from './ReviewNoticeCards';
import { reviewJudgeEligibility, withLoadedJudgeNames } from './reviewJudgeEligibility';
import { useQualifiedWizardJudges } from './useQualifiedWizardJudges';

interface ReviewJudgeEligibilityNoticeProps {
  judgeIds: readonly string[];
  trials: Parameters<typeof reviewJudgeEligibility>[0]['trials'];
  judgeDetails: Record<string, { name: string } | undefined>;
  organization: string | null | undefined;
  /** Opens Officials. Absent where the edit mode cannot reach it. */
  onReviewJudges?: (() => void) | undefined;
}

/** Non-blocking: which assigned judges cannot be confirmed for the show's registry. */
export function ReviewJudgeEligibilityNotice({
  judgeIds,
  trials,
  judgeDetails,
  organization,
  onReviewJudges,
}: ReviewJudgeEligibilityNoticeProps) {
  // Loads people when Review is reached without them.
  useQualifiedWizardJudges(judgeIds, organization);
  const { people, loading, failed } = useUserStore(
    useShallow(state => ({
      people: state.people,
      loading: state.isLoading,
      failed: Boolean(state.error) || state.directoryIncomplete,
    }))
  );
  const result = reviewJudgeEligibility({
    judgeIds,
    trials,
    people,
    organization,
    loading,
    failed,
  });
  if (!result) return null;

  const { registry, unqualifiedIds, uncheckedIds, classCount } = result;
  const loadedNames = withLoadedJudgeNames(judgeDetails, people);
  const names = (ids: string[]) =>
    ids.map(id => loadedNames[id]?.name || 'Unknown Judge').join(', ');

  return (
    <>
      {unqualifiedIds.length > 0 && (
        <ReviewWarningCard
          title={`${countLabel(unqualifiedIds.length, 'judge')} without active ${registry} credentials`}
          data-testid="review-judge-credentials-warning"
          actionLabel="Review judges"
          onAction={onReviewJudges}
        >
          {names(unqualifiedIds)}.{' '}
          {classCount > 0 &&
            `${countLabel(classCount, 'class', 'classes')} assigned to them still ${
              classCount === 1 ? 'counts' : 'count'
            } as having a judge. `}
          Add their {registry} credentials or choose other judges.
        </ReviewWarningCard>
      )}
      {uncheckedIds.length > 0 && (
        <ReviewWarningCard
          title={`Could not check ${registry} credentials`}
          data-testid="review-judge-credentials-unchecked"
          actionLabel="Review judges"
          onAction={onReviewJudges}
        >
          Credentials for {names(uncheckedIds)} could not be loaded.
        </ReviewWarningCard>
      )}
    </>
  );
}
