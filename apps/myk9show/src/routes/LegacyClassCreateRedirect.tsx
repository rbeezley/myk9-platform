/**
 * Redirects for the retired Class Creation page (MYK9-899).
 *
 * The class-create flow is now the show wizard's `add-classes` mode, so the two URLs the
 * old page lived at land there, focused on the same trial:
 *   /shows/:id/classes/:trialId/create  ->  wizard?showId=:id&mode=add-classes&trialId=:trialId
 *   /trials/:trialId/classes/create     ->  the same, with the show looked up from the trial
 */
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { ErrorState } from '@/components/common/ErrorState';
import { useTrialQuery } from '@/hooks/queries/useTrialsDatabase';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { useTrialStore } from '@/store/trialStore';
import { getAddClassesHref } from '@/pages/secretary/ShowCreationWizard/addClassesHref';

export function LegacyShowClassCreateRedirect() {
  const { id, trialId } = useParams<{ id: string; trialId: string }>();
  const { state } = useLocation();
  const { user } = useAuthContext();
  const scope = useShowManageScope(id);
  if (!id) return <Navigate to="/secretary/dashboard" replace />;
  // MYK9-2716: a signed-in account that does not manage this show would meet the wizard's
  // role refusal, which has no way to switch account. The show home carries the notice that has
  // one (the secretary-link marker rides in `state`). Managers keep the wizard.
  if (user && scope.status === 'resolving') return <LoadingSkeleton variant="cards" count={2} />;
  if (user && scope.status === 'resolved' && !scope.canManage) {
    return <Navigate to={`/shows/${id}`} replace state={state} />;
  }
  return <Navigate to={getAddClassesHref(id, trialId)} replace />;
}

export function LegacyTrialClassCreateRedirect() {
  const { trialId } = useParams<{ trialId: string }>();
  if (!trialId) return <Navigate to="/secretary/dashboard" replace />;
  return <TrialClassCreateRedirect key={trialId} trialId={trialId} />;
}

function TrialClassCreateRedirect({ trialId }: { trialId: string }) {
  const storeTrial = useTrialStore(state => state.getTrialById(trialId));
  // A cold browser's store is read from IndexedDB only and can be empty before replication
  // lands, so an empty store proves nothing. Ask the by-id query (the one TrialDetailsPage
  // uses) and only fall back once it has CONFIRMED the trial is absent.
  const {
    data: fetchedTrial,
    isSuccess,
    isError,
    refetch,
  } = useTrialQuery(storeTrial ? undefined : trialId);
  const trial = storeTrial ?? fetchedTrial;

  if (trial?.showId) return <Navigate to={getAddClassesHref(trial.showId, trialId)} replace />;
  if (isError) {
    return (
      <ErrorState
        message="We couldn't load this trial. Check your connection and try again."
        onRetry={() => void refetch()}
        headingLevel={1}
      />
    );
  }
  if (isSuccess) return <Navigate to="/secretary/dashboard" replace />;
  return <LoadingSkeleton variant="cards" count={2} />;
}
