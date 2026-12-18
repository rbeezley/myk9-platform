import { Star, CheckCircle2, XCircle } from 'lucide-react';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { cn } from '@/lib/utils';
import { Chip } from '@/components/base/Chip';
import { formatRunQueueState, runQueueStateNote } from '@myk9/ringside/run-queue';
import { PlacementPill } from '@/components/base/PlacementPill';
import type { RawEntryRow } from '@/hooks/queries/useClassEntriesRaw';
import { useMyEntryQueuePlaces, type QueuePlaces } from '@/hooks/queries/useMyEntryQueuePlaces';
import { isAwaitingServerPlace, withServerPlace } from '@/utils/showEntryRunQueue';
import { isTrialDayAhead } from '@/pages/MyEntriesPage/modules/dayCheckIn';
import { parseLocalDateString } from '@/utils/dateLocal';
import { useMyEntriesInClass, type MyClassEntry } from './useMyEntriesInClass';

interface ExhibitorClassCalloutProps {
  classId: string | undefined;
  /** Released results read directly (bypasses stale replication store). */
  releasedRows?: RawEntryRow[];
  /** The class row this device holds says it is judged on paper (MYK9-1970). */
  scoresOnPaper?: boolean;
  /** The class's `results_released_at` (MYK9-2094: unset labels results preliminary). */
  resultsReleasedAt?: string | null | undefined;
  /** The class's `judge_signed_off_at` (MYK9-2709: preliminary until set). */
  judgeSignedOffAt?: string | null | undefined;
  /** The class's trial day (YYYY-MM-DD) and the trial's own IANA zone. */
  trialDate?: string | undefined;
  trialTimezone?: string | undefined;
  /** Lets the place-in-line poll slow down while the show's live channel is connected (MYK9-3193). */
  showId?: string | undefined;
}

export function ExhibitorClassCallout({
  classId,
  releasedRows,
  scoresOnPaper = false,
  resultsReleasedAt,
  judgeSignedOffAt,
  trialDate,
  trialTimezone,
  showId,
}: ExhibitorClassCalloutProps) {
  const { myEntries, isAfterClass } = useMyEntriesInClass(
    classId,
    releasedRows,
    scoresOnPaper,
    resultsReleasedAt,
    judgeSignedOffAt
  );

  if (myEntries.length === 0) return null;

  // MYK9-1195: same day gate as the show page's run schedule (MYK9-1173). On a
  // future trial day, judged in the trial's own zone, there is no place in line
  // to claim; no resolved zone, no claim either way (the old behaviour stays).
  const futureDay =
    !!trialDate &&
    !!trialTimezone &&
    isTrialDayAhead(parseLocalDateString(trialDate.slice(0, 10)), trialTimezone, new Date());

  if (!isAfterClass)
    return <YourDogsInClass entries={myEntries} futureDay={futureDay} showId={showId} />;

  // A dog with no result yet stays a queue row; it never reads "Not qualified" (MYK9-2715).
  const withResult = myEntries.filter(entry => entry.hasResult);
  const pending = myEntries.filter(entry => !entry.hasResult);
  return (
    <>
      {withResult.length > 0 && <YourResults entries={withResult} />}
      {pending.length > 0 && (
        <YourDogsInClass entries={pending} futureDay={futureDay} showId={showId} />
      )}
    </>
  );
}

function YourDogsInClass({
  entries,
  futureDay,
  showId,
}: {
  entries: MyClassEntry[];
  futureDay: boolean;
  showId?: string | undefined;
}) {
  // No place is read for a future day: the server answer would be unused.
  // Only a dog waiting on the server's count can show one; others skip the poll.
  const places = useMyEntryQueuePlaces(
    futureDay
      ? []
      : entries.filter(entry => isAwaitingServerPlace(entry.queue)).map(entry => entry.entryId),
    showId
  );
  const label = entries.length === 1 ? 'dog' : `${entries.length} dogs`;

  return (
    <div
      className="rounded-xl border border-primary/30 bg-primary/5 p-5 space-y-3"
      role="region"
      aria-label="Your dogs in this class"
    >
      <div className="flex items-center gap-2.5">
        <Star className="h-5 w-5 text-primary shrink-0" />
        <h3 className="text-base font-semibold">Your {label} in this class</h3>
      </div>

      <div className="space-y-2">
        {entries.map(entry => (
          <BeforeEntryRow key={entry.entryId} entry={entry} places={places} futureDay={futureDay} />
        ))}
      </div>
    </div>
  );
}

function BeforeEntryRow({
  entry,
  places,
  futureDay,
}: {
  entry: MyClassEntry;
  places: QueuePlaces;
  futureDay: boolean;
}) {
  // MYK9-992: the stored run number is internal, and this page holds only the
  // exhibitor's own dogs, so it cannot count a place in line itself. MYK9-995:
  // the server counts it; until that answer is in (or when offline) the dog's
  // state shows, and nothing at all until the secretary has set an order.
  // A future day drops only the place-in-line claim (waiting states); a withdrawn
  // or pulled dog still shows that it is (MYK9-1195).
  const queue = futureDay
    ? isWaitingState(entry.queue)
      ? null
      : entry.queue
    : withServerPlace(entry.queue, places.get(entry.entryId));
  const dogsAhead = queue?.kind === 'waiting' && queue.place > 1 ? queue.place - 1 : 0;
  const paperNote = runQueueStateNote(queue);

  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3">
      {queue && (
        <span className="shrink-0 min-w-[3.25rem] rounded-lg bg-primary px-2 py-1.5 text-center text-xs font-bold text-primary-foreground">
          {formatRunQueueState(queue)}
        </span>
      )}

      <span
        className="h-10 w-10 shrink-0 rounded-full bg-primary/15 flex items-center justify-center text-base font-bold text-primary"
        aria-hidden
      >
        {entry.dogName.charAt(0).toUpperCase()}
      </span>

      <div className="flex-1 min-w-0">
        <p className="font-semibold text-sm">{entry.dogName}</p>
        {entry.armband && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Armband{' '}
            <ArmbandBadge armband={entry.armband} className="h-6 min-w-6 rounded-md text-xs" />
          </p>
        )}
        {paperNote && <p className="text-xs text-muted-foreground">{paperNote}</p>}
        {dogsAhead > 0 && (
          <p className="text-xs text-muted-foreground">
            {dogsAhead} {dogsAhead === 1 ? 'dog' : 'dogs'} ahead
          </p>
        )}
      </div>
    </div>
  );
}

function YourResults({ entries }: { entries: MyClassEntry[] }) {
  return (
    <div className="space-y-3" role="region" aria-label="Your results">
      {entries.map(entry => (
        <ResultCallout key={entry.entryId} entry={entry} />
      ))}
    </div>
  );
}

function ResultCallout({ entry }: { entry: MyClassEntry }) {
  const result = entry.result;
  const qualified = result?.qualified ?? false;

  return (
    <div
      className={cn(
        'rounded-xl border-l-4 p-5',
        qualified
          ? 'border-l-success border border-success/30 bg-success/10 '
          : 'border-l-destructive border border-destructive/30 bg-destructive/10 '
      )}
    >
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <span
          className="h-10 w-10 shrink-0 rounded-full bg-foreground/10 flex items-center justify-center text-base font-bold"
          aria-hidden
        >
          {entry.dogName.charAt(0).toUpperCase()}
        </span>

        <p className="text-xl font-semibold">{entry.dogName}</p>

        {qualified ? (
          <Chip color="green" size="md" leadingIcon={<CheckCircle2 className="h-3.5 w-3.5" />}>
            QUALIFIED
          </Chip>
        ) : (
          <Chip color="red" size="md" leadingIcon={<XCircle className="h-3.5 w-3.5" />}>
            Not qualified
          </Chip>
        )}
        {result?.isPreliminary && (
          <span className="text-xs text-muted-foreground">preliminary</span>
        )}
      </div>

      {result && (
        <div className="flex flex-wrap gap-6">
          {result.time && (
            <Stat label="Search time">
              <span className="font-mono">{result.time}</span>
            </Stat>
          )}
          {qualified && result.faults !== undefined && <Stat label="Faults">{result.faults}</Stat>}
          {qualified && result.placement && (
            <Stat label="Placement">
              <PlacementPill placement={result.placement} size="md" />
            </Stat>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-1">
        {label}
      </p>
      <p className="text-2xl font-bold text-foreground">{children}</p>
    </div>
  );
}

function isWaitingState(queue: MyClassEntry['queue']): boolean {
  return isAwaitingServerPlace(queue) || queue?.kind === 'waiting' || queue?.kind === 'stale';
}
