/**
 * The dog Overview: next show, recent results, and the welcome, retired and
 * memorial states (MYK9-3362).
 */
import React from 'react';
import { useDogActivity } from '@/features/_shared/hooks/useDogActivity';
import { useManualResultsQuery } from '@/hooks/queries/useManualResultsDatabase';
import type { Dog } from '@/types/dog-types';
import { formatDisplayDate, isInactiveDog } from './utils';
import DogWelcomeCard, { type DogWelcomeActions } from './DogWelcomeCard';
import NextShowSection from './NextShowSection';
import RecentResultsSection from './RecentResultsSection';

interface ActivityTabProps {
  dogId: string;
  dogName: string;
  role: 'exhibitor' | 'secretary';
  /** Needed for the status and welcome states. */
  dog?: Dog | undefined;
  /** The viewer's own dog, whose entry is on their My Shows page. */
  ownEntry?: boolean | undefined;
  coOwner?: boolean | undefined;
  welcomeActions?: DogWelcomeActions | undefined;
  /** Sections that follow the activity; the welcome replaces them. */
  children?: React.ReactNode;
}

function StatusNote({ dog, dogName }: { dog: Dog; dogName: string }) {
  if (dog.status === 'deceased') {
    return (
      <section className="myk9-section-card text-center">
        <h2 className="text-xl font-semibold">In memory of {dogName}</h2>
        {dog.deceasedDate && (
          <p className="text-muted-foreground">Passed away {formatDisplayDate(dog.deceasedDate)}</p>
        )}
        <p className="mt-2 text-sm text-muted-foreground">Records and titles are kept here.</p>
      </section>
    );
  }
  return (
    <p className="text-muted-foreground">{dogName} is retired. Records and titles are kept here.</p>
  );
}

const ActivityTab: React.FC<ActivityTabProps> = ({
  dogId,
  dogName,
  role,
  dog,
  ownEntry = false,
  coOwner = false,
  welcomeActions,
  children,
}) => {
  const {
    upcoming,
    recentResults,
    entryCount,
    isLoading,
    isError,
    canTrustEmpty,
    resultsVerified,
    refetch,
  } = useDogActivity(dogId);
  const inactive = isInactiveDog(dog);
  // An empty list is only "nothing booked" when the read actually resolved.
  const upcomingUnresolved = upcoming.length === 0 && (isError || !canTrustEmpty);
  // "New" needs the same proof: no rows at all, from a read that can vouch for that.
  const noEntries = ownEntry && !inactive && canTrustEmpty && !isError && entryCount === 0;
  // A dog with hand-added results has a history here too, so it is not new.
  const manual = useManualResultsQuery(dogId, noEntries);
  const isNewDog = noEntries && manual.data?.length === 0;

  if (isLoading || (noEntries && manual.isLoading)) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading activity">
        {[0, 1].map(i => (
          <div key={i} className="myk9-section-card">
            <div className="h-4 w-32 bg-muted animate-pulse rounded mb-3" />
            <div className="h-12 bg-muted animate-pulse rounded" />
          </div>
        ))}
      </div>
    );
  }

  if (isNewDog && dog && welcomeActions) {
    return <DogWelcomeCard dog={dog} dogName={dogName} actions={welcomeActions} />;
  }

  return (
    <div className="space-y-8">
      {inactive && dog && <StatusNote dog={dog} dogName={dogName} />}
      {/* A retired or memorial page has no "next show" to prompt for, but an entry
          still on the books (and any money on it) stays in sight. */}
      {(!inactive || upcoming.length > 0) && (
        <NextShowSection
          title={inactive ? 'Entries still open' : undefined}
          dogName={dogName}
          upcoming={upcoming}
          viewer={role}
          unresolved={upcomingUnresolved}
          isError={isError}
          paymentVerified={canTrustEmpty}
          ownEntry={ownEntry}
          coOwner={coOwner}
          onRetry={() => void refetch()}
        />
      )}
      {children}
      <RecentResultsSection
        title={inactive ? 'Last results' : 'Recent results'}
        results={recentResults}
        resultsVerified={resultsVerified}
        // For an inactive dog a failed entry read must still say so.
        resultsUnavailable={
          (!resultsVerified && canTrustEmpty && !isError) || (inactive && upcomingUnresolved)
        }
        onRetry={() => void refetch()}
      />
    </div>
  );
};

export default ActivityTab;
