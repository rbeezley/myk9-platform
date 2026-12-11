/**
 * "Query speed" card on /admin/health (MYK9-2932): how long the heaviest database queries took
 * last night compared with the week before, so a fix shows up as a drop.
 *
 * INTENT: a number is never shown as a verdict without its call count, and a query with too few
 * calls says "not enough calls" instead of faster or slower. A failed read says so; it never shows
 * an empty table as if nothing was slow.
 */
import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import {
  STALE_AFTER_HOURS,
  buildQuerySpeedView,
  formatChange,
  formatMs,
  snapshotAgeHours,
  snapshotCount,
  type QuerySpeedSummary,
} from '@/features/admin-system-health/querySpeedSelectors';
import { useQuerySpeedSnapshots } from '@/features/admin-system-health/useQuerySpeedSnapshots';
import { BoardCard, Eyebrow } from './HealthBoardPrimitives';

function Sparkline({ series, label }: { series: number[]; label: string }) {
  if (series.length < 2) return null;
  const max = Math.max(...series);
  const min = Math.min(...series);
  const span = max - min || 1;
  const points = series
    .map((v, i) => `${(i / (series.length - 1)) * 60},${16 - ((v - min) / span) * 14}`)
    .join(' ');
  return (
    <svg width="60" height="18" viewBox="0 0 60 18" role="img" aria-label={label}>
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-muted-foreground"
      />
    </svg>
  );
}

function TrendText({ row }: { row: QuerySpeedSummary }) {
  if (row.trend === 'new' || row.changeFraction === null) {
    return <span className="text-muted-foreground">not enough to compare</span>;
  }
  const cls =
    row.trend === 'faster'
      ? 'text-success'
      : row.trend === 'slower'
        ? 'text-warning'
        : 'text-muted-foreground';
  return (
    <span className={cn('font-medium', cls)}>
      {row.trend === 'steady' ? 'steady' : `${formatChange(row.changeFraction)} ${row.trend}`}
    </span>
  );
}

export function QuerySpeedCard() {
  const { data, isLoading, error, refetch } = useQuerySpeedSnapshots();
  const view = useMemo(() => buildQuerySpeedView(data ?? []), [data]);
  const rows = view.rows;
  const ageHours = snapshotAgeHours(view, new Date());
  const nights = useMemo(() => snapshotCount(data ?? []), [data]);

  let body;
  if (isLoading) {
    body = <p className="mt-2 text-sm text-muted-foreground">Loading query times</p>;
  } else if (error) {
    body = (
      <p className="mt-2 text-sm text-destructive">
        Couldn&rsquo;t read the query times.{' '}
        <button
          type="button"
          className="underline underline-offset-4"
          onClick={() => void refetch()}
        >
          Try again
        </button>
      </p>
    );
  } else if (nights < 2) {
    body = (
      <p className="mt-2 text-sm text-muted-foreground">
        {nights === 0
          ? 'No snapshots yet. The first one is taken overnight.'
          : 'One snapshot so far. Comparing needs a second night.'}
      </p>
    );
  } else if (rows.length === 0) {
    body = (
      <p className="mt-2 text-sm text-muted-foreground">
        No query has a comparison for the latest snapshot.
      </p>
    );
  } else {
    body = (
      <ul className="mt-3 flex flex-col divide-y divide-border">
        {rows.map(row => (
          <li key={row.queryid} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="min-w-0 flex-1 basis-40 text-sm font-medium">{row.label}</span>
            <Sparkline series={row.series} label={`${row.label}: mean time per night`} />
            <span className="font-mono text-sm tabular-nums">
              {formatMs(row.latestMeanMs)}
              {row.baselineMeanMs !== null && (
                <span className="text-xs text-muted-foreground">
                  {' '}
                  (was {formatMs(row.baselineMeanMs)})
                </span>
              )}
            </span>
            <span className="text-xs text-muted-foreground">{row.latestCalls} calls</span>
            <span className="text-sm">
              <TrendText row={row} />
            </span>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <BoardCard>
      <Eyebrow as="h2">Query speed</Eyebrow>
      <p className="mt-1 text-xs text-muted-foreground">
        Mean time last night, against the week before. Heaviest queries first.
      </p>
      {ageHours !== null && ageHours > STALE_AFTER_HOURS && (
        <p className="mt-2 text-sm text-warning">
          The newest snapshot is {Math.round(ageHours / 24)} days old, so these numbers are not from
          last night. Check the nightly job.
        </p>
      )}
      {body}
      {view.missingCount > 0 && rows.length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {view.missingCount} other {view.missingCount === 1 ? 'query' : 'queries'} had no calls to
          compare last night.
        </p>
      )}
    </BoardCard>
  );
}
