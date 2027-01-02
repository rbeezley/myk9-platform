import React from 'react';
import { usePerformanceStatistics } from '@/hooks/usePerformanceStatistics';
import { strongestElement } from '@/services/performanceStatsEngine';
import OverviewHeading from './OverviewHeading';
import { useDogSectionHref } from './useDogDetailsNavigation';

/**
 * The Overview's way into the dog's statistics (MYK9-3910): three numbers from
 * the same posted and hand-added results the charts count. Nothing until there
 * is a result to count.
 */
const StatisticsCard: React.FC<{ dogId: string }> = ({ dogId }) => {
  const { stats } = usePerformanceStatistics(dogId);
  const href = useDogSectionHref('results');
  if (!stats || stats.overall.total === 0) return null;

  const strongest = strongestElement(stats.byElement);
  const numbers = [
    { label: 'Qualifying rate', value: `${stats.overall.qRate}%` },
    { label: 'Runs', value: String(stats.overall.total) },
    strongest
      ? { label: 'Strongest element', value: strongest }
      : { label: 'Shows', value: String(stats.summary.showCount) },
  ];

  return (
    <section aria-label="Results">
      <OverviewHeading title="Results" linkLabel="All results" linkTo={href} replace />
      <dl className="myk9-section-card grid grid-cols-3 gap-2">
        {numbers.map(({ label, value }) => (
          <div key={label} className="flex min-w-0 flex-col-reverse justify-end">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="break-words text-xl font-bold tabular-nums sm:text-2xl">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

export default StatisticsCard;
