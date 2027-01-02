import React, { useState } from 'react';
import { AlertCircle, BarChart3, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePerformanceStatistics } from '@/hooks/usePerformanceStatistics';
import StatsSummaryCards from './StatsSummaryCards';
import RateBars, { RateList } from './RateBars';
import type { ResultFilter } from './resultFilter';
import PendingReleaseNote from '../PendingReleaseNote';
import { Skeleton } from '@/components/common/SkeletonLoaders';

/** As many 20rem columns as fit: the element and level cards pair up only with room. */
const SIDE_BY_SIDE: React.CSSProperties = {
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(20rem, 100%), 1fr))',
};

interface PerformanceStatisticsSectionProps {
  dogId: string;
  filter: ResultFilter | null;
  /** Picks an element or level; picking the picked one again clears it. */
  onSelect: (filter: ResultFilter) => void;
}

const PerformanceStatisticsSection: React.FC<PerformanceStatisticsSectionProps> = ({
  dogId,
  filter,
  onSelect,
}) => {
  const [judgesOpen, setJudgesOpen] = useState(false);
  const { stats, unreleasedCount, isLoading, isError, refetch, judgeStatus, retryJudges } =
    usePerformanceStatistics(dogId, { withJudges: true });

  if (isLoading) {
    return (
      <div role="status" aria-label="Loading performance statistics" className="space-y-6">
        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-24 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {Array.from({ length: 2 }).map((_, index) => (
            <Skeleton key={index} className="h-64 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div
        role="alert"
        className="bg-background rounded-xl shadow-sm p-6 border flex flex-col items-center justify-center min-h-[200px] gap-2"
      >
        <AlertCircle className="h-8 w-8 text-destructive" />
        <p className="text-sm text-muted-foreground">
          We couldn&rsquo;t load performance statistics. Please try again.
        </p>
        <Button size="sm" variant="outline" onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  if (!stats || stats.overall.total === 0) {
    if (unreleasedCount > 0) {
      return (
        <div className="bg-background rounded-xl shadow-sm p-6 border">
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <BarChart3 className="h-12 w-12 text-muted-foreground/40 mb-4" />
            <div className="max-w-sm">
              <PendingReleaseNote count={unreleasedCount} />
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="bg-background rounded-xl shadow-sm p-6 border">
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <BarChart3 className="h-12 w-12 text-muted-foreground/40 mb-4" />
          <h3 className="text-lg font-semibold text-foreground mb-1">No scored results yet</h3>
          <p className="text-sm text-muted-foreground max-w-sm">
            Statistics will appear here once your dog has scored results from competitions or manual
            entries.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PendingReleaseNote count={unreleasedCount} />
      <StatsSummaryCards summary={stats.summary} overall={stats.overall} />

      {/* Side by side by the room this column has, not the window's width. */}
      <div className="grid items-start gap-6" style={SIDE_BY_SIDE}>
        <RateBars
          title="By element"
          rows={stats.byElement.map(e => ({
            key: e.element,
            label: e.element,
            breakdown: e.breakdown,
          }))}
          selected={filter?.kind === 'element' ? filter.value : undefined}
          onSelect={value => onSelect({ kind: 'element', value })}
        />
        <RateBars
          title="By level"
          rows={stats.byLevel.map(l => ({
            key: l.level,
            label: l.level,
            breakdown: l.breakdown,
          }))}
          selected={filter?.kind === 'level' ? filter.value : undefined}
          onSelect={value => onSelect({ kind: 'level', value })}
        />
      </div>

      {(judgeStatus !== 'ready' || stats.byJudge.length > 0) && (
        <div className="myk9-section-card">
          <button
            type="button"
            aria-expanded={judgesOpen}
            onClick={() => setJudgesOpen(open => !open)}
            className="flex min-h-11 w-full items-center justify-between text-base font-semibold"
          >
            By judge
            <ChevronDown
              aria-hidden="true"
              className={`h-5 w-5 ${judgesOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {judgesOpen &&
            (judgeStatus === 'loading' ? (
              <Skeleton className="h-32 rounded-xl" />
            ) : judgeStatus === 'unavailable' ? (
              <div role="alert" className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  We couldn&rsquo;t load judge names, so results by judge are not shown.
                </p>
                <Button variant="outline" className="h-11" onClick={retryJudges}>
                  Try again
                </Button>
              </div>
            ) : (
              <RateList
                rows={stats.byJudge.slice(0, 10).map(j => {
                  const label = j.namesake > 1 ? `${j.judge} (${j.namesake})` : j.judge;
                  return { key: label, label, breakdown: j.breakdown };
                })}
              />
            ))}
        </div>
      )}
    </div>
  );
};

export default PerformanceStatisticsSection;
