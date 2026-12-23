import React, { lazy, Suspense, useState } from 'react';
import { TabContentSkeleton } from './Skeletons';
import SectionCardHeader from './SectionCardHeader';

const UpcomingShowsSection = lazy(
  () => import('@/components/dogs/DogDetails/Competitions/UpcomingShows/UpcomingShowsSection')
);
const PastResultsSection = lazy(
  () => import('@/components/dogs/DogDetails/Competitions/PastResults/PastResultsSection')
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

/** The Shows tab: what this dog is entered in, then what it has run. */
const ShowsSection: React.FC<ShowsSectionProps> = ({ dogId, isPremium, viewer, coOwner }) => {
  const [addShowOpen, setAddShowOpen] = useState(false);
  const [addResultOpen, setAddResultOpen] = useState(false);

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
      <section className="myk9-section-card" aria-label="Results">
        <SectionCardHeader
          title="Results"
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

export default ShowsSection;
