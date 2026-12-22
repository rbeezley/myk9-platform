import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, BarChart3 } from 'lucide-react';
import { BlurGate } from '@/components/common/BlurGate';
import { Button } from '@/components/ui/button';
import { features } from '@/config/features';
import { TabContentSkeleton } from './Skeletons';
import SectionCardHeader from './SectionCardHeader';
import type { TitlesView } from './dogDetailsSections';

const TitleProgressSection = lazy(
  () => import('@/components/dogs/DogDetails/TitleTracking/TitleProgressSection')
);
const AchievementsSection = lazy(
  () => import('@/components/dogs/DogDetails/Competitions/Achievements/AchievementsSection')
);
const PerformanceStatisticsSection = lazy(
  () => import('@/components/dogs/DogDetails/Statistics/PerformanceStatisticsSection')
);

interface TitlesSectionProps {
  dogId: string;
  ownerId: string;
  view: TitlesView;
  onViewChange: (view: TitlesView) => void;
  /** Premium AUTHORIZATION (`canAuthorizePremium`): gates adding, editing and deleting an achievement. */
  isPremium: boolean;
  /** Free-user DISPLAY lock on title progress and statistics. */
  locked: boolean;
}

/**
 * The Titles tab: achievements (short, earned) above title progress (long), with
 * statistics one press away.
 */
const TitlesSection: React.FC<TitlesSectionProps> = ({
  dogId,
  ownerId,
  view,
  onViewChange,
  isPremium,
  locked,
}) => {
  const [addAchievementOpen, setAddAchievementOpen] = useState(false);
  const statistics = view === 'statistics' && features.statisticsTab;
  const switchRef = useRef<HTMLButtonElement>(null);
  const focusSwitch = useRef(false);

  // The pressed button is replaced by its opposite; keep the reader on it.
  useEffect(() => {
    if (focusSwitch.current) switchRef.current?.focus();
    focusSwitch.current = false;
  }, [statistics]);

  const show = (next: TitlesView) => {
    focusSwitch.current = true;
    onViewChange(next);
  };

  return (
    <div className="space-y-6">
      {features.statisticsTab && (
        <div className="flex justify-end">
          <Button
            ref={switchRef}
            variant="outline"
            className="h-11 gap-1.5"
            onClick={() => show(statistics ? 'progress' : 'statistics')}
          >
            {statistics ? (
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            ) : (
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
            )}
            {statistics ? 'Back to titles' : 'Statistics'}
          </Button>
        </div>
      )}

      {statistics ? (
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
      ) : (
        <>
          <section className="myk9-section-card" aria-label="Achievements">
            <SectionCardHeader
              title="Achievements"
              addLabel="Add external achievement"
              onAdd={isPremium ? () => setAddAchievementOpen(true) : undefined}
            />
            <Suspense fallback={<TabContentSkeleton />}>
              <AchievementsSection
                dogId={dogId}
                canWrite={isPremium}
                addDialogOpen={addAchievementOpen}
                setAddDialogOpen={setAddAchievementOpen}
              />
            </Suspense>
          </section>
          <BlurGate
            locked={locked}
            trackingContext="title-progress"
            title="Title Progress"
            description="Monitor your dog's progress toward titles and certifications."
          >
            <Suspense fallback={<TabContentSkeleton />}>
              <TitleProgressSection dogId={dogId} ownerId={ownerId} />
            </Suspense>
          </BlurGate>
        </>
      )}
    </div>
  );
};

export default TitlesSection;
