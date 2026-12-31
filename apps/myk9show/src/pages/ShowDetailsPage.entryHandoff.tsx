import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { PageShell } from '@/components/common/PageShell';
import { useViewerPersonId } from '@/components/dogs/DogDetailsMain/useDogViewerRelationship';
import { withEntryDogContext } from '@/features/registration/entryDogContext';
import { useDogWithQuery } from '@/hooks/useDogStoreCompat';

/** Longest a manager is held on the loading placeholder before Show Desk is shown. */
const ANSWER_WAIT_MS = 10_000;

/**
 * Whether the show will take this entry: yes, no, or `null` for not known yet.
 * Nothing read while the show is being fetched is an answer: its draft status or
 * entry window may be about to change. A "no" read while the viewer's entries load can still turn
 * into a yes.
 */
export function handoffEntryAnswer({
  managementPage,
  showPending,
  draft,
  canEnter,
  entriesPending,
}: {
  /** A management page was asked for by URL. */
  managementPage: boolean;
  /** The show is being read; the copy on screen may be about to change. */
  showPending: boolean;
  draft: boolean;
  canEnter: boolean;
  entriesPending: boolean;
}): boolean | null {
  if (managementPage) return false;
  if (showPending) return null;
  if (draft) return false;
  if (canEnter) return true;
  return entriesPending ? null : false;
}

interface ManagerEntryHandoffProps {
  showId: string;
  entryDogId: string | null;
  /** The signed-in show page would offer "Enter this show". `null` until that is known. */
  canEnter: boolean | null;
  /** The manager surface, shown whenever there is no entry to hand off to. */
  children: React.ReactNode;
}

/**
 * MYK9-3730: a manager who pressed "Enter a show" on their own dog goes straight
 * to the entry steps. Show Desk has no entry button. Another owner's dog stays
 * on Show Desk, where "Add entry" takes it.
 *
 * It stands for pressing the signed-in page's "Enter this show", so it uses that
 * button's rule and leaves full classes and payments to the entry steps. It waits
 * behind a placeholder until the answers are in, then decides once: Show Desk,
 * once shown, is never pulled away.
 */
export function ManagerEntryHandoff(props: ManagerEntryHandoffProps) {
  return <ArrivalHandoff key={props.showId} {...props} />;
}

function ArrivalHandoff({ showId, entryDogId, canEnter, children }: ManagerEntryHandoffProps) {
  const [dogOnArrival] = useState(() => entryDogId);
  if (!dogOnArrival) return <>{children}</>;
  return (
    <OwnDogHandoff showId={showId} entryDogId={dogOnArrival} canEnter={canEnter}>
      {children}
    </OwnDogHandoff>
  );
}

function OwnDogHandoff({
  showId,
  entryDogId,
  canEnter,
  children,
}: ManagerEntryHandoffProps & { entryDogId: string }) {
  // The one dog, not the whole roster: the same read the dog page shows it from.
  const { dog, isLoading: dogLoading } = useDogWithQuery(entryDogId);
  const viewerPersonId = useViewerPersonId();
  const [stayed, setStayed] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setStayed(true), ANSWER_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);

  if (stayed) return <>{children}</>;

  const isOwnDog =
    dogLoading || !viewerPersonId
      ? null
      : dog?.ownerId === viewerPersonId || dog?.coOwnerId === viewerPersonId;

  if (canEnter === false || isOwnDog === false) {
    setStayed(true);
    return <>{children}</>;
  }
  if (canEnter === null || isOwnDog === null) {
    return (
      <PageShell>
        <LoadingSkeleton variant="cards" heading="Loading show" />
      </PageShell>
    );
  }

  return <Navigate to={withEntryDogContext(`/shows/${showId}/register`, entryDogId)} replace />;
}
