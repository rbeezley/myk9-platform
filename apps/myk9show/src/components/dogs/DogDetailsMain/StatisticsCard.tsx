import React from 'react';
import { usePerformanceStatistics } from '@/hooks/usePerformanceStatistics';
import OverviewHeading from './OverviewHeading';
import { useDogSectionHref } from './useDogDetailsNavigation';

/**
 * The Overview's way into the dog's statistics (MYK9-3910): three numbers from
 * the same posted and hand-added results the charts count. Nothing until there
 * is a result to count.
 */
const StatisticsCard: React.FC<{ dogId: string }> = ({ dogId }) => {
  const { stats } = usePerformanceStatistics(dogId);
  const href = useDogSectionHref('titles', 'statistics');
  if (!stats || stats.overall.total === 0) return null;

  const fastest = stats.summary.fastestTime;
  const numbers = [
    { label: 'Qualified', value: `${stats.overall.qRate}%` },
    { label: 'Scored entries', value: String(stats.overall.total) },
    { label: 'Fastest time', value: fastest ? `${fastest.seconds.toFixed(2)}s` : null },
  ];

  return (
    <section aria-label="Statistics">
      <OverviewHeading title="Statistics" linkLabel="See charts" linkTo={href} replace />
      <dl className="myk9-section-card grid grid-cols-3 gap-2">
        {numbers.map(({ label, value }) =>
          value === null ? null : (
            <div key={label} className="flex min-w-0 flex-col-reverse justify-end">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="text-xl font-bold tabular-nums sm:text-2xl">{value}</dd>
            </div>
          )
        )}
      </dl>
    </section>
  );
};

export default StatisticsCard;
