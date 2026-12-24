import { useMemo, type ReactNode } from 'react';
import { ChevronRight, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useLocalEntryForShowToday } from '@/features/at-show/useLocalEntryForShowToday';
import { useMyShowResultsRead } from '@/features/at-show/useMyShowResults';
import { useEntriesPersonId } from '@/hooks/useEntriesPersonId';
import { mergeCanonicalEntry, normalizeCanonicalEntry } from '@/hooks/useShowEntriesForUser';
import { useOnlineStatus } from '@/lib/networkUtils';
import { useTodayClock } from '@/pages/MyEntriesPage/modules/useTodayClock';
import { useEntryStore } from '@/store/entryStore';
import type { SyncableShowEntry } from '@/store/entry-store-types';
import { ringsideShowPath } from '@/utils/exhibitorShowDayLink';
import { buildVenueMapsUrls } from '@/utils/venueMaps';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import type { ClassInfo } from '@/components/shows/tabs/classInfo';
import type {
  SubmittedEntryDbRow,
  SubmittedEntryReadState,
} from '@/features/exhibitor-entry/submittedEntryProjection';
import {
  daysUntil,
  entryCloseLine,
  qualifiedLine,
  runCountLine,
  showPhase,
  uncheckedToday,
  zonesOf,
} from './showStateCard';

interface ExhibitorStateCardProps {
  show: Show;
  trials: readonly Trial[];
  classes: readonly ClassInfo[];
  canEnter: boolean;
  /** Admitted to Ringside by standing (staff, judge or passcode), as the page already knows. */
  hasRingsideAccess: boolean;
  /** The exhibitor's own entry rows, as the page already holds them. */
  entryRows?: readonly SubmittedEntryDbRow[] | undefined;
  entryDataState: SubmittedEntryReadState;
  /** Takes the exhibitor to this run on My Entries. */
  onShowEntry: (entryId: string) => void;
}

/** Their entries with this device's check-ins laid over; null while the read has not answered. */
function useOwnEntries(
  rows: readonly SubmittedEntryDbRow[] | undefined,
  state: SubmittedEntryReadState
): SyncableShowEntry[] | null {
  const stored = useEntryStore(s => s.entries);
  return useMemo(() => {
    if (state !== 'ready') return null;
    const storedById = new Map(stored.map(entry => [entry.id, entry]));
    return (rows ?? []).flatMap(row => {
      const entry = normalizeCanonicalEntry(row);
      return entry ? [mergeCanonicalEntry(entry, storedById.get(entry.id))] : [];
    });
  }, [rows, state, stored]);
}

/** The exhibitor's one short card: before the show, on a show day, or after it. */
export function ExhibitorStateCard(props: ExhibitorStateCardProps) {
  const { show, trials, canEnter } = props;
  const now = useTodayClock();
  const timeZones = zonesOf(trials);
  const phase = showPhase({ ...show, timeZones, now });
  const entries = useOwnEntries(props.entryRows, props.entryDataState);

  if (!phase) return null;
  if (phase === 'completed') return <AfterShow entries={entries} showId={show.id} />;
  if (phase === 'today') return <ShowDay {...props} entries={entries} now={now} />;

  const details = [runCountLine(entries), entryCloseLine(canEnter, show.entryCloseDate)]
    .filter(Boolean)
    .join(' · ');
  const directions = show.location ? buildVenueMapsUrls(show.location).directionsUrl : null;
  return (
    <Card title={daysUntil(show.startDate, timeZones[0]!, now)} details={details}>
      {directions && (
        <Button asChild variant="outline" size="touch">
          <a href={directions} target="_blank" rel="noreferrer">
            <MapPin aria-hidden="true" className="h-4 w-4" />
            Directions
          </a>
        </Button>
      )}
    </Card>
  );
}

/**
 * The Ringside button is a plain link: opening it needs no network and writes nothing. It shows to
 * staff, and to an exhibitor the at-show gate would admit from this device's own entries, so the
 * card keeps no rule of its own about who or which day.
 */
function ShowDay({
  show,
  trials,
  classes,
  entries,
  now,
  hasRingsideAccess,
  onShowEntry,
}: ExhibitorStateCardProps & { entries: SyncableShowEntry[] | null; now: Date }) {
  const unchecked = entries ? uncheckedToday(entries, classes, trials, now) : null;
  const first = unchecked?.[0]?.id;
  const count = unchecked?.length ?? 0;
  const { hasLocalEntryToday } = useLocalEntryForShowToday(useEntriesPersonId(), show.id);
  return (
    <Card
      title="Today"
      body={
        first && (
          <Button
            variant="link"
            className="min-h-11 h-auto whitespace-normal px-0 text-left"
            onClick={() => onShowEntry(first)}
          >
            {count} {count === 1 ? 'run' : 'runs'} not checked in
          </Button>
        )
      }
    >
      {(hasRingsideAccess || hasLocalEntryToday) && (
        <Button asChild size="touch">
          {/* Named, so staff with no dog in do not open an empty "Your dogs today". */}
          <Link to={`${ringsideShowPath(show.id)}?view=${hasLocalEntryToday ? 'mine' : 'all'}`}>
            Ringside
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </Button>
      )}
    </Card>
  );
}

function AfterShow({ entries, showId }: { entries: SyncableShowEntry[] | null; showId: string }) {
  const { results, isLoading, isConfirmed } = useMyShowResultsRead(showId);
  const isOnline = useOnlineStatus();
  // A result count is only as good as the read behind it: unconfirmed, it says nothing.
  const title =
    entries && isOnline && !isLoading && isConfirmed ? qualifiedLine(entries, results) : null;
  return title ? <Card title={title} /> : null;
}

function Card({
  title,
  details,
  body,
  children,
}: {
  title: string | null;
  details?: string;
  body?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label="Your show"
      data-testid="show-state-card"
      className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3"
    >
      <div className="min-w-0">
        {title && <p className="text-lg font-semibold text-foreground">{title}</p>}
        {details && <p className="text-sm text-muted-foreground">{details}</p>}
        {body}
      </div>
      {children}
    </section>
  );
}
