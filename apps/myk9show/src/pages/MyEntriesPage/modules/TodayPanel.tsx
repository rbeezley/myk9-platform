/**
 * My Shows' one Today panel (MYK9-3294 phase 4). It replaces the stacked "Next class today"
 * cards and the show card's "Where to be today" strip: the next run first, the rest of the day
 * after it, classes with no posted time in their own group, and one "Open Ringside" per show.
 *
 * Only posted facts are shown. A time, ring, armband or running order the secretary has not
 * posted is left out, never guessed, and two shows on one day are named without a travel time
 * the app cannot know.
 *
 * @module MyEntriesPage/modules/TodayPanel
 */

import { ChevronRight } from 'lucide-react';
import React, { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { usePreFavoriteAccountTodayEntries } from '@/features/show-today/accountTodayEntries';
import { formatClassTime } from '@/features/show-today/showTodayBanner.helpers';
import { useOpenShowDay } from '@/features/show-today/useOpenShowDay';
import { formatArmbandDisplay, UNASSIGNED_ARMBAND_DISPLAY } from '@/utils/armbandUtils';
import { formatRingLabel } from '@/utils/ringLabel';
import {
  joinNames,
  travelNote,
  type TodayPanelModel,
  type TodayRun,
  type TodayShow,
  LIVE_CALLS,
} from './myShowsToday';
import { STATE_WORDS, classRowStatusText } from './classRowStatusText';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { DayCheckInActions, RunCheckInControl, dayButtonCoversOnly } from './TodayCheckInControls';
import {
  useTodayCheckIn,
  type TodayCheckInHandler,
  type TodayCheckInState,
} from './useTodayCheckIn';
import { useMyShowJudges, type JudgeByClassId } from './useMyShowJudges';

/** The posted facts for a run, in reading order. Anything not posted is left out. */
function runFacts(run: TodayRun, judgeByClassId: JudgeByClassId): string[] {
  const facts: string[] = [];
  const ring = formatRingLabel(run.ring ?? null);
  if (ring) facts.push(ring);
  const armband = formatArmbandDisplay(run.armband);
  if (armband !== UNASSIGNED_ARMBAND_DISPLAY) facts.push(`Armband ${armband}`);
  if (run.runOrder) facts.push(`Running order ${run.runOrder}`);
  const judge = run.classId ? judgeByClassId[run.classId] : undefined;
  if (judge) facts.push(`Judge ${judge}`);
  return facts;
}

/**
 * A live call, or nothing.
 * INTENT: a call not confirmed by the server is never presented as the current one (MYK9-3365).
 */
function LiveCall({
  run,
  isCurrent,
  className,
}: {
  run: TodayRun;
  isCurrent: boolean;
  className: string;
}) {
  const call = LIVE_CALLS.has(run.rowKind) ? STATE_WORDS[run.rowKind]?.text : undefined;
  if (!call) return null;
  return (
    <span className={`block text-foreground first-letter:uppercase ${className}`}>
      {isCurrent ? call : `Last known: ${call}`}
    </span>
  );
}

function NextUp({
  run,
  multi,
  judgeByClassId,
  isCurrent,
  children,
}: {
  run: TodayRun;
  multi: boolean;
  judgeByClassId: JudgeByClassId;
  isCurrent: boolean;
  children: React.ReactNode;
}) {
  const facts = runFacts(run, judgeByClassId);
  return (
    <div aria-label="Next up" role="group" className="rounded-md bg-background px-3 py-3">
      <p className="text-sm font-semibold text-success">Next up</p>
      {multi && <p className="break-words font-semibold text-foreground">{run.showName}</p>}
      <p className="break-words text-lg font-bold leading-snug text-foreground">
        {run.dogName} · {run.className}
      </p>
      <LiveCall run={run} isCurrent={isCurrent} className="mt-1 text-xl font-bold" />
      {run.startTime && (
        <p className="mt-1 font-bold text-foreground">
          Class starts {formatClassTime(run.startTime)}
        </p>
      )}
      {facts.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-foreground">
          {facts.map(fact => (
            <li key={fact} className="break-words">
              {fact}
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );
}

function RunRow({
  run,
  multi,
  judgeByClassId,
  show,
  checkIn,
  isCurrent,
}: {
  isCurrent: boolean;
  run: TodayRun;
  multi: boolean;
  judgeByClassId: JudgeByClassId;
  show: TodayShow | undefined;
  checkIn: TodayCheckInState;
}) {
  const facts = runFacts(run, judgeByClassId);
  if (multi) facts.push(run.showName);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-success/30 py-2 first:border-t-0">
      <span className="w-20 shrink-0 font-semibold text-foreground">
        {run.startTime ? (
          <>
            <span className="sr-only">Class starts </span>
            {formatClassTime(run.startTime)}
          </>
        ) : (
          <span className="text-muted-foreground">No time yet</span>
        )}
      </span>
      <span className="min-w-0 flex-1 basis-40">
        <span className="block break-words text-foreground">
          <span className="font-semibold">{run.dogName}</span> · {run.className}
        </span>
        <LiveCall run={run} isCurrent={isCurrent} className="font-bold" />
        {facts.length > 0 && (
          <span className="block break-words text-sm text-muted-foreground">
            {facts.join(' · ')}
          </span>
        )}
      </span>
      {!LIVE_CALLS.has(run.rowKind) && !dayButtonCoversOnly(run, show) && (
        <RunCheckInControl
          run={run}
          dog={show?.dogs.find(dog => dog.key === run.dogKey)}
          state={checkIn}
        />
      )}
    </li>
  );
}

export function TodayPanel({
  model,
  onCheckIn,
  onShowPage = false,
  isConfirmed,
}: {
  /** The last read of these entries was the server's, and nothing has failed since. */
  isConfirmed: boolean;
  model: TodayPanelModel;
  onCheckIn: TodayCheckInHandler;
  /** On the show's own page: the show is not renamed, and Ringside sits beside the next run. */
  onShowPage?: boolean;
}) {
  const isOnline = useIsOnline();
  const isCurrent = isOnline && isConfirmed;
  const checkIn = useTodayCheckIn(onCheckIn);
  const preFavoriteShow = usePreFavoriteAccountTodayEntries();
  const openShow = useOpenShowDay(preFavoriteShow);
  const judgeTargets = useMemo(() => {
    const byShow = new Map<string, string[]>();
    for (const run of [...(model.next ? [model.next] : []), ...model.later, ...model.untimed]) {
      if (!run.classId) continue;
      byShow.set(run.showId, [...(byShow.get(run.showId) ?? []), run.classId]);
    }
    return [...byShow].map(([showId, classIds]) => ({ showId, classIds }));
  }, [model]);
  const judgeByClassId = useMyShowJudges(judgeTargets);

  if (model.shows.length === 0) return null;
  const multi = model.shows.length > 1;
  const single = multi ? undefined : model.shows[0];
  const subtitle = [model.dayLabel, onShowPage ? undefined : single?.showName]
    .filter(Boolean)
    .join(' · ');
  const finished = model.shows.filter(show => show.finishedDogNames.length > 0);
  const showOf = (run: TodayRun) => model.shows.find(show => show.showId === run.showId);
  const rowProps = (run: TodayRun) => ({
    run,
    multi,
    judgeByClassId,
    show: showOf(run),
    checkIn,
    isCurrent,
  });

  const ringside = (
    <div className="flex flex-wrap gap-2 pt-1">
      {model.shows.map(show => (
        <Button
          key={show.showId}
          type="button"
          variant="outline"
          onClick={() => void openShow(show.showId)}
          className="h-auto min-h-11 max-w-full whitespace-normal py-2 text-left"
        >
          {multi ? `Open Ringside for ${show.showName}` : 'Open Ringside'}
          <ChevronRight size={16} aria-hidden="true" />
        </Button>
      ))}
    </div>
  );
  const ringsideBesideNext = onShowPage && !!model.next;

  return (
    <section
      aria-labelledby="my-shows-today-heading"
      className="space-y-3 rounded-lg border border-success/40 bg-success/10 px-4 py-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="my-shows-today-heading" className="text-xl font-semibold text-foreground">
          Today
        </h2>
        {subtitle && <p className="break-words text-sm text-foreground">{subtitle}</p>}
      </div>

      {!isOnline && (
        <p role="status" className="text-sm text-foreground">
          Offline. Showing what this device last saved.
        </p>
      )}

      {model.next && (
        <NextUp
          run={model.next}
          multi={multi}
          judgeByClassId={judgeByClassId}
          isCurrent={isCurrent}
        >
          {/* A live call above already says where this class stands. */}
          {!LIVE_CALLS.has(model.next.rowKind) &&
            !dayButtonCoversOnly(model.next, showOf(model.next)) &&
            (model.next.rowKind === 'check-in-available' ||
              classRowStatusText(model.next.rowKind)) && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-foreground">
                {model.next.rowKind !== 'check-in-available' && <span>This class:</span>}
                <RunCheckInControl
                  run={model.next}
                  dog={showOf(model.next)?.dogs.find(dog => dog.key === model.next?.dogKey)}
                  state={checkIn}
                  label="Check in for this class"
                />
              </div>
            )}
          {ringsideBesideNext && ringside}
        </NextUp>
      )}

      {model.shows.map(show => (
        <DayCheckInActions key={show.showId} show={show} multi={multi} state={checkIn} />
      ))}

      {multi && <p className="break-words text-sm text-foreground">{travelNote(model.shows)}</p>}

      {model.later.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-foreground">Later today</h3>
          <ul>
            {model.later.map(run => (
              <RunRow key={run.key} {...rowProps(run)} />
            ))}
          </ul>
        </div>
      )}

      {model.untimed.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-foreground">Time not posted yet</h3>
          <p className="text-sm text-foreground">
            Ringside shows these classes' times and running order once the secretary posts them.
          </p>
          <ul>
            {model.untimed.map(run => (
              <RunRow key={run.key} {...rowProps(run)} />
            ))}
          </ul>
        </div>
      )}

      {finished.map(show => (
        <p key={show.showId} className="break-words text-sm text-foreground">
          {joinNames(show.finishedDogNames)} {show.finishedDogNames.length === 1 ? 'has' : 'have'}{' '}
          finished today's classes
          {multi ? ` at ${show.showName}` : ''}.
        </p>
      ))}

      {!ringsideBesideNext && ringside}
    </section>
  );
}
