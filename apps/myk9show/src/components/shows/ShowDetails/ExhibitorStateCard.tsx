import { ChevronRight, MapPin } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { usePreFavoriteAccountTodayEntries } from '@/features/show-today/accountTodayEntries';
import { useOpenShowDay } from '@/features/show-today/useOpenShowDay';
import { useMyShowResultsRead } from '@/features/at-show/useMyShowResults';
import { useShowEntriesForUser } from '@/hooks/useShowEntriesForUser';
import { useOnlineStatus } from '@/lib/networkUtils';
import { useTodayClock } from '@/pages/MyEntriesPage/modules/useTodayClock';
import { ringsideShowPath } from '@/utils/exhibitorShowDayLink';
import { buildVenueMapsUrls } from '@/utils/venueMaps';
import type { Trial } from '@/components/trials/types/trial.types';
import type { Show } from '@/types/show-types';
import type {
  SubmittedEntryDbRow,
  SubmittedEntryReadState,
} from '@/features/exhibitor-entry/submittedEntryProjection';
import {
  daysUntil,
  entryCloseLine,
  notCheckedInToday,
  qualifiedLine,
  runCountLine,
  isHeldRun,
  showPhase,
  zonesOf,
} from './showStateCard';

interface ExhibitorStateCardProps {
  show: Show;
  trials: readonly Trial[];
  canEnter: boolean;
  canonicalEntries?: readonly SubmittedEntryDbRow[] | undefined;
  entryDataState: SubmittedEntryReadState;
  /** Takes the exhibitor to this run on My Entries. */
  onShowEntry: (entryId: string) => void;
}

/** The exhibitor's one short card: before the show, on a show day, or after it. */
export function ExhibitorStateCard({
  show,
  trials,
  canEnter,
  canonicalEntries,
  entryDataState,
  onShowEntry,
}: ExhibitorStateCardProps) {
  const now = useTodayClock();
  const timeZones = zonesOf(trials);
  const timeZone = timeZones[0]!;
  const phase = showPhase({ ...show, timeZones, now });
  const navigate = useNavigate();
  const { scheduleEntries, isLoading, isError } = useShowEntriesForUser(
    show.id,
    canonicalEntries ? { rows: canonicalEntries, state: entryDataState } : undefined
  );
  const results = useMyShowResultsRead(show.id);
  const isOnline = useOnlineStatus();
  const openShow = useOpenShowDay(usePreFavoriteAccountTodayEntries());
  const entries = isLoading || isError ? null : scheduleEntries;

  if (!phase) return null;

  let title: string | null;
  let lines: (string | null)[] = [];
  let unchecked: string | undefined;
  let uncheckedCount = 0;

  if (phase === 'before') {
    title = daysUntil(show.startDate, timeZone, now);
    lines = [runCountLine(entries), entryCloseLine(canEnter, show.entryCloseDate)];
  } else if (phase === 'today') {
    title = 'Today';
    const waiting = entries ? notCheckedInToday(entries, trials, now) : [];
    uncheckedCount = waiting.length;
    unchecked = waiting[0]?.entryId;
  } else {
    // A result count is only as good as the read behind it: unconfirmed, it says nothing.
    const confirmed = isOnline && !results.isLoading && results.isConfirmed;
    title = confirmed && entries ? qualifiedLine(entries) : null;
    if (!title) return null;
  }

  const directions =
    phase === 'before' && show.location ? buildVenueMapsUrls(show.location).directionsUrl : null;
  const details = lines.filter(Boolean).join(' · ');

  return (
    <section
      aria-label="Your show"
      data-testid="show-state-card"
      className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3"
    >
      <div className="min-w-0">
        {title && <p className="text-lg font-semibold text-foreground">{title}</p>}
        {details && <p className="text-sm text-muted-foreground">{details}</p>}
        {unchecked && (
          <Button
            variant="link"
            className="min-h-11 h-auto whitespace-normal px-0 text-left"
            onClick={() => onShowEntry(unchecked)}
          >
            {uncheckedCount} {uncheckedCount === 1 ? 'class' : 'classes'} not checked in
          </Button>
        )}
      </div>
      {directions && (
        <Button asChild variant="outline" size="touch">
          <a href={directions} target="_blank" rel="noreferrer">
            <MapPin aria-hidden="true" className="h-4 w-4" />
            Directions
          </a>
        </Button>
      )}
      {phase === 'today' && (
        <Button
          size="touch"
          onClick={() =>
            // "Your dogs today" only for someone with a dog in; staff and guests get the classes.
            entries?.some(isHeldRun) ? void openShow(show.id) : navigate(ringsideShowPath(show.id))
          }
        >
          Ringside
          <ChevronRight aria-hidden="true" className="h-4 w-4" />
        </Button>
      )}
    </section>
  );
}
