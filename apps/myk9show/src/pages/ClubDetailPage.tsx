import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ClubDetails } from '@/components/clubs/ClubDetails';
import { ClubsOfflineState } from '@/components/clubs/ClubsOfflineState';
import { DetailPageSkeleton } from '@/components/common/SkeletonLoaders';
import { NotFoundState } from '@/components/common/NotFoundState';
import { DetailStateHeader } from '@/components/layout/DetailStateHeader';
import { GuestAwarePageShell } from '@/components/common/GuestAwarePageShell';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useClubDetailData } from '@/hooks/useClubDetailData';

/**
 * ClubDetailPage is a thin wrapper around ClubDetails for the /clubs/:id route.
 * Loads the club (replica when signed in, server when signed out; see
 * useClubDetailData) and renders ClubDetails.
 */
const ClubDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { club, status, isGuest, retry } = useClubDetailData(id);
  const { user } = useAuthContext();

  if (status === 'loading') {
    const skeleton = (
      <>
        <DetailStateHeader headingOnly />
        <DetailPageSkeleton />
      </>
    );
    // MYK9-3586: signed out, the shell clears the fixed header.
    return user ? skeleton : <GuestAwarePageShell>{skeleton}</GuestAwarePageShell>;
  }

  if (status === 'offline') {
    return (
      <GuestAwarePageShell maxWidth="max-w-xl">
        <DetailStateHeader />
        <ClubsOfflineState
          description="Connect to the internet to see this club."
          onRetry={retry}
        />
      </GuestAwarePageShell>
    );
  }

  if (status === 'unavailable') {
    return (
      <GuestAwarePageShell maxWidth="max-w-xl">
        <DetailStateHeader omitTitle />
        <div className="flex flex-col items-center gap-4 py-10 text-center">
          <h1 className="text-2xl font-semibold">Club details are unavailable</h1>
          <p className="text-muted-foreground">
            We couldn&apos;t check this club right now.
            {!isGuest && ' Your saved club information is still safe.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button onClick={retry} className="min-h-11">
              Try again
            </Button>
            <Button asChild variant="outline" className="min-h-11">
              <Link to="/clubs">Back to clubs</Link>
            </Button>
          </div>
        </div>
      </GuestAwarePageShell>
    );
  }

  if (status === 'not-found') {
    return (
      <GuestAwarePageShell>
        <DetailStateHeader omitTitle />
        <NotFoundState entityName="Club" backTo="/clubs" backLabel="Back to Clubs" />
      </GuestAwarePageShell>
    );
  }

  return <ClubDetails selectedClub={club} />;
};

export default ClubDetailPage;
