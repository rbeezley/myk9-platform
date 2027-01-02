import React, { lazy, Suspense, useState } from 'react';
import { BlurGate } from '@/components/common/BlurGate';
import { TabContentSkeleton } from './Skeletons';
import SectionCardHeader from './SectionCardHeader';

const TitleProgressSection = lazy(
  () => import('@/components/dogs/DogDetails/TitleTracking/TitleProgressSection')
);
const AchievementsSection = lazy(
  () => import('@/components/dogs/DogDetails/Competitions/Achievements/AchievementsSection')
);

interface TitlesSectionProps {
  dogId: string;
  ownerId: string;
  /** Premium AUTHORIZATION (`canAuthorizePremium`): gates adding, editing and deleting an achievement. */
  isPremium: boolean;
  /** Free-user DISPLAY lock on title progress. */
  locked: boolean;
}

/** The Titles tab: achievements (short, earned) above title progress (long). */
const TitlesSection: React.FC<TitlesSectionProps> = ({ dogId, ownerId, isPremium, locked }) => {
  const [addAchievementOpen, setAddAchievementOpen] = useState(false);

  return (
    <div className="space-y-6">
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
    </div>
  );
};

export default TitlesSection;
