/**
 * Overview's recent results. Placement and "preliminary" come from the result
 * release rules; an unknown release claims neither.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { resultStatusLabel } from '@/components/common/resultStatusLabel';
import {
  formatActivityDate,
  getEntryDisplayDate,
  type DogActivityEntry,
} from '@/features/_shared/dogActivity';
import { deriveResultReleaseDisplay } from '@/features/result-card';
import { formatOrdinal } from '@/features/result-card/resultCardModel';
import { formatFaultCount } from '@/features/_shared/faultLabel';
import { formatSecondsAsMSSCC } from '@/lib/format/searchTime';
import OverviewHeading from './OverviewHeading';
import { useDogSectionHref } from './useDogDetailsNavigation';

function ResultRow({
  entry,
  resultsVerified,
}: {
  entry: DogActivityEntry;
  resultsVerified: boolean;
}) {
  const showName = entry.show?.name ?? 'Unknown show';
  const className = entry.class?.name ?? 'Unknown class';
  const date = formatActivityDate(getEntryDisplayDate(entry))?.monthDay;
  const qualified = entry.result_status === 'qualified';
  // Faults only on a qualifying run and only when present (at-show Completed
  // tab rule); the authorized result view already nulls withheld faults.
  const faultLabel = qualified ? formatFaultCount(entry.total_faults) : null;
  const showHref = entry.show?.id
    ? entry.trial_id && entry.class?.id
      ? `/shows/${entry.show.id}/trials/${entry.trial_id}/classes/${entry.class.id}`
      : `/shows/${entry.show.id}`
    : undefined;
  const placementValue = entry.final_placement == null ? null : Number(entry.final_placement);
  const releaseKnown = resultsVerified && entry.class_results_released_at !== undefined;
  const release = releaseKnown
    ? deriveResultReleaseDisplay({
        resultsReleasedAt: entry.class_results_released_at,
        judgeSignedOffAt: entry.class?.judge_signed_off_at,
        resultStatus: entry.result_status,
        finalPlacement:
          placementValue != null && Number.isFinite(placementValue) ? placementValue : null,
      })
    : null;
  const mark =
    release?.placement != null
      ? formatOrdinal(release.placement)
      : entry.result_status
        ? resultStatusLabel(entry.result_status)
        : null;

  return (
    <li className="flex items-center gap-3 border-t border-border py-3">
      <span
        className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-sm font-bold ${
          qualified ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground'
        }`}
      >
        {mark}
      </span>
      <div className="min-w-0 flex-1 break-words">
        <p className="text-sm font-semibold">{className}</p>
        <p className="text-sm text-muted-foreground">
          {showHref ? (
            <Link to={showHref} className="hover:text-primary">
              {showName}
            </Link>
          ) : (
            showName
          )}
          {date && `, ${date}`}
        </p>
        {faultLabel && <p className="text-xs text-muted-foreground">{faultLabel}</p>}
        {release?.isPreliminary && <p className="text-xs text-muted-foreground">preliminary</p>}
        {!releaseKnown && (
          <p className="text-xs text-muted-foreground">Posting status unavailable</p>
        )}
      </div>
      {entry.search_time_seconds != null && (
        <span className="flex-shrink-0 font-mono text-sm font-semibold tabular-nums">
          {formatSecondsAsMSSCC(entry.search_time_seconds)}
        </span>
      )}
    </li>
  );
}

// A run the dog started. Absent and withdrawn dogs never ran, so they are not
// part of a qualifying rate; excused and disqualified dogs did (MYK9-1011).
const STARTED_RESULTS: ReadonlySet<string> = new Set([
  'qualified',
  'nq',
  'excused',
  'disqualified',
]);

interface RecentResultsSectionProps {
  dogId: string;
  dogName: string;
  title: string;
  results: DogActivityEntry[];
  resultsVerified: boolean;
  /** The entry list loaded but the authorized result view did not. */
  resultsUnavailable: boolean;
  onRetry: () => void;
}

const RecentResultsSection: React.FC<RecentResultsSectionProps> = ({
  dogId,
  dogName,
  title,
  results,
  resultsVerified,
  resultsUnavailable,
  onRetry,
}) => {
  const showsHref = useDogSectionHref('shows');
  const startedRuns = results.filter(e => STARTED_RESULTS.has(e.result_status ?? '')).length;
  const qualifyingRuns = results.filter(e => e.result_status === 'qualified').length;

  return (
    <>
      {resultsUnavailable && (
        <div className="myk9-section-card">
          <p className="text-sm text-muted-foreground">Recent results unavailable right now.</p>
          <Button variant="outline" className="mt-3 min-h-11" onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
      {results.length > 0 && (
        <section>
          <OverviewHeading title={title} linkLabel="All results" linkTo={showsHref} replace />
          {startedRuns > 0 && (
            <p className="mb-2 text-sm text-muted-foreground">
              {`${qualifyingRuns}/${startedRuns} qualifying runs`}
            </p>
          )}
          <ul>
            {results.map(e => (
              <ResultRow key={e.id} entry={e} resultsVerified={resultsVerified} />
            ))}
          </ul>
          <Link
            to={`/exhibitor/analytics?dog=${dogId}`}
            className="inline-flex min-h-11 items-center border-t border-border text-sm text-muted-foreground hover:text-primary"
          >
            View full analytics for {dogName} <span aria-hidden="true">&nbsp;→</span>
          </Link>
        </section>
      )}
    </>
  );
};

export default RecentResultsSection;
