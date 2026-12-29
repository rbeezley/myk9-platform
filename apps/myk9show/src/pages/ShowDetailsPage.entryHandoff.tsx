import React from 'react';
import { Navigate } from 'react-router-dom';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { PageShell } from '@/components/common/PageShell';
import { useViewerPersonId } from '@/components/dogs/DogDetailsMain/useDogViewerRelationship';
import { withEntryDogContext } from '@/features/registration/entryDogContext';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';

interface ManagerEntryHandoffProps {
  showId: string;
  entryDogId: string | null;
  /** The show takes entries now and the URL asks for no particular management page. */
  canEnter: boolean;
  /** The manager surface, shown whenever there is no entry to hand off to. */
  children: React.ReactNode;
}

/**
 * MYK9-3730: a manager who pressed "Enter a show" on their own dog goes straight
 * to the entry steps. Show Desk has no entry button. Another owner's dog stays
 * on Show Desk, where "Add entry" takes it.
 */
export function ManagerEntryHandoff({ entryDogId, ...props }: ManagerEntryHandoffProps) {
  if (!entryDogId || !props.canEnter) return <>{props.children}</>;
  return <OwnDogHandoff {...props} entryDogId={entryDogId} />;
}

function OwnDogHandoff({
  showId,
  entryDogId,
  children,
}: Omit<ManagerEntryHandoffProps, 'canEnter' | 'entryDogId'> & { entryDogId: string }) {
  const { dogs, isReady, rosterError } = useDogStoreCompat();
  const viewerPersonId = useViewerPersonId();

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
  if (!isOwnDog) return <>{children}</>;

  return <Navigate to={withEntryDogContext(`/shows/${showId}/register`, entryDogId)} replace />;
}
