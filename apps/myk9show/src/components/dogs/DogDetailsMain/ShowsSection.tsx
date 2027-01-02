import React, { lazy, Suspense, useState } from 'react';
import { TabContentSkeleton } from './Skeletons';
import SectionCardHeader from './SectionCardHeader';

const UpcomingShowsSection = lazy(
  () => import('@/components/dogs/DogDetails/Competitions/UpcomingShows/UpcomingShowsSection')
);

interface ShowsSectionProps {
  dogId: string;
  /**
   * Premium AUTHORIZATION (`canAuthorizePremium`), not the display tier —
   * it reaches content that offers writes.
   */
  isPremium: boolean;
  /** Whose voice entry status lines speak in — same contract as ActivityTab. */
  viewer: 'exhibitor' | 'secretary';
  coOwner: boolean;
}

/** The Shows tab: what this dog is entered in. What it has run is on Statistics. */
const ShowsSection: React.FC<ShowsSectionProps> = ({ dogId, isPremium, viewer, coOwner }) => {
  const [addShowOpen, setAddShowOpen] = useState(false);

  return (
    <div className="space-y-6">
      <section className="myk9-section-card" aria-label="Upcoming shows">
        <SectionCardHeader
          title="Upcoming shows"
          addLabel="Add external show"
          onAdd={isPremium ? () => setAddShowOpen(true) : undefined}
        />
        <Suspense fallback={<TabContentSkeleton />}>
          <UpcomingShowsSection
            dogId={dogId}
            viewer={viewer}
            coOwner={coOwner}
            showAddDialog={addShowOpen}
            onAddDialogClose={() => setAddShowOpen(false)}
          />
        </Suspense>
      </section>
    </div>
  );
};

export default ShowsSection;
