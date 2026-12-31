import { useNavigate } from 'react-router-dom';
import { RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/EmptyState';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { useEntryStore } from '@/store/entryStore';
import { useShowEntriesForUser } from '@/hooks/useShowEntriesForUser';
import { WhereToBe } from './WhereToBe';
import { ShowDogEntries } from './showEntries/ShowDogEntries';
import { WaitlistNotice } from './showEntries/WaitlistNotice';
import { useShowWaitlist } from './showEntries/useShowWaitlist';
import type {
  SubmittedEntryDbRow,
  SubmittedEntryReadState,
} from '@/features/exhibitor-entry/submittedEntryProjection';

interface MyEntriesTabProps {
  showId: string;
  canonicalEntries?: readonly SubmittedEntryDbRow[] | undefined;
  entryDataState?: SubmittedEntryReadState;
  /** The page knows of a place or an offer, even when the wait-list read does not. */
  holdsWaitlistSpot?: boolean;
}

export function MyEntriesTab({
  showId,
  canonicalEntries,
  entryDataState = 'ready',
  holdsWaitlistSpot = false,
}: MyEntriesTabProps) {
  const navigate = useNavigate();
  const loadEntries = useEntryStore(s => s.loadEntries);
  const { allEntries, scheduleEntries, isLoading, isError } = useShowEntriesForUser(
    showId,
    canonicalEntries ? { rows: canonicalEntries, state: entryDataState } : undefined
  );

  const {
    places: waitlistPlaces,
    isLoading: waitlistLoading,
    error: waitlistError,
  } = useShowWaitlist(showId);

  if (isLoading || (allEntries.length === 0 && waitlistLoading)) {
    return <LoadingSkeleton variant="cards" count={3} />;
  }

  if (isError) {
    return (
      <div className="py-12 text-center space-y-4">
        <WaitlistNotice showId={showId} holdsSpot={holdsWaitlistSpot} />
        <p className="text-muted-foreground">
          Failed to load your entries. Please check your connection.
        </p>
        <Button variant="outline" onClick={() => void loadEntries()} className="gap-1.5">
          <RefreshCw className="h-4 w-4" />
          Try again
        </Button>
      </div>
    );
  }

  // A place in line is not an entry, but it is why this person is here.
  if (allEntries.length === 0) {
    if (holdsWaitlistSpot || waitlistPlaces.length > 0 || waitlistError)
      return <WaitlistNotice showId={showId} holdsSpot={holdsWaitlistSpot} />;
    return (
      <EmptyState
        icon={Search}
        title="No entries in this show"
        description="You haven't entered any classes in this show yet."
        action={{
          label: 'Browse Classes',
          onClick: () => navigate(`/shows/${showId}?tab=schedule#classes`),
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <ShowDogEntries
        showId={showId}
        notice={<WaitlistNotice showId={showId} holdsSpot={holdsWaitlistSpot} />}
        // The whole row, so no field the day view can change is left out of the list. Not dogs
        // ahead: the account read does not hold it (MYK9-3861).
        pageRevision={JSON.stringify(allEntries, (key, value: unknown) =>
          key === 'dogsAhead' ? undefined : value
        )}
        byDay={renderActions => (
          <WhereToBe entries={scheduleEntries} showId={showId} renderActions={renderActions} />
        )}
        movedUpFromByEntryId={
          new Map(
            allEntries.flatMap(e => (e.movedUpFrom ? [[e.entryId, e.movedUpFrom] as const] : []))
          )
        }
      />
    </div>
  );
}
