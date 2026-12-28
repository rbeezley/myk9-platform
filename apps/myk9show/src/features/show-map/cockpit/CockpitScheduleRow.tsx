import { judgeNameOrUnsetLabel } from '@/utils/classJudgeDisplay';
import type { MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { TriangleAlert } from 'lucide-react';

import { ClassProgressBar } from '@/components/status';
import { getClassReviewHref } from '@/features/entry-operations/entryAttentionRoutes';
import { cn } from '@/lib/utils';

import { ClassStatusBadge } from './ClassOperationalControls';
import { getCockpitAnchorElementId } from './cockpitRoutes';
import { ScheduleRowCheckbox, type TrialGroupSelect } from './ScheduleSelectControls';
import type { ScheduledClassModel } from './secretaryCockpitTypes';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { armbandAccessibleName } from '@/utils/armbandUtils';

const CONTROL_SELECTOR =
  'a, button, input, select, textarea, label, [role="button"], [role="menuitem"], [role="combobox"], [role="option"], [role="checkbox"], [role="switch"]';

/**
 * The whole class card selects the class, except a control on it. A click from a dialog or menu
 * opened from the card arrives through React's tree but lands outside the card, so it is ignored.
 */
function selectsRow(event: MouseEvent<HTMLElement>): boolean {
  const target = event.target;
  if (!(target instanceof Element) || !event.currentTarget.contains(target)) return false;
  const control = target.closest(CONTROL_SELECTOR);
  return (
    !control || !event.currentTarget.contains(control) || control.hasAttribute('data-selects-row')
  );
}

/**
 * Who is in the ring and who is next, as the Ringside class card says it. The dot is the at-show
 * amber token, never Ring Green, which is reserved for live judging surfaces. The desk adds the
 * dog's call name: the secretary knows dogs by name, the gate by armband.
 */
function CardNextUp({ status }: { status: ScheduledClassModel['cardStatus'] }) {
  const { inRing, nextUp } = status;
  if (!inRing && nextUp.length === 0) return null;
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
      {inRing && (
        <span className="flex min-w-0 items-center gap-1 font-semibold text-foreground">
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full bg-[color:var(--at-show-in-ring)]"
          />
          <span className="min-w-0 break-words">
            {armbandAccessibleName(inRing.armband) && (
              <>
                <ArmbandBadge
                  armband={inRing.armband}
                  srLabel
                  className="h-6 min-w-6 align-middle text-xs"
                />{' '}
              </>
            )}
            {inRing.dogName}
            <span className="sr-only"> in the ring</span>
          </span>
        </span>
      )}
      {nextUp.length > 0 && (
        <span className="min-w-0 break-words text-muted-foreground">Next {nextUp.join(' · ')}</span>
      )}
    </div>
  );
}

/**
 * One class on the schedule, in the Ringside class card's layout (MYK9-2143): the class name, then
 * the judge and the time, then who is in the ring and who is next, and a footer with the status
 * badge, the scored count and a progress bar. The desk's own lines sit between: the "N entries to review"
 * link and the next step. Lines wrap rather than truncate, so nothing collapses in the 300px
 * rail; a wider rail (MYK9-2142) puts the judge and the time on one line. A red dot marks a class
 * on Needs attention. This is the one place every class in a trial is compared, so the selected
 * class's header does not repeat it.
 */
export function CockpitScheduleRow({
  classItem,
  showId,
  pendingCount = 0,
  focused,
  select,
  onFocusClass,
  judgeView,
}: {
  classItem: ScheduledClassModel;
  showId: string;
  /** Entries still to approve; shown as a link to the class's review list on Entries. */
  pendingCount?: number;
  focused: boolean;
  select: Pick<TrialGroupSelect, 'isSelected' | 'onToggleClass'> | undefined;
  onFocusClass: (classId: string) => void;
  /**
   * Under a judge's heading (MYK9-3662) the line names the trial instead of the judge, the date
   * too where no day heading gives it, and marks a start the judge's other class shares.
   */
  judgeView?: { trialLabel: string; dateLabel?: string | undefined; sameStart: boolean };
}) {
  const ticked = select?.isSelected(classItem.id) ?? false;
  const time = classItem.expectedStart ? classItem.timeLabel : null;
  const attention = classItem.attentionCount;
  const attentionWords = `${attention} ${attention === 1 ? 'needs' : 'need'} attention`;
  // Name the problem rather than count it; the rest are a count after the first.
  const [firstProblem] = classItem.attentionLabels ?? [];
  const attentionText = !firstProblem
    ? attentionWords
    : attention > 1
      ? `${firstProblem} +${attention - 1} more`
      : firstProblem;
  const reviewWords = `${pendingCount} ${pendingCount === 1 ? 'entry' : 'entries'} to review`;
  const lifecycle = classItem.lifecycle.value;
  const { progress, nextStep } = classItem.cardStatus;
  const started = lifecycle === 'in-progress' || lifecycle === 'complete';
  // A recorded start or finish counts whatever the status now says (a class cancelled after it
  // began), so a time on record is never hidden.
  const ran = started || classItem.startedLabel !== null || classItem.finishedLabel !== null;
  return (
    <div
      id={getCockpitAnchorElementId(classItem.id)}
      onClick={event => {
        if (!selectsRow(event)) return;
        if (select) select.onToggleClass(classItem.id);
        else onFocusClass(classItem.id);
      }}
      className={cn(
        // A line in the trial's surface, not a card in a card (MYK9-2968). The selected class is
        // a tint plus a terracotta left edge, drawn as an inset shadow: the list's divide-y
        // color outranks a border color.
        'flex cursor-pointer items-start gap-3 px-4 py-2 transition-colors hover:bg-muted/40',
        (select ? ticked : focused) &&
          'bg-primary/10 shadow-[inset_4px_0_0_0_var(--primary)] hover:bg-primary/10'
      )}
    >
      {select && (
        <ScheduleRowCheckbox
          label={classItem.name}
          checked={ticked}
          onToggle={() => select.onToggleClass(classItem.id)}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          {/* No onClick: the click (keyboard too) bubbles to the card's. */}
          <button
            type="button"
            data-selects-row
            aria-pressed={select ? ticked : focused}
            className="min-w-0 break-words rounded-sm text-left font-semibold hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {classItem.name}
          </button>
          {attention > 0 && (
            <span className="mt-0.5 inline-flex min-w-0 max-w-[60%] items-center justify-end gap-1 text-right text-xs font-medium text-destructive">
              <span
                role="img"
                aria-label={attentionWords}
                data-testid="class-attention-dot"
                className="h-2.5 w-2.5 shrink-0 rounded-full bg-destructive"
              />
              <span className="min-w-0 break-words">{attentionText}</span>
            </span>
          )}
        </div>
        {/* The judge and the times on one small grey line, as in the approved mockup (MYK9-2968).
            A narrow rail breaks the line between parts; only a part wider than the whole line
            (enlarged phone text, MYK9-3342) breaks inside, and never inside a time. Once a class
            has a recorded start, a missing planned time goes unsaid. */}
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground">
          {!judgeView && (
            <span data-testid="class-judge" className="min-w-0 break-words">
              {judgeNameOrUnsetLabel(classItem.judgeName)}
            </span>
          )}
          {judgeView?.dateLabel && (
            <>
              <span className="whitespace-nowrap">{judgeView.dateLabel}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          {judgeView?.sameStart && (
            <TriangleAlert
              role="img"
              aria-label="Same start time as another class"
              className="h-3.5 w-3.5 shrink-0 self-center text-warning"
            />
          )}
          {(!ran || time || !classItem.startedLabel) && (
            <>
              {!judgeView && <span aria-hidden="true">·</span>}
              <span data-testid="class-time">
                {/* Once a class is under way the planned time is labelled, so it is never read as
                    the start. */}
                {ran && time && 'Expected '}
                {time ? (
                  <span className="whitespace-nowrap">{time}</span>
                ) : ran ? (
                  'No expected time'
                ) : (
                  'No time'
                )}
              </span>
            </>
          )}
          {judgeView && (
            <>
              <span aria-hidden="true">·</span>
              <span data-testid="class-trial" className="min-w-0 break-words">
                {judgeView.trialLabel}
              </span>
            </>
          )}
          {ran && (
            <>
              <span aria-hidden="true">·</span>
              <span data-testid="class-ran">
                <span className="inline-block max-w-full">
                  {classItem.startedLabel ? (
                    <>
                      Started <span className="whitespace-nowrap">{classItem.startedLabel}</span>
                    </>
                  ) : (
                    'Start not recorded'
                  )}
                </span>
                {classItem.finishedLabel && (
                  <>
                    {' '}
                    <span className="inline-block max-w-full">
                      · Finished{' '}
                      <span className="whitespace-nowrap">{classItem.finishedLabel}</span>
                    </span>
                  </>
                )}
              </span>
            </>
          )}
        </p>
        <div data-testid="class-status-line">
          <CardNextUp status={classItem.cardStatus} />
          {(pendingCount > 0 || nextStep) && (
            <div className="mt-0.5 text-xs text-muted-foreground">
              {pendingCount > 0 && (
                <Link
                  to={getClassReviewHref({
                    showId,
                    trialId: classItem.trialId,
                    classId: classItem.id,
                  })}
                  aria-label={`${reviewWords} in ${classItem.name}`}
                  className="font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {reviewWords}
                </Link>
              )}
              {pendingCount > 0 && nextStep && ' · '}
              {nextStep}
            </div>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {/* The badge never wraps or shrinks; the bar is what gives way in a narrow rail, and at
                enlarged phone text the count drops under the badge (MYK9-3342). */}
            <span className="shrink-0 whitespace-nowrap">
              <ClassStatusBadge lifecycle={lifecycle} />
            </span>
            {/* An unknown count is left out, never spelled as a zero (MYK9-637). */}
            {progress && (
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                <span aria-hidden="true">
                  {progress.scored} / {progress.total}
                </span>
                <span className="sr-only">
                  {progress.scored} of {progress.total} scored
                </span>
              </span>
            )}
            {/* Before the class starts the bar would be an empty track under "0 / 5". Hidden from
                screen readers here: the count beside it already says "3 of 5 scored". */}
            {progress && started && (
              <span aria-hidden="true" className="flex min-w-0 flex-1 overflow-hidden rounded-full">
                <ClassProgressBar
                  label={`${classItem.name} scoring progress`}
                  done={progress.scored}
                  total={progress.total}
                  fillClassName="bg-success"
                />
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
