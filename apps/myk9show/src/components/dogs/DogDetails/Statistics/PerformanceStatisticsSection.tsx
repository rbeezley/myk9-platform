import React from 'react';
import { AlertCircle, BarChart3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useDogSectionHref } from '@/components/dogs/DogDetailsMain/useDogDetailsNavigation';
import { Button } from '@/components/ui/button';
import { usePerformanceStatistics } from '@/hooks/usePerformanceStatistics';
import StatsSummaryCards from './StatsSummaryCards';
import {
  ResultsDistributionChart,
  ElementBreakdownChart,
  JudgePerformanceChart,
  ProgressTimelineChart,
} from './charts';
import PendingReleaseNote from '../PendingReleaseNote';
import { Skeleton } from '@/components/common/SkeletonLoaders';

interface PerformanceStatisticsSectionProps {
  dogId: string;
}

const PerformanceStatisticsSection: React.FC<PerformanceStatisticsSectionProps> = ({ dogId }) => {
  const { stats, unreleasedCount, isLoading, isError, refetch, judgeStatus, retryJudges } =
    usePerformanceStatistics(dogId, { withJudges: true });
  const resultsHref = useDogSectionHref('shows');

  if (isLoading) {
    return (
      <div role="status" aria-label="Loading performance statistics" className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-24 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ResultsDistributionChart overall={stats.overall} />
        <ElementBreakdownChart byElement={stats.byElement} />
        {judgeStatus === 'loading' ? (
          <Skeleton className="h-64 rounded-xl" />
        ) : judgeStatus === 'unavailable' ? (
          <div role="alert" className="border rounded-xl p-4 space-y-3">
            <p className="text-sm text-muted-foreground">
              We couldn&rsquo;t load judge names, so the chart by judge is not shown.
            </p>
            <Button variant="outline" className="h-11" onClick={retryJudges}>
              Try again
            </Button>
          </div>
        ) : (
          <JudgePerformanceChart byJudge={stats.byJudge} />
        )}
        <ProgressTimelineChart timeline={stats.timeline} />
      </div>

      <Link
        to={resultsHref}
        replace
        className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline"
      >
        See every result with time and faults
      </Link>
    </div>
  );
};

export default PerformanceStatisticsSection;
