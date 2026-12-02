import React from 'react';
import { Calendar, Clock, WifiOff } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ResultBadge, type ResultStatus } from '@/components/common/ResultBadge';
import { Link } from 'react-router-dom';
import {
  formatActivityDate,
  getEntryDisplayDate,
  type DogActivityEntry,
} from '@/features/_shared/dogActivity';
import { useDogActivity } from '@/features/_shared/hooks/useDogActivity';
import { deriveEntryPresentation } from '@/services/entryDisplay/entryPresentation';
import { deriveResultReleaseDisplay } from '@/features/result-card';
import { formatFaultCount } from '@/features/_shared/faultLabel';
import { formatSecondsAsMSSCC } from '@/lib/format/searchTime';

interface ActivityTabProps {
  dogId: string;
  dogName: string;
  role: 'exhibitor' | 'secretary';
}

function UpcomingRow({
  entry,
  viewer,
  paymentVerified,
}: {
  entry: DogActivityEntry;
  viewer: 'exhibitor' | 'secretary';
  /** Rows from an unverified replica may carry a stale pending payment; assert no money then. */
  paymentVerified: boolean;
}) {
  const showName = entry.show?.name ?? 'Unknown show';
  const className = entry.class?.name ?? 'Unknown class';
  const formattedDate = formatActivityDate(getEntryDisplayDate(entry));
  const showHref = entry.show?.id ? `/shows/${entry.show.id}` : undefined;
  // One composed status line in the viewer's voice — never the raw enum
  // ("submitted") or a bare "pending" (UX walk remediation 2.B).
  const { statusLine } = deriveEntryPresentation(
    {
      entryStatus: entry.entry_status ?? null,
      ...(paymentVerified && {
        paymentStatus: entry.payment_status ?? null,
        paymentMethod: entry.payment_method ?? null,
        entryFee: entry.entry_fee ?? null,
      }),
    },
    { viewer }
  );

  return (
    <div className="flex items-start gap-4 py-3 border-t border-border first:border-t-0">
      <div className="w-16 flex-shrink-0 text-right">
        {formattedDate && (
          <>
            <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {formattedDate.weekday}
            </div>
            <div className="font-mono text-sm font-semibold tabular-nums">
              {formattedDate.monthDay}
            </div>
          </>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-4">
        <div className="min-w-0 flex-1 break-words">
          {showHref ? (
            <Link
              to={showHref}
              className="text-sm font-semibold hover:text-primary transition-colors"
            >
              {showName}
            </Link>
          ) : (
            <span className="text-sm font-semibold">{showName}</span>
          )}
          <div className="text-xs text-muted-foreground mt-0.5">{className}</div>
        </div>
        <Badge variant="outline" className="max-w-full self-start text-xs sm:flex-shrink-0">
          {statusLine}
        </Badge>
      </div>
    </div>
  );
}

function ResultRow({
  entry,
  resultsVerified,
}: {
  entry: DogActivityEntry;
  resultsVerified: boolean;
}) {
  const showName = entry.show?.name ?? 'Unknown show';
  const className = entry.class?.name ?? 'Unknown class';
  const formattedDate = formatActivityDate(getEntryDisplayDate(entry));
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

  return (
    <div className="flex items-start gap-4 py-3 border-t border-border first:border-t-0">
      <div className="w-16 flex-shrink-0 text-right">
        {formattedDate && (
          <>
            <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {formattedDate.weekday}
            </div>
            <div className="font-mono text-sm font-semibold tabular-nums">
              {formattedDate.monthDay}
            </div>
          </>
        )}
      </div>
      <div className="flex-1 min-w-0">
        {showHref ? (
          <Link
            to={showHref}
            className="text-sm font-semibold hover:text-primary transition-colors"
          >
            {showName}
          </Link>
        ) : (
          <span className="text-sm font-semibold">{showName}</span>
        )}
        <div className="text-xs text-muted-foreground mt-0.5">{className}</div>
        {entry.search_time_seconds != null && (
          <div className="font-mono text-xs text-muted-foreground mt-0.5">
            {formatSecondsAsMSSCC(entry.search_time_seconds)}
            {release?.placement != null && (
              <span className="ml-2 font-sans font-medium text-amber-600">
                #{release.placement}
              </span>
            )}
          </div>
        )}
        {faultLabel && <div className="text-xs text-muted-foreground">{faultLabel}</div>}
        {release?.isPreliminary && <div className="text-xs text-muted-foreground">preliminary</div>}
        {!releaseKnown && (
          <div className="text-xs text-muted-foreground">Release status unavailable</div>
        )}
      </div>
      <div className="flex-shrink-0">
        {entry.result_status && <ResultBadge resultStatus={entry.result_status} />}
      </div>
    </div>
  );
}

// A run the dog started. Absent and withdrawn dogs never ran, so they are not
// part of a qualifying rate; excused and disqualified dogs did (MYK9-1011).
const STARTED_RESULTS: ReadonlySet<string> = new Set<ResultStatus>([
  'qualified',
  'nq',
  'excused',
  'disqualified',
]);

const ActivityTab: React.FC<ActivityTabProps> = ({ dogId, dogName, role }) => {
  const { upcoming, recentResults, isLoading, isError, canTrustEmpty, resultsVerified, refetch } =
    useDogActivity(dogId);
  const startedRuns = recentResults.filter(e => STARTED_RESULTS.has(e.result_status ?? '')).length;
  const qualifyingRuns = recentResults.filter(e => e.result_status === 'qualified').length;
  // An empty list is only "nothing booked" when the read actually resolved.
  // Career applies the identical rule — see `canTrustEmpty`.
  const upcomingUnresolved = upcoming.length === 0 && (isError || !canTrustEmpty);

  if (isLoading) {
    return (
      <div className="space-y-4">
        {[0, 1].map(i => (
          <Card key={i}>
            <CardContent className="pt-6">
              <div className="h-4 w-32 bg-muted animate-pulse rounded mb-3" />
              <div className="h-12 bg-muted animate-pulse rounded" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Upcoming */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center justify-between text-base font-semibold">
            <span className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              Upcoming
            </span>
            {upcoming.length > 0 && (
              <span className="text-xs font-normal text-muted-foreground">
                {upcoming.length} entr{upcoming.length === 1 ? 'y' : 'ies'} this season
              </span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {upcomingUnresolved ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <WifiOff className="h-8 w-8 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">
                {isError
                  ? `We couldn't load ${dogName}'s entries just now.`
                  : `You're offline, so ${dogName}'s entries may not have loaded.`}
              </p>
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                Try again
              </Button>
            </div>
          ) : upcoming.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <Clock className="h-8 w-8 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">No upcoming entries for {dogName}</p>
              <Button variant="outline" size="sm" asChild>
                <Link to="/shows">Find a show</Link>
              </Button>
            </div>
          ) : (
            <div>
              {upcoming.map(e => (
                <UpcomingRow key={e.id} entry={e} viewer={role} paymentVerified={canTrustEmpty} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent results */}
      {!resultsVerified && canTrustEmpty && !isError && (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Recent results unavailable right now.</p>
            <Button variant="outline" className="mt-3" onClick={() => refetch()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      )}
      {recentResults.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center justify-between text-base font-semibold">
              <span>Recent results</span>
              {startedRuns > 0 && (
                <span className="text-xs font-normal text-muted-foreground">
                  {`${qualifyingRuns}/${startedRuns} qualifying runs`}
                </span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div>
              {recentResults.map(e => (
                <ResultRow key={e.id} entry={e} resultsVerified={resultsVerified} />
              ))}
            </div>
            <div className="pt-3 border-t border-border mt-1">
              <Link
                to={`/exhibitor/analytics?dog=${dogId}`}
                className="text-xs text-muted-foreground hover:text-primary transition-colors"
              >
                View full analytics for {dogName} <span aria-hidden="true">→</span>
              </Link>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default ActivityTab;
