/**
 * Overview's "Next show" (MYK9-3362): the dog's entries at its soonest upcoming show,
 * as one card. An empty or unresolved read never reads as "nothing booked".
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { Clock, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  formatActivityDate,
  getEntryDisplayDate,
  type DogActivityEntry,
} from '@/features/_shared/dogActivity';
import { deriveEntryPresentation } from '@/services/entryDisplay/entryPresentation';
import { SELECTED_SHOW_PARAM } from '@/pages/MyEntriesPage/modules/myShowSections';
import { toLocalDate } from '@/utils/date-format';
import OverviewHeading from './OverviewHeading';
import { coOwnerEntriesNote } from './coOwnerEntries';
import { describeSchedule } from './nextShowSchedule';
import { useDogSectionHref } from './useDogDetailsNavigation';

interface NextShowSectionProps {
  dogName: string;
  upcoming: DogActivityEntry[];
  viewer: 'exhibitor' | 'secretary';
  /** The entry list read failed or cannot be trusted as complete. */
  unresolved: boolean;
  isError: boolean;
  /** Rows from an unverified replica may carry a stale pending payment; assert no money then. */
  paymentVerified: boolean;
  /** The viewer's own dog: its entry is on their My Shows page. */
  ownEntry: boolean;
  coOwner: boolean;
  onRetry: () => void;
  /** Retired and memorial pages list what is still on the books, not a "next show". */
  title?: string | undefined;
}

const showKey = (entry: DogActivityEntry) =>
  entry.show?.id ?? entry.show_id ?? entry.show?.name ?? entry.id;

function DateTile({ date }: { date: string | null }) {
  const parsed = date ? toLocalDate(date) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return null;
  return (
    <div className="flex w-16 flex-shrink-0 flex-col items-center self-start rounded-lg bg-muted py-2">
      <span className="text-xs font-semibold uppercase">
        {parsed.toLocaleDateString('en-US', { month: 'short' })}
      </span>
      <span className="text-2xl font-bold leading-tight">{parsed.getDate()}</span>
    </div>
  );
}

function ShowCard({
  entries,
  viewer,
  paymentVerified,
  ownEntry,
}: {
  entries: DogActivityEntry[];
  viewer: 'exhibitor' | 'secretary';
  paymentVerified: boolean;
  ownEntry: boolean;
}) {
  const [first] = entries;
  const showName = first.show?.name ?? 'Unknown show';
  const showId = first.show?.id ?? first.show_id;
  // A show over several days repeats class names, so each then says which day.
  const severalDays = new Set(entries.map(getEntryDisplayDate)).size > 1;
  const rows = entries.map(entry => ({
    id: entry.id,
    date: getEntryDisplayDate(entry),
    className: entry.class?.name ?? 'Unknown class',
    // One composed status line in the viewer's voice, never the raw enum.
    status: deriveEntryPresentation(
      {
        entryStatus: entry.entry_status ?? null,
        ...(paymentVerified && {
          paymentStatus: entry.payment_status ?? null,
          paymentMethod: entry.payment_method ?? null,
          entryFee: entry.entry_fee ?? null,
        }),
      },
      { viewer }
    ).statusLine,
  }));
  const sameStatus = rows.every(row => row.status === rows[0].status);
  const entryHref = !showId
    ? undefined
    : ownEntry
      ? `/exhibitor/entries?${SELECTED_SHOW_PARAM}=${encodeURIComponent(showId)}`
      : `/shows/${showId}`;

  return (
    <div className="myk9-section-card flex items-start gap-4">
      <DateTile date={getEntryDisplayDate(first)} />
      <div className="min-w-0 flex-1 break-words">
        {showId ? (
          <Link to={`/shows/${showId}`} className="font-semibold hover:text-primary">
            {showName}
          </Link>
        ) : (
          <span className="font-semibold">{showName}</span>
        )}
        {sameStatus ? (
          <>
            {describeSchedule(rows).map(line => (
              <p key={line} className="text-sm text-muted-foreground">
                {line}
              </p>
            ))}
            <p className="text-sm font-semibold">{rows[0].status}</p>
          </>
        ) : (
          <ul>
            {rows.map(row => (
              <li key={row.id} className="text-sm">
                <span className="text-muted-foreground">
                  {severalDays && formatActivityDate(row.date)?.monthDay} {row.className}:{' '}
                </span>
                <span className="font-semibold">{row.status}</span>
              </li>
            ))}
          </ul>
        )}
        {entryHref && (
          <Button variant="outline" asChild className="mt-3 min-h-11">
            <Link to={entryHref}>{ownEntry ? 'View entry' : 'View show'}</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

const NextShowSection: React.FC<NextShowSectionProps> = ({
  dogName,
  upcoming,
  viewer,
  unresolved,
  isError,
  paymentVerified,
  ownEntry,
  coOwner,
  onRetry,
  title = 'Next show',
}) => {
  const showsHref = useDogSectionHref('shows');
  const nextKey = upcoming.length > 0 ? showKey(upcoming[0]) : null;
  const nextEntries = upcoming.filter(entry => showKey(entry) === nextKey);
  const laterShows = new Set(upcoming.map(showKey)).size - 1;

  return (
    <section>
      <OverviewHeading title={title} linkLabel="All shows" linkTo={showsHref} replace />
      {unresolved ? (
        <div className="myk9-section-card flex flex-col items-center gap-3 text-center">
          <WifiOff className="h-8 w-8 text-muted-foreground/40" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">
            {isError
              ? `We couldn't load ${dogName}'s entries just now.`
              : `You're offline, so ${dogName}'s entries may not have loaded.`}
          </p>
          <Button variant="outline" className="min-h-11" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : nextEntries.length === 0 ? (
        coOwner ? (
          <p className="myk9-section-card text-sm text-muted-foreground">
            {coOwnerEntriesNote(dogName)}
          </p>
        ) : (
          <div className="myk9-section-card flex flex-col items-center gap-3 text-center">
            <Clock className="h-8 w-8 text-muted-foreground/40" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">No upcoming entries for {dogName}</p>
            <Button variant="outline" className="min-h-11" asChild>
              <Link to="/shows">Find a show</Link>
            </Button>
          </div>
        )
      ) : (
        <>
          <ShowCard
            entries={nextEntries}
            viewer={viewer}
            paymentVerified={paymentVerified}
            ownEntry={ownEntry}
          />
          {coOwner && (
            <p className="mt-2 text-sm text-muted-foreground">{coOwnerEntriesNote(dogName)}</p>
          )}
          {!coOwner && laterShows > 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              {laterShows} more upcoming {laterShows === 1 ? 'show' : 'shows'} under All shows.
            </p>
          )}
        </>
      )}
    </section>
  );
};

export default NextShowSection;
