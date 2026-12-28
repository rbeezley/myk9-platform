import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Pencil, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/base/Chip';
import { useEntryWindowTimezone } from '@/hooks/useEntryWindowTimezone';
import { useNow } from '@/hooks/useNow';
import { toLocalDate } from '@/lib/format/dates';
import { associateShowTrials } from '@/pages/secretary/associateShowTrials';
import { useTrialStore } from '@/store/trialStore';
import { differenceInCalendarDays } from 'date-fns';
import { ShowDateVenueLine } from './ShowDateVenueLine';
import { showEntryChip } from './showEntryWindowChip';
import { resolveShowEntryZone } from './showEntryZone';
import { ShowPinButton, type ShowPin } from './ShowPinButton';
import type { TodayClassCounts } from './todayClassCounts';
import type { Show } from '@/types/show-types';
import type { ShowPhase } from '@/hooks/useMyShows';

interface ShowPhaseCardProps {
  show: Show;
  phase: ShowPhase;
  /** This show's class stats, today phase only; null/omitted hides the line. */
  classCounts?: TodayClassCounts | null | undefined;
  /** The show's live entry count (MYK9-1311); null/omitted when unknown, never a placeholder 0. */
  entryCount?: number | null | undefined;
  /** The rail pin, for a show still in Managing (MYK9-1490); omitted offers none. */
  pin?: ShowPin | undefined;
}

function EntryCountLine({ entryCount }: { entryCount: number | null | undefined }) {
  if (entryCount == null) return null;
  return (
    <p data-testid="show-card-entry-count" className="text-xs text-muted-foreground mt-0.5">
      {entryCount} {entryCount === 1 ? 'entry' : 'entries'}
    </p>
  );
}

// Setup and Show Day are the show home now (MYK9-957).
const workbenchHref = (showId: string) => `/shows/${showId}`;

/** The card's buttons: the pin (when offered) beside its one action. */
function CardActions({
  show,
  pin,
  children,
}: Pick<ShowPhaseCardProps, 'show' | 'pin'> & { children: ReactNode }) {
  return (
    // min-w-0 + max-w-full, not shrink-0: at 150% zoom on a phone the card is narrower than
    // Pin + its action, so the row must wrap inside the card instead of pushing past it (MYK9-1581).
    <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1">
      {pin && <ShowPinButton showName={show.name} pin={pin} />}
      {children}
    </div>
  );
}

function TodayCard({
  show,
  classCounts,
  entryCount,
  pin,
}: Pick<ShowPhaseCardProps, 'show' | 'classCounts' | 'entryCount' | 'pin'>) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-destructive/30 bg-destructive/5 px-5 py-4">
      <div className="min-w-[12rem] flex-1">
        <div className="flex items-center gap-2 mb-1">
          <Chip color="red" size="sm">
            Live today
          </Chip>
        </div>
        <p className="text-base font-semibold text-foreground break-words">{show.name}</p>
        <ShowDateVenueLine show={show} />
        {classCounts && (
          <p className="text-xs text-muted-foreground mt-0.5">
            Classes: {classCounts.live} running · {classCounts.notStarted} not started ·{' '}
            {classCounts.closed} finished
          </p>
        )}
        <EntryCountLine entryCount={entryCount} />
      </div>
      <CardActions show={show} pin={pin}>
        <Button asChild size="touch" className="shrink-0">
          <Link to={workbenchHref(show.id)} aria-label={`Go to show ${show.name}`}>
            <Play className="mr-1.5 h-3.5 w-3.5" />
            Go to show
          </Link>
        </Button>
      </CardActions>
    </div>
  );
}

/** The show's entry-window zone, or null while it is not known (see `resolveShowEntryZone`). */
function useShowEntryZone(show: Show): string | null {
  const { isReady } = useEntryWindowTimezone(show.id);
  const firstTrial = useTrialStore(state => associateShowTrials(state.trials, show.id)[0]);
  return resolveShowEntryZone(show.entryWindowTimeZone, firstTrial, isReady);
}

function UpcomingCard({
  show,
  entryCount,
  pin,
}: Pick<ShowPhaseCardProps, 'show' | 'entryCount' | 'pin'>) {
  const daysUntil = differenceInCalendarDays(toLocalDate(show.startDate), new Date());
  // Ticks each minute so the chip follows the window while the dashboard stays open (MYK9-3315).
  const now = new Date(useNow(60_000));
  const timeZone = useShowEntryZone(show);
  // Until the show's zone is known the card makes no entries claim rather than a wrong one.
  const entries = timeZone ? showEntryChip(show, timeZone, now) : null;

  return (
    <div
      className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border bg-card px-5 py-4 ${entries?.urgent ? 'border-warning/50' : 'border-border'}`}
    >
      <div className="min-w-[12rem] flex-1">
        <div className="flex items-center gap-2 flex-wrap mb-1">
          {entries && (
            <Chip color={entries.color} size="sm">
              {entries.label}
            </Chip>
          )}
          <span className="text-xs text-muted-foreground">
            In {daysUntil} {daysUntil === 1 ? 'day' : 'days'}
          </span>
          {entries?.closesIn && (
            <span
              className={`text-xs ${entries.urgent ? 'text-warning' : 'text-muted-foreground'}`}
            >
              {entries.closesIn}
            </span>
          )}
        </div>
        <p className="text-base font-semibold text-foreground break-words">{show.name}</p>
        <ShowDateVenueLine show={show} />
        <EntryCountLine entryCount={entryCount} />
      </div>
      <CardActions show={show} pin={pin}>
        <Button asChild variant="outline" size="touch" className="shrink-0">
          <Link to={workbenchHref(show.id)} aria-label={`Manage ${show.name}`}>
            Manage
            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
          </Link>
        </Button>
      </CardActions>
    </div>
  );
}

function DraftCard({
  show,
  entryCount,
  pin,
}: Pick<ShowPhaseCardProps, 'show' | 'entryCount' | 'pin'>) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-dashed border-border bg-muted/30 px-5 py-4">
      <div className="min-w-[12rem] flex-1">
        <div className="flex items-center gap-2 mb-1">
          <Chip color="amber" size="sm">
            Draft
          </Chip>
        </div>
        <p className="text-base font-semibold text-foreground break-words">{show.name}</p>
        <ShowDateVenueLine show={show} />
        <EntryCountLine entryCount={entryCount} />
        <p className="text-xs text-muted-foreground mt-0.5">
          Not visible to exhibitors until published
        </p>
      </div>
      <CardActions show={show} pin={pin}>
        <Button asChild size="touch" className="shrink-0">
          <Link to={workbenchHref(show.id)} aria-label={`Continue setup ${show.name}`}>
            <Pencil className="mr-1.5 h-3.5 w-3.5" />
            Continue setup
          </Link>
        </Button>
      </CardActions>
    </div>
  );
}

function PastCard({
  show,
  entryCount,
  pin,
}: Pick<ShowPhaseCardProps, 'show' | 'entryCount' | 'pin'>) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-border bg-card px-5 py-3">
      <div className="min-w-[12rem] flex-1">
        <p className="text-sm font-medium text-foreground break-words">{show.name}</p>
        <ShowDateVenueLine show={show} />
        <EntryCountLine entryCount={entryCount} />
      </div>
      <CardActions show={show} pin={pin}>
        <Button asChild variant="ghost" size="touch" className="shrink-0 text-muted-foreground">
          <Link to={workbenchHref(show.id)} aria-label={`View ${show.name}`}>
            View
            <ArrowRight className="ml-1 h-3.5 w-3.5" />
          </Link>
        </Button>
      </CardActions>
    </div>
  );
}

export function ShowPhaseCard({ show, phase, classCounts, entryCount, pin }: ShowPhaseCardProps) {
  switch (phase) {
    case 'today':
      return <TodayCard show={show} classCounts={classCounts} entryCount={entryCount} pin={pin} />;
    case 'upcoming':
      return <UpcomingCard show={show} entryCount={entryCount} pin={pin} />;
    case 'draft':
      return <DraftCard show={show} entryCount={entryCount} pin={pin} />;
    case 'past':
      return <PastCard show={show} entryCount={entryCount} pin={pin} />;
  }
}
