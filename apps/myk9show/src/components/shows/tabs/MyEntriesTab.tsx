import { useNavigate } from 'react-router-dom';
import { CalendarDays, ListChecks, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/EmptyState';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { useEntryStore } from '@/store/entryStore';
import { useShowEntriesForUser } from '@/hooks/useShowEntriesForUser';
import { WhereToBe } from './WhereToBe';
import { isOpenWaitlistOfferEntry } from '@/services/entryDisplay/entryDisplaySelectors';
import { ShowDogEntries } from './showEntries/ShowDogEntries';
import { ShowWaitlist } from './showEntries/ShowWaitlist';
import { useShowWaitlist } from './showEntries/useShowWaitlist';
import type {
  SubmittedEntryDbRow,
  SubmittedEntryReadState,
} from '@/features/exhibitor-entry/submittedEntryProjection';

interface MyEntriesTabProps {
  showId: string;
  canonicalEntries?: readonly SubmittedEntryDbRow[] | undefined;
  entryDataState?: SubmittedEntryReadState;
}

export function MyEntriesTab({
  showId,
  canonicalEntries,
  entryDataState = 'ready',
}: MyEntriesTabProps) {
  const navigate = useNavigate();
  const loadEntries = useEntryStore(s => s.loadEntries);
  const own = useShowEntriesForUser(
    showId,
    canonicalEntries ? { rows: canonicalEntries, state: entryDataState } : undefined
  );
  const { isLoading, isError } = own;

  const {
    places: waitlistPlaces,
    isLoading: waitlistLoading,
    error: waitlistError,
  } = useShowWaitlist(showId);
  // As on My Shows (MYK9-2811): an unpaid offer listed with its place is not also an entry or a run.
  const offeredIds = new Set(waitlistPlaces.map(place => place.promotedEntryId));
  const isListedAsOffer = (entry: (typeof own.allEntries)[number]) =>
    isOpenWaitlistOfferEntry(entry.entryStatus) && offeredIds.has(entry.entryId);
  const allEntries = own.allEntries.filter(entry => !isListedAsOffer(entry));
  const hiddenRuns = own.scheduleEntries.filter(isListedAsOffer).length;
  const scheduleEntries = hiddenRuns
    ? own.scheduleEntries.filter(entry => !isListedAsOffer(entry))
    : own.scheduleEntries;
  const totalClasses = own.totalClasses - hiddenRuns;
  const scheduleDogCount = hiddenRuns
    ? new Set(scheduleEntries.map(entry => entry.dogId)).size
    : own.scheduleDogCount;

  if (isLoading || (allEntries.length === 0 && waitlistLoading)) {
    return <LoadingSkeleton variant="cards" count={3} />;
  }

  if (isError) {
    return (
      <div className="py-12 text-center space-y-4">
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

  // Entries the exhibitor holds that are not on the run schedule (withdrawn,
  // scratched, not-accepted, moved-up sources, promotion-expired). This is the
  // exact gap between the "My Entries" tab badge and the schedule figure.
  const offScheduleCount = allEntries.length - scheduleEntries.length;

  // A place in line is not an entry, but it is why this person is here.
  if (allEntries.length === 0) {
    if (waitlistPlaces.length > 0 || waitlistError) return <ShowWaitlist showId={showId} />;
    return (
      <EmptyState
        icon={Search}
        title="No entries in this show"
        description="You haven't entered any classes in this show yet."
        action={{
          label: 'Browse Classes',
          onClick: () => navigate(`/shows/${showId}?tab=details#classes`),
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 sm:flex sm:items-center sm:justify-between sm:gap-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-lg bg-primary/10 p-2 text-primary">
            <CalendarDays className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-foreground">My run schedule</h2>
            {/*
              MYK9-387: this figure and the "My Entries" tab badge measure
              DIFFERENT sets and must not be read as the same number. The badge
              counts every entry the exhibitor holds in this show (its history,
              terminal states included); this line counts only the entries that
              actually run — `isRunnableScheduleStatus` drops withdrawn,
              scratched, not-accepted, moved and promotion-expired rows. Both
              said "classes" before, so a withdrawal made the screen look wrong.
              The label now says "scheduled runs", and the sentence below states
              the remainder outright rather than leaving it to be inferred.
            */}
            <p className="mt-1 text-sm text-muted-foreground">
              {totalClasses} scheduled {totalClasses === 1 ? 'run' : 'runs'} across{' '}
              {scheduleDogCount} {scheduleDogCount === 1 ? 'dog' : 'dogs'}. Times, armbands, judges,
              and results stay together here.
              {offScheduleCount > 0 && (
                <>
                  {' '}
                  {offScheduleCount} other {offScheduleCount === 1 ? 'entry' : 'entries'}{' '}
                  (withdrawn, pulled, moved up, or expired) {offScheduleCount === 1 ? 'is' : 'are'}{' '}
                  listed under By dog but {offScheduleCount === 1 ? 'does' : 'do'} not run.
                </>
              )}
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="touch"
          onClick={() => navigate(`/shows/${showId}?tab=details#classes`)}
          className="mt-4 gap-1.5 sm:mt-0 sm:shrink-0"
        >
          <ListChecks className="h-4 w-4" />
          All classes
        </Button>
      </div>

      <ShowWaitlist showId={showId} />

      <ShowDogEntries
        showId={showId}
        // The whole row, so no field the day view can change is left out of the list.
        pageRevision={JSON.stringify(own.allEntries)}
        byDay={<WhereToBe entries={scheduleEntries} showId={showId} />}
        movedUpFromByEntryId={
          new Map(
            allEntries.flatMap(e => (e.movedUpFrom ? [[e.entryId, e.movedUpFrom] as const] : []))
          )
        }
      />
    </div>
  );
}
