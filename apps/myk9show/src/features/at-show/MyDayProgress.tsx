/**
 * The top of "Your dogs today" (MYK9-3068): which dog runs next, how soon, and how much of the
 * day is done. Leads with the most time-sensitive fact; everything else stays on the cards.
 */
import { CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDogsAhead } from './myEntriesTodayCopy';
import type { MyDaySummary } from './myDaySummary';

function formatRunsCompleted(done: number, total: number): string {
  return `${done} of ${total === 1 ? 'your 1 run' : `your ${total} runs`} completed today`;
}

export function MyDayProgress({
  summary,
  leadDogs,
  dataCurrent,
  ringConflict,
}: {
  summary: MyDaySummary;
  /** The account's "dogs ahead" alert preference: how close counts as approaching. */
  leadDogs: number;
  /** False while the list is saved or failed to refresh: no "finished" claim then. */
  dataCurrent: boolean;
  /** Two dogs near the front at different rings: that warning leads the summary. */
  ringConflict: boolean;
}) {
  const { next, totalRuns, doneRuns, allDone } = summary;
  if (totalRuns === 0 && summary.pendingApproval === 0) return null;

  if (allDone) {
    return (
      <div
        role="status"
        className="mt-3 rounded-xl border border-success/40 bg-success/10 px-4 py-3"
        data-testid="my-day-progress"
      >
        <p className="flex items-center gap-2 text-lg font-bold">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
          {dataCurrent ? 'All your runs are finished for today' : 'Your runs look finished'}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {formatRunsCompleted(doneRuns, totalRuns)}
          {dataCurrent ? '.' : '. Check once you are back online.'}
        </p>
      </div>
    );
  }
  if (!next) {
    if (summary.pendingApproval === 0) return null;
    return (
      <div className="mt-3 rounded-xl border px-4 py-3" data-testid="my-day-progress">
        <p className="text-lg font-bold">
          {summary.pendingApproval === 1
            ? '1 entry is awaiting approval'
            : `${summary.pendingApproval} entries are awaiting approval`}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {formatRunsCompleted(doneRuns, totalRuns)}
        </p>
      </div>
    );
  }

  if (ringConflict) {
    return (
      <div
        className="mt-3 rounded-xl border border-warning bg-warning/10 px-4 py-3"
        data-testid="my-day-progress"
        data-proximity="conflict"
      >
        <p className="text-lg font-bold leading-tight">Close to going in at more than one ring</p>
        <p className="mt-1 text-sm text-muted-foreground">
          The ring steward can help. {formatRunsCompleted(doneRuns, totalRuns)}.
        </p>
      </div>
    );
  }

  const isNext = next.inRing || next.dogsAhead === 0;
  const approaching = !isNext && next.dogsAhead !== null && next.dogsAhead <= leadDogs;
  const where = [next.className, next.armband ? `Armband ${next.armband}` : null]
    .filter(Boolean)
    .join(' · ');
  const how = next.inRing
    ? 'In the ring now'
    : next.orderPending
      ? 'Waiting for the running order'
      : next.paper
        ? 'Scored on paper. Listen for your number at the ring.'
        : next.needsCheckIn
          ? 'Not checked in yet'
          : next.dogsAhead === null
            ? 'Waiting'
            : formatDogsAhead(next.dogsAhead + 1);

  return (
    <div
      className={cn(
        'mt-3 rounded-xl border px-4 py-3',
        isNext && 'border-primary bg-primary/10',
        approaching && 'border-warning bg-warning/10'
      )}
      data-testid="my-day-progress"
      data-proximity={isNext ? 'next' : approaching ? 'approaching' : 'later'}
    >
      <p className="text-base font-semibold">Up next: {next.dogName}</p>
      {where && <p className="text-lg font-bold leading-tight">{where}</p>}
      <p className="mt-1 text-2xl font-extrabold leading-tight" data-testid="my-day-how-soon">
        {isNext && !next.inRing ? "You're next" : how}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {formatRunsCompleted(doneRuns, totalRuns)}
      </p>
    </div>
  );
}
