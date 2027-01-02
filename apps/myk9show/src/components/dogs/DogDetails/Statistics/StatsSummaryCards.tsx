import React from 'react';
import type { PerformanceSummary, StatusBreakdown } from '@/services/performanceStatsEngine';

interface StatsSummaryCardsProps {
  summary: PerformanceSummary;
  overall: StatusBreakdown;
}

/** Runs that did not qualify, named by how they ended. */
function missedRuns(overall: StatusBreakdown): string {
  const parts = [
    overall.nq > 0 && `${overall.nq} NQ`,
    overall.excused > 0 && `${overall.excused} excused`,
    overall.disqualified > 0 && `${overall.disqualified} DQ`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'All qualified';
}

const StatsSummaryCards: React.FC<StatsSummaryCardsProps> = ({ summary, overall }) => {
  const cards = [
    {
      label: 'Qualifying rate',
      value: `${overall.qRate}%`,
      detail: `${overall.qualified} of ${overall.total}`,
    },
    { label: 'Runs', value: overall.total, detail: missedRuns(overall) },
    { label: 'Shows', value: summary.showCount, detail: 'All time' },
  ];

  // Not `myk9-section-card`: its fixed padding leaves no room for three across a phone.
  return (
    <dl className="grid grid-cols-3 gap-2 sm:gap-4">
      {cards.map(card => (
        <div key={card.label} className="min-w-0 rounded-xl border bg-card p-2 sm:p-5">
          <dt className="text-sm text-muted-foreground">{card.label}</dt>
          <dd className="text-xl font-bold tabular-nums sm:text-2xl">{card.value}</dd>
          <dd className="text-sm text-muted-foreground">{card.detail}</dd>
        </div>
      ))}
    </dl>
  );
};

export default StatsSummaryCards;
