import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { TrialGroupCard } from '@/components/schedule/TrialGroupCard';
import { getEntryListHref } from '@/components/entries/management/entryManagementViews';
import type { TrialEntryLimit } from '@/features/waiting-for-you/trialEntryLimits';
import type { ClassEntryBreakdown } from '@/features/entry-operations/classEntryBreakdown';

import { CockpitScheduleRow } from './CockpitScheduleRow';
import { EntryLimitBar } from './EntryLimitBar';
import { getCockpitAnchorElementId } from './cockpitRoutes';
import { ScheduleTrialCheckbox, type TrialGroupSelect } from './ScheduleSelectControls';
import type {
  SecretaryCockpitClass,
  SecretaryCockpitModel,
  TrialScheduleGroupModel,
} from './secretaryCockpitTypes';

const NO_ENTRIES: ClassEntryBreakdown = { entered: 0, pending: 0 };

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * One trial on the show home's schedule (MYK9-955). Collapsible like the old
 * Overview schedule (owner, 2026-10-02): the chevron turns, and the summary
 * reads `N entries · N classes (N in progress)` once entries are read, the
 * total being the rows' entered + pending so the header and rows agree.
 */
export function CockpitTrialGroup({
  showId,
  group,
  model,
  classById,
  onFocusClass,
  inlineFocusedContent,
  entryBreakdownByClassId,
  trialActions,
  entryLimit,
  onOpenChange,
  select,
}: {
  showId: string;
  group: TrialScheduleGroupModel;
  model: SecretaryCockpitModel;
  classById: ReadonlyMap<string, SecretaryCockpitClass>;
  onFocusClass: (classId: string) => void;
  inlineFocusedContent?: ReactNode;
  entryBreakdownByClassId?: ReadonlyMap<string, ClassEntryBreakdown> | undefined;
  /** The trial's menu (MYK9-956, MYK9-1727), for managers. */
  trialActions?: ReactNode;
  /** How full the trial is against its own limit (MYK9-3672); absent when it has none. */
  entryLimit?: TrialEntryLimit | undefined;
  /**
   * Told whether this trial is open, on mount and on every change (MYK9-2143): collapsed, its
   * class cards are hidden, so the class header must not lean on them. Must be stable.
   */
  onOpenChange?: ((trialId: string, open: boolean) => void) | undefined;
  /** Select classes (MYK9-1324): rows tick instead of focusing. */
  select?: TrialGroupSelect | undefined;
}) {
  const [open, setOpenState] = useState(group.defaultOpen);
  const trialId = group.trialId;
  useEffect(() => {
    onOpenChange?.(trialId, open);
  }, [onOpenChange, trialId, open]);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    select?.onOpenChange(next);
  };
  const breakdownFor = (classId: string) =>
    entryBreakdownByClassId ? (entryBreakdownByClassId.get(classId) ?? NO_ENTRIES) : undefined;
  const pendingTotal = entryBreakdownByClassId
    ? [...classById.values()]
        .filter(cls => cls.trialId === group.trialId)
        .reduce((sum, cls) => sum + breakdownFor(cls.id)!.pending, 0)
    : null;
  // How far along the trial is, in the words the class rows use (MYK9-2968): classes done and
  // running, what needs the secretary, and entries still to approve. Zero counts stay out.
  const { classCount, completeCount, inProgressCount, attentionCount } = group.summary;
  const summary = [
    plural(classCount, 'class', 'classes'),
    completeCount > 0 ? `${completeCount} done` : null,
    inProgressCount > 0 ? `${inProgressCount} running` : null,
    // Short words, so the line fits the rail on one line.
    attentionCount > 0
      ? `${attentionCount} ${attentionCount === 1 ? 'needs' : 'need'} attention`
      : null,
    pendingTotal ? `${pendingTotal} to review` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <TrialGroupCard
      open={open}
      onOpenChange={setOpen}
      label={group.label}
      summary={summary}
      triggerId={getCockpitAnchorElementId(group.trialId)}
      // Only while open: a tick on the heading must never reach rows the collapse hides.
      leading={
        select && open && group.classes.length > 0 ? (
          <ScheduleTrialCheckbox
            label={group.label}
            state={select.headingState}
            onToggle={select.onToggleTrial}
          />
        ) : undefined
      }
      actions={trialActions}
      meter={
        entryLimit && (
          <EntryLimitBar
            entries={entryLimit.count}
            limit={entryLimit.limit}
            waiting={entryLimit.waiting}
            waitingHref={getEntryListHref(showId, 'waitlist')}
            name={group.label}
          />
        )
      }
      divided
    >
      {group.nextTrialNote && (
        <p
          role="status"
          className="flex flex-wrap items-center gap-x-3 border-b bg-warning/10 px-4 py-2 text-sm"
        >
          <span>{group.nextTrialNote.text}</span>
          <Link
            to={group.nextTrialNote.href}
            className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
          >
            {group.nextTrialNote.linkLabel}
          </Link>
          {group.nextTrialNote.labels && (
            <Link
              to={group.nextTrialNote.labels.href}
              className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
            >
              {group.nextTrialNote.labels.linkLabel}
            </Link>
          )}
        </p>
      )}
      {group.classes.map((classItem, classIndex) => {
        const focused = model.focusedClass?.id === classItem.id;
        return (
          <Fragment key={classItem.id}>
            {group.nowMarkerIndex === classIndex && (
              <div
                data-cockpit-now-marker
                className="flex items-center gap-2 bg-primary/5 px-4 py-1.5 text-xs font-semibold text-primary"
              >
                <span className="h-px flex-1 bg-primary/30" />
                Now
                <span className="h-px flex-1 bg-primary/30" />
              </div>
            )}
            <CockpitScheduleRow
              classItem={classItem}
              showId={showId}
              pendingCount={breakdownFor(classItem.id)?.pending ?? 0}
              focused={focused}
              select={select}
              onFocusClass={onFocusClass}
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
      {group.nowMarkerIndex === group.classes.length && group.classes.length > 0 && (
        <div
          data-cockpit-now-marker
          className="flex items-center gap-2 bg-primary/5 px-4 py-1.5 text-xs font-semibold text-primary"
        >
          <span className="h-px flex-1 bg-primary/30" />
          Now
          <span className="h-px flex-1 bg-primary/30" />
        </div>
      )}
      {group.classes.length === 0 && (
        <div className="px-4 py-8 text-center text-sm text-muted-foreground">
          No classes in this trial yet.
        </div>
      )}
    </TrialGroupCard>
  );
}
