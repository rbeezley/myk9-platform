import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { PageShell } from '@/components/common/PageShell';
import { useViewerPersonId } from '@/components/dogs/DogDetailsMain/useDogViewerRelationship';
import { withEntryDogContext } from '@/features/registration/entryDogContext';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';

interface ManagerEntryHandoffProps {
  showId: string;
  entryDogId: string | null;
  /** The signed-in show page would offer "Enter this show", and no management page was asked for. */
  canEnter: boolean;
  /** The manager surface, shown whenever there is no entry to hand off to. */
  children: React.ReactNode;
}

/**
 * MYK9-3730: a manager who pressed "Enter a show" on their own dog goes straight
 * to the entry steps. Show Desk has no entry button. Another owner's dog stays
 * on Show Desk, where "Add entry" takes it.
 *
 * It stands for pressing the signed-in page's "Enter this show", so it uses that
 * button's rule and leaves full classes and payments to the entry steps. It
 * decides once, on arrival: Show Desk, once shown, is never pulled away.
 */
export function ManagerEntryHandoff(props: ManagerEntryHandoffProps) {
  return <ArrivalHandoff key={props.showId} {...props} />;
}

function ArrivalHandoff({ showId, entryDogId, canEnter, children }: ManagerEntryHandoffProps) {
  const [dogOnArrival] = useState(() => (canEnter ? entryDogId : null));
  if (!dogOnArrival) return <>{children}</>;
  return (
    <OwnDogHandoff showId={showId} entryDogId={dogOnArrival}>
      {children}
    </OwnDogHandoff>
  );
}

function OwnDogHandoff({
  showId,
  entryDogId,
  children,
}: {
  showId: string;
  entryDogId: string;
  children: React.ReactNode;
}) {
  const { dogs, isReady, rosterError } = useDogStoreCompat();
  const viewerPersonId = useViewerPersonId();
  const [stayed, setStayed] = useState(false);

  if (stayed) return <>{children}</>;

  if (!isReady && !rosterError) {
    return (
      <PageShell>
        <LoadingSkeleton variant="cards" heading="Loading show" />
      </PageShell>
    );
  }

  const dog = dogs.find(candidate => candidate.id === entryDogId);
  const isOwnDog =
    !!viewerPersonId &&
    !!dog &&
    (dog.ownerId === viewerPersonId || dog.coOwnerId === viewerPersonId);
  if (!isOwnDog) {
    setStayed(true);
    return <>{children}</>;
  }

  return <Navigate to={withEntryDogContext(`/shows/${showId}/register`, entryDogId)} replace />;
}
