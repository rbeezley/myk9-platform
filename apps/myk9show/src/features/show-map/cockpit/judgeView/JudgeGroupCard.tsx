import { Fragment, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { RowActionMenu, type RowAction } from '@/components/ui/RowActionMenu';
import type { ClassEntryBreakdown } from '@/features/entry-operations/classEntryBreakdown';
import { formatWeekdayMonthDay, formatWeekdayShort } from '@/lib/format/dates';
import { cn } from '@/lib/utils';
import { countLabel } from '@/utils/pluralize';

import { CockpitScheduleRow } from '../CockpitScheduleRow';
import { formatTrialDayHeading } from '../cockpitClock';

import { JudgeDayFigure } from './JudgeDayFigure';
import type { JudgeGroup } from './judgeGroups';
import type { JudgeView } from './useJudgeView';

/** One judge (or Unassigned) on the schedule grouped by judge (MYK9-3662). */
export function JudgeGroupCard({
  showId,
  group,
  view,
  canManageShow,
  focusedClassId,
  onFocusClass,
  inlineFocusedContent,
  entryBreakdownByClassId,
  onPrint,
}: {
  showId: string;
  group: JudgeGroup;
  view: JudgeView;
  canManageShow: boolean;
  focusedClassId: string | undefined;
  onFocusClass: (classId: string) => void;
  inlineFocusedContent?: ReactNode;
  entryBreakdownByClassId?: ReadonlyMap<string, ClassEntryBreakdown> | undefined;
  /** Opens the trial's before-trial packet on this judge. */
  onPrint: (trialId: string, classIds: readonly string[]) => void;
}) {
  const open = view.isOpen(group);
  const { selection } = view;
  const select = selection.active
    ? { isSelected: (id: string) => selection.picked.has(id), onToggleClass: selection.toggle }
    : undefined;
  const movable = view.movableIds(group);
  const labels = group.trials.map(trial => trial.label);
  const menu: RowAction[] = canManageShow
    ? [
        {
          id: 'move',
          label: 'Move classes to another judge',
          hidden: movable.length === 0,
          onSelect: () => view.startOn(group, 'move'),
        },
        ...group.trials.map(trial => ({
          id: `print:${trial.id}`,
          // Two trials can share a name; the day then tells them apart.
          label: `Print paperwork: ${trial.label}${
            labels.indexOf(trial.label) === labels.lastIndexOf(trial.label)
              ? ''
              : ` (${formatWeekdayShort(trial.date)})`
          }`,
          onSelect: () => onPrint(trial.id, trial.classIds),
        })),
      ]
    : [];

  const counts = group.unassigned
    ? `${countLabel(group.classCount, 'class', 'classes')}${
        group.entryCount === null ? '' : ` · ${countLabel(group.entryCount, 'entry', 'entries')}`
      }`
    : `${countLabel(group.classCount, 'class', 'classes')} · ${countLabel(group.trials.length, 'trial')}`;

  const figure = (date: string, label: string, classIds: readonly string[], className?: string) => (
    <JudgeDayFigure
      showId={showId}
      judgeId={group.judgeId}
      date={date}
      label={label}
      load={view.load(group.judgeId, date, classIds)}
      linkWaiting={canManageShow}
      className={className}
    />
  );
  return (
    <Collapsible open={open} onOpenChange={next => view.setOpen(group.key, next)}>
      <div
        data-testid="judge-group"
        className={cn(
          'overflow-clip rounded-xl border bg-card text-card-foreground shadow-sm',
          group.unassigned && 'border-warning/60'
        )}
      >
        {/* Wraps in the narrow rail, so "Assign judges" drops below the name. */}
        <div className={cn('flex flex-wrap items-start', group.unassigned && 'bg-warning/10')}>
          <CollapsibleTrigger
            aria-label={`${open ? 'Collapse' : 'Expand'} ${group.name}`}
            className="min-w-[11rem] flex-1 flex-nowrap gap-x-3 px-4 py-3 text-left hover:no-underline"
          >
            <span aria-hidden="true" className="shrink-0">
              <ChevronDown
                className={cn(
                  'h-4 w-4 text-muted-foreground transition-transform',
                  !open && '-rotate-90'
                )}
              />
            </span>
            <div className="min-w-0 flex-1">
              <div className={cn('break-words font-semibold', group.unassigned && 'text-warning')}>
                {group.name}
              </div>
              <div className="text-xs font-normal text-muted-foreground">{counts}</div>
            </div>
          </CollapsibleTrigger>
          <div className="ml-auto flex shrink-0 items-center px-2 py-2">
            {group.unassigned ? (
              canManageShow && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={movable.length === 0}
                  onClick={() => view.startOn(group, 'assign')}
                >
                  Assign judges
                </Button>
              )
            ) : (
              <RowActionMenu actions={menu} label={`Actions for ${group.name}`} size="touch" />
            )}
          </div>
        </div>
        {!group.unassigned && !open && (
          <div className="space-y-1 pb-2 pl-11 pr-4">
            {group.days.map(day => (
              <Fragment key={day.date}>
                {figure(day.date, formatWeekdayShort(day.date), day.classIds)}
              </Fragment>
            ))}
          </div>
        )}
        {group.sameStartNotes.map(note => (
          <p key={note} className="pb-2 pl-11 pr-4 text-xs font-semibold text-warning">
            {note}
          </p>
        ))}
        <CollapsibleContent className="overflow-clip [&>div]:p-0">
          <div className="flex flex-col divide-y divide-border/60 border-t">
            {group.days.map(
              day =>
                day.rows.length > 0 && (
                  <Fragment key={day.date}>
                    {!group.unassigned &&
                      figure(
                        day.date,
                        formatTrialDayHeading(day.date),
                        day.classIds,
                        'bg-muted/40 px-4 py-2'
                      )}
                    {day.rows.map(row => {
                      const focused = focusedClassId === row.item.id;
                      return (
                        <Fragment key={row.item.id}>
                          <CockpitScheduleRow
                            classItem={row.item}
                            showId={showId}
                            pendingCount={entryBreakdownByClassId?.get(row.item.id)?.pending ?? 0}
                            focused={focused}
                            select={select}
                            onFocusClass={onFocusClass}
                            judgeView={{
                              trialLabel: row.trialLabel,
                              dateLabel: group.unassigned
                                ? formatWeekdayMonthDay(row.date)
                                : undefined,
                              sameStart: row.sameStart,
                            }}
                          />
                          {focused && inlineFocusedContent && (
                            <div
                              className="bg-muted/20 p-[min(0.75rem,3.75vw)]"
                              data-testid="cockpit-inline-focus"
                            >
                              {inlineFocusedContent}
                            </div>
                          )}
                        </Fragment>
                      );
                    })}
                  </Fragment>
                )
            )}
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}
