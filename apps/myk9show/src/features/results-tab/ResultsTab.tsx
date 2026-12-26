import { isAkcNationalsEnabled } from '@/features/registries/akcNationals';
import type { ReactNode } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';

import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { getTrialTimezone } from '@/features/registries';
import { finishRedirect } from './finishRedirect';
import { NationalsLeaderboardLink, NationalsLeaderboardView } from './NationalsLeaderboardView';
import { ResultsRefreshFailedAlert } from './ResultsRefreshFailedAlert';
import { ResultsPackets } from './ResultsPackets';
import { effectiveReadState, getShowIdParam, isNationalsLeaderboardView } from './resultsTabRoutes';
import { useResultsTabData } from './useResultsTabData';

/**
 * The Finish tab (MYK9-2693; the address and id stay `results`): the after-the-classes work in
 * order, from the Finish list with its judge-day rows to Submit and Close. A class is posted and
 * printed on Show Desk, so Finish lists no classes; a link that still names one is sent there by
 * {@link finishRedirect}.
 */
export default function ResultsTab({ showStatsLink }: { showStatsLink?: ReactNode } = {}) {
  const showId = getShowIdParam(useParams<{ showId?: string; id?: string }>());
  const [searchParams] = useSearchParams();
  const {
    rows,
    entries,
    showStartDate,
    isNationals,
    rankingKeyState,
    trials,
    readState,
    retry,
    refreshFailed,
    flaggedPulls,
    paymentDue,
    entriesReadable,
    showStatus,
    closedAt,
  } = useResultsTabData(showId);

  // A direct leaderboard URL waits on the nationals flag instead of guessing (MYK9-1516).
  const shownReadState = effectiveReadState(readState, searchParams, rankingKeyState);
  if (shownReadState === 'loading') {
    return (
      <div className="mt-4">
        <LoadingSkeleton variant="cards" count={3} />
      </div>
    );
  }
  if (shownReadState === 'failed' || shownReadState === 'unavailable') {
    return (
      <Alert variant={shownReadState === 'failed' ? 'destructive' : 'default'} className="mt-4">
        <AlertTitle>Couldn&apos;t load the scores</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>
            What is left to finish can&apos;t be trusted until the scores load. Check your
            connection and try again.
          </span>
          <Button type="button" variant="outline" className="min-h-11" onClick={retry}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const redirect = finishRedirect({ showId, params: searchParams, rows, trials });
  if (redirect) return <Navigate to={redirect} replace />;

  // Only a nationals show has the board; the URL alone never opens it elsewhere.
  if (isNationalsLeaderboardView(searchParams, isNationals)) {
    return (
      <NationalsLeaderboardView
        showId={showId}
        entries={entries}
        rows={rows}
        showStartDate={showStartDate}
        refreshFailed={refreshFailed}
        onRetry={retry}
      />
    );
  }

  return (
    <div className="mt-4 space-y-4">
      <h1 className="sr-only">Finish</h1>
      {refreshFailed && <ResultsRefreshFailedAlert onRetry={retry} />}
      <NationalsLeaderboardLink
        showId={showId}
        isNationals={isNationals && isAkcNationalsEnabled()}
      />
      <ResultsPackets
        showId={showId}
        trials={trials}
        rows={rows}
        entries={entries}
        entriesTrusted={!refreshFailed}
        flaggedPulls={flaggedPulls}
        paymentDue={paymentDue}
        entriesReadable={entriesReadable}
        showStatus={showStatus}
        closedAt={closedAt}
        timeZone={getTrialTimezone(trials[0])}
        // MYK9-3249: Show Stats sits beside the "Finish the show" heading, once a dog is scored.
        headerAction={
          showStatsLink && entries.some(entry => entry.is_scored === true)
            ? showStatsLink
            : undefined
        }
      />
    </div>
  );
}
