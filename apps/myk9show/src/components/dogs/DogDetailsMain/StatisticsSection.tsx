import React, { lazy, Suspense, useState } from 'react';
import { BlurGate } from '@/components/common/BlurGate';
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

/** The Statistics tab: the numbers, the charts and every result, in one place (MYK9-3910). */
const StatisticsSection: React.FC<StatisticsSectionProps> = ({ dogId, isPremium, locked }) => {
  const [addResultOpen, setAddResultOpen] = useState(false);

  return (
    <div className="space-y-6">
      <BlurGate
        locked={locked}
        trackingContext="statistics"
        title="Statistics"
        description="Visualize your dog's performance trends, qualification rates, and achievements."
      >
        <Suspense fallback={<TabContentSkeleton />}>
          <PerformanceStatisticsSection dogId={dogId} />
        </Suspense>
      </BlurGate>
      <section className="myk9-section-card" aria-label="Every result">
        <SectionCardHeader
          title="Every result"
          addLabel="Add external result"
          onAdd={isPremium ? () => setAddResultOpen(true) : undefined}
        />
        <Suspense fallback={<TabContentSkeleton />}>
          <PastResultsSection
            dogId={dogId}
            isPremium={isPremium}
            addDialogOpen={addResultOpen}
            setAddDialogOpen={setAddResultOpen}
          />
        </Suspense>
      </section>
    </div>
  );
};

export default StatisticsSection;
