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
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { usePreFavoriteAccountTodayEntries } from '@/features/show-today/accountTodayEntries';
import { formatClassTime } from '@/features/show-today/showTodayBanner.helpers';
import { useOpenShowDay } from '@/features/show-today/useOpenShowDay';
import { formatArmbandDisplay, UNASSIGNED_ARMBAND_DISPLAY } from '@/utils/armbandUtils';
import { formatRingLabel } from '@/utils/ringLabel';
import {
  travelNote,
  type TodayPanelModel,
  type TodayRun,
  type TodayShow,
  LIVE_CALLS,
} from './myShowsToday';
import { classRowStatusText } from './classRowStatusText';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useNow } from '@/hooks/useNow';
import { LiveCallCard, NextScheduledCard } from './TodayPriorityCard';
import type { ResultCardModel } from '@/features/result-card';
import { laterDayLine } from './laterThisShow';
import { TodayFinishedList } from './TodayFinishedList';
import { isCallCurrent, offlineLine } from './todayPriority';
import { DayCheckInActions, RunCheckInControl, dayButtonCoversOnly } from './TodayCheckInControls';
import {
  useTodayCheckIn,
  type TodayCheckInHandler,
  type TodayCheckInState,
} from './useTodayCheckIn';
import { useMyShowJudges, type JudgeByClassId } from './useMyShowJudges';

interface RunFact {
  text: string;
  /** Where to be and when: the ring and the running order read in bold (Version D). */
  strong?: boolean;
}

/** The posted facts for a run, in reading order. Anything not posted is left out. */
function runFacts(run: TodayRun, judgeByClassId: JudgeByClassId): RunFact[] {
  const facts: RunFact[] = [];
  const ring = formatRingLabel(run.ring ?? null);
  if (ring) facts.push({ text: ring, strong: true });
  const armband = formatArmbandDisplay(run.armband);
  if (armband !== UNASSIGNED_ARMBAND_DISPLAY) facts.push({ text: `Armband ${armband}` });
  if (run.runOrder) facts.push({ text: `Running order ${run.runOrder}`, strong: true });
  const judge = run.classId ? judgeByClassId[run.classId] : undefined;
  if (judge) facts.push({ text: `Judge ${judge}` });
  return facts;
}

function RunRow({
  run,
  multi,
  judgeByClassId,
  show,
  checkIn,
}: {
  run: TodayRun;
  multi: boolean;
  judgeByClassId: JudgeByClassId;
  show: TodayShow | undefined;
  checkIn: TodayCheckInState;
}) {
  const facts = runFacts(run, judgeByClassId);
  if (multi) facts.push({ text: run.showName });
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
        {facts.length > 0 && (
          <span className="block break-words text-sm text-muted-foreground">
            {facts.map((fact, index) => (
              <span key={fact.text}>
                {index > 0 && ' · '}
                {fact.strong ? (
                  <strong className="font-semibold text-foreground">{fact.text}</strong>
                ) : (
                  fact.text
                )}
              </span>
            ))}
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
  lastConfirmedAt = null,
  isSavingCheckIn,
  onRefresh,
  seenResultReleaseKeys,
  onResultRevealClick,
}: {
  /** The last read of these entries was the server's, and nothing has failed since. */
  isConfirmed: boolean;
  /** When the server last answered for these entries; null when this device has no such read. */
  lastConfirmedAt?: Date | null;
  /** Reads these entries again: the Check again button on a call that has aged out. */
  onRefresh?: (() => Promise<void> | void) | undefined;
  /**
   * A check-in on this page is still saving (the hold useRefreshOnReturn honours). Required, so
   * every page that shows the panel passes its own hold.
   */
  isSavingCheckIn: boolean;
  /** Results this device has already revealed, so a finished class shows its sentence. */
  seenResultReleaseKeys: ReadonlySet<string>;
  /** Opens the page's result reveal for a finished class's unopened result. */
  onResultRevealClick: (model: ResultCardModel) => void;
  model: TodayPanelModel;
  onCheckIn: TodayCheckInHandler;
  /** On the show's own page: the show is not renamed, and Ringside sits beside the next run. */
  onShowPage?: boolean;
}) {
  const isOnline = useIsOnline();
  // A ticking clock, so a call ages out while the page stays open (no push for the next call).
  const now = useNow(15_000);
  const isCurrent = isCallCurrent({ isOnline, isConfirmed, lastConfirmedAt, now });
  const checkIn = useTodayCheckIn(onCheckIn);
  // INTENT: a re-read never overwrites a check-in that is still saving, here or elsewhere on the page.
  const holdRefresh = isSavingCheckIn || checkIn.busy.size > 0;
  const preFavoriteShow = usePreFavoriteAccountTodayEntries();
  const openShow = useOpenShowDay(preFavoriteShow);
  const judgeTargets = useMemo(() => {
    const byShow = new Map<string, string[]>();
    const runs = [
      ...(model.next ? [model.next] : []),
      ...model.calls,
      ...model.later,
      ...model.untimed,
    ];
    for (const run of new Set(runs)) {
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
  const showOf = (run: TodayRun) => model.shows.find(show => show.showId === run.showId);
  const rowProps = (run: TodayRun) => ({
    run,
    multi,
    judgeByClassId,
    show: showOf(run),
    checkIn,
  });

  // On My Shows, Ringside is the full-width button that closes Today (Version D); beside the next
  // run on the show's own page it stays a plain outline button.
  const ringside = (
    <div className="flex flex-wrap gap-2 pt-1">
      {model.shows.map(show => (
        <Button
          key={show.showId}
          type="button"
          variant={onShowPage ? 'outline' : 'default'}
          size={onShowPage ? undefined : 'touch'}
          onClick={() => void openShow(show.showId)}
          className={`h-auto min-h-11 max-w-full whitespace-normal py-2 ${
            onShowPage ? 'text-left' : 'w-full justify-center text-center'
          }`}
        >
          {multi ? `Open Ringside for ${show.showName}` : 'Open Ringside'}
          <ChevronRight size={16} aria-hidden="true" />
        </Button>
      ))}
    </div>
  );
  const linkClass =
    'inline-flex min-h-11 items-center rounded text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2';
  const showLinks = model.shows.filter(show => show.directionsUrl || !onShowPage);
  const links = showLinks.length > 0 && (
    <ul className="flex flex-wrap gap-x-5">
      {showLinks.flatMap(show => [
        show.directionsUrl ? (
          <li key={`${show.showId}:directions`}>
            <a
              href={show.directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Directions to ${show.showName}`}
              className={linkClass}
            >
              {multi ? `Directions to ${show.showName}` : 'Directions'}
            </a>
          </li>
        ) : null,
        onShowPage ? null : (
          <li key={`${show.showId}:page`}>
            <Link to={`/shows/${show.showId}`} className={linkClass}>
              {multi ? `${show.showName} show page` : 'Show page'}
            </Link>
          </li>
        ),
      ])}
    </ul>
  );
  const ringsideBesideNext = onShowPage && !!model.next;

  return (
    <section
      aria-labelledby="my-shows-today-heading"
      className="space-y-3 rounded-lg border border-success/30 bg-success/5 px-4 py-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="my-shows-today-heading" className="text-xl font-semibold text-foreground">
          Today
        </h2>
        {subtitle && <p className="break-words text-sm text-foreground">{subtitle}</p>}
      </div>

      {!isOnline && (
        <p role="status" className="text-sm text-foreground">
          {offlineLine(lastConfirmedAt)}
        </p>
      )}

      {/* Two columns on a computer: what to do now on the left, the rest of the show on the
          right. One column on a phone, in this order. */}
      <div className="space-y-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0">
        <div className="space-y-3">
          {model.calls.map(call => (
            <LiveCallCard
              key={call.key}
              run={call}
              multi={multi}
              isCurrent={isCurrent}
              isOnline={isOnline}
              onCheckAgain={holdRefresh ? undefined : onRefresh}
              lastUpdatedAt={lastConfirmedAt}
              judgeByClassId={judgeByClassId}
            />
          ))}
          {model.calls.length > 0 && ringsideBesideNext && ringside}

          {model.next && model.calls.length === 0 && (
            <NextScheduledCard run={model.next} multi={multi} judgeByClassId={judgeByClassId}>
              {!dayButtonCoversOnly(model.next, showOf(model.next)) &&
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
            </NextScheduledCard>
          )}

          {model.shows.map(show => (
            <DayCheckInActions key={show.showId} show={show} multi={multi} state={checkIn} />
          ))}

          {multi && (
            <p className="break-words text-sm text-foreground">{travelNote(model.shows)}</p>
          )}
        </div>
        <div className="space-y-3">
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

          {model.shows.some(show => show.laterDays.length > 0) && (
            <div>
              <h3 className="text-sm font-semibold text-foreground">Later this show</h3>
              <ul>
                {model.shows.flatMap(show =>
                  show.laterDays.map(day => (
                    <li key={`${show.showId}:${day.dayLabel}`} className="text-sm text-foreground">
                      {multi ? `${show.showName}: ` : ''}
                      {laterDayLine(day)}
                    </li>
                  ))
                )}
              </ul>
            </div>
          )}

          <TodayFinishedList
            shows={model.shows}
            multi={multi}
            seenResultReleaseKeys={seenResultReleaseKeys}
            onResultRevealClick={onResultRevealClick}
          />

          {links}
        </div>
      </div>
      {!ringsideBesideNext && ringside}
    </section>
  );
}
