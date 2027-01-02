import React, { lazy, Suspense, useRef, useState } from 'react';
import { BlurGate } from '@/components/common/BlurGate';
import { Button } from '@/components/ui/button';
import type { ResultFilter } from '@/components/dogs/DogDetails/Statistics/resultFilter';
import { TabContentSkeleton } from './Skeletons';
import SectionCardHeader from './SectionCardHeader';

const PerformanceStatisticsSection = lazy(
  () => import('@/components/dogs/DogDetails/Statistics/PerformanceStatisticsSection')
);
const PastResultsSection = lazy(
  () => import('@/components/dogs/DogDetails/Competitions/PastResults/PastResultsSection')
);

interface StatisticsSectionProps {
  dogId: string;
  /** Premium AUTHORIZATION (`canAuthorizePremium`): gates adding and editing results. */
  isPremium: boolean;
  /** Free-user DISPLAY lock on the charts. The results themselves stay open. */
  locked: boolean;
}

/** The Results tab: the numbers, the charts and every result, in one place (MYK9-3910). */
const StatisticsSection: React.FC<StatisticsSectionProps> = ({ dogId, isPremium, locked }) => {
  const [addResultOpen, setAddResultOpen] = useState(false);
  const [filter, setFilter] = useState<ResultFilter | null>(null);
  const listRef = useRef<HTMLElement>(null);

  const showList = () => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    listRef.current?.scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  };

  const select = (next: ResultFilter) => {
    if (filter?.kind === next.kind && filter.value === next.value) {
      setFilter(null);
      return;
    }
    setFilter(next);
    showList();
  };

  return (
    <div className="space-y-6">
      {!locked && (
        <Button
          variant="link"
          className="min-h-11 px-0 sm:hidden"
          onClick={() => {
            setFilter(null);
            showList();
          }}
        >
          See every result
        </Button>
      )}
      <BlurGate
        locked={locked}
        trackingContext="statistics"
        title="Results"
        description="Visualize your dog's performance trends, qualification rates, and achievements."
      >
        <Suspense fallback={<TabContentSkeleton />}>
          <PerformanceStatisticsSection dogId={dogId} filter={filter} onSelect={select} />
        </Suspense>
      </BlurGate>
      <section
        ref={listRef}
        className="myk9-section-card scroll-mt-24"
        aria-label={filter ? `${filter.value} results` : 'Every result'}
      >
        <SectionCardHeader
          title={filter ? `${filter.value} results` : 'Every result'}
          addLabel="Add external result"
          onAdd={isPremium ? () => setAddResultOpen(true) : undefined}
        />
        {filter && (
          <Button variant="outline" className="mb-3 min-h-11" onClick={() => setFilter(null)}>
            Show all results
          </Button>
        )}
        <Suspense fallback={<TabContentSkeleton />}>
          <PastResultsSection
            dogId={dogId}
            isPremium={isPremium}
            addDialogOpen={addResultOpen}
            setAddDialogOpen={setAddResultOpen}
            filter={filter}
          />
        </Suspense>
      </section>
    </div>
  );
};

export default StatisticsSection;
