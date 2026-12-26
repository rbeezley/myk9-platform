import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/base/Chip';
import { StatusBadge } from '@/components/status';
import { formatTrialDate } from '@myk9/core';
import { formatRingLabel } from '@/utils/ringLabel';
import { useShowHasSetupSheet } from '@/features/at-show/useShowHasSetupSheet';
import type { JudgeClass } from '../judgeStatsUtils';

interface JudgeClassCardProps {
  judgeClass: JudgeClass;
  /** Show the class's date in the meta line (upcoming and past rows). */
  showDate?: boolean;
  /** Row sits in the Past section (an earlier show day). */
  isPast?: boolean;
  /** A class in progress today: highlighted as the one to resume. */
  isCurrent?: boolean;
  /** Minutes until this class, set only on the next class of the day. */
  nextInMinutes?: number | null;
  onStartJudging?: (judgeClass: JudgeClass) => void;
  onViewResults?: (judgeClass: JudgeClass) => void;
}

/**
 * One assigned class, as flat as a secretary show card: chip, name, one meta line, one action.
 * Setup sheet is a link into the existing Ringside page, not a second copy of it (MYK9-2878).
 */
export function JudgeClassCard({
  judgeClass,
  showDate = false,
  isPast = false,
  isCurrent = false,
  nextInMinutes = null,
  onStartJudging,
  onViewResults,
}: JudgeClassCardProps) {
  // ASCA has no setup sheet, so a link is offered only where one exists (as Ringside's menu does).
  const hasSetupSheet = useShowHasSetupSheet(judgeClass.showId);
  const ringLabel = formatRingLabel(judgeClass.ringNumber);
  const isCompleted = judgeClass.status === 'completed';
  const entryCountsAvailable = judgeClass.entryCountsAvailable !== false;
  // A not-started class on a past show day is never offered "Start Judging"; it gets a neutral
  // "Open class" so it stays reachable.
  const isPastNotStarted = isPast && judgeClass.status === 'pending';
  // Names the show and trial (MYK9-1342) so same-named classes can be told apart. The date is left
  // out where the meta line already shows it.
  const identityLine = [
    judgeClass.showName,
    judgeClass.trialLabel,
    showDate ? '' : formatTrialDate(judgeClass.trialDate),
  ]
    .filter(Boolean)
    .join(' · ');
  // The clock renders in the trial's zone, not the device's, so a judge on an Eastern device
  // reads a Chicago trial's real time.
  const zone = judgeClass.trialTimezone;
  const startClock = judgeClass.scheduledTime.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: zone,
  });
  const metaParts = [
    ringLabel,
    showDate
      ? judgeClass.scheduledTime.toLocaleDateString([], {
          month: 'short',
          day: 'numeric',
          timeZone: zone,
        })
      : '',
    judgeClass.hasStartTime !== false
      ? `${judgeClass.isExpectedStart ? 'Expected ' : ''}${startClock}`
      : '',
    !entryCountsAvailable
      ? 'Entry totals unavailable'
      : isCompleted
        ? `${judgeClass.totalEntries} entries judged`
        : `${judgeClass.completedEntries}/${judgeClass.totalEntries} entries`,
  ].filter(Boolean);

  const isNext = nextInMinutes !== null;
  const showStart = !isCompleted && !isPastNotStarted && onStartJudging;
  const showOpen = isPastNotStarted && onViewResults;
  const showResults = isCompleted && onViewResults;

  return (
    <div
      className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border px-5 py-4 ${
        isNext || isCurrent ? 'border-destructive/30 bg-destructive/5' : 'border-border bg-card'
      }`}
    >
      <div className="min-w-[12rem] flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <StatusBadge family="class" status={judgeClass.status} />
          {isNext && (
            <Chip color="amber" size="sm">
              {nextInMinutes === 0 ? 'Next up · now' : `Next up · in ${nextInMinutes} min`}
            </Chip>
          )}
        </div>
        <h3 className="truncate font-sans text-base font-semibold text-foreground">
          {judgeClass.name}
        </h3>
        {identityLine && <p className="mt-0.5 text-xs text-muted-foreground">{identityLine}</p>}
        <p className="mt-0.5 text-xs text-muted-foreground">{metaParts.join(' · ')}</p>
      </div>
      <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
        {!isPast && hasSetupSheet && (
          <Button asChild variant="outline" size="touch" className="shrink-0">
            <Link to={`/at-show/${judgeClass.showId}/setup-sheet`}>Setup sheet</Link>
          </Button>
        )}
        {showOpen && (
          <Button
            variant="outline"
            size="touch"
            // Opening is not starting: plain navigation, no start_judging audit entry.
            onClick={() => onViewResults(judgeClass)}
            className="shrink-0"
          >
            Open class
            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
          </Button>
        )}
        {showStart && (
          <Button size="touch" onClick={() => onStartJudging(judgeClass)} className="shrink-0">
            {judgeClass.status === 'in-progress' ? 'Continue' : 'Start'} Judging
            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
          </Button>
        )}
        {showResults && (
          <Button
            variant="outline"
            size="touch"
            onClick={() => onViewResults(judgeClass)}
            className="shrink-0"
          >
            View Results
          </Button>
        )}
      </div>
    </div>
  );
}
