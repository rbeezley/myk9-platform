import { useState, type ReactNode, type Ref } from 'react';
import { CheckCircle2, ChevronDown, CircleHelp, Clock3, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ClassChecklistState, ClassChecklistSummary } from './classChecklist';
import type { ClassStep } from './classStepBarModel';
import { ClassStepSegments } from './ClassStepSegments';
import { buildStepSegmentGroups, stepPhaseLabel } from './classStepSegmentModel';
import {
  CLASS_MILESTONE_TEXT,
  classMilestone,
  classStepGuidance,
  type ClassProgress,
  classStepTag,
} from './classStepGuidance';
import { classStepAccessibleName, STEP_STATE_TEXT, type ClassStepAction } from './classStepActions';

function StateIcon({ state }: { state: ClassChecklistState }) {
  if (state === 'done')
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />;
  if (state === 'reprint')
    return <RefreshCw className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />;
  if (state === 'unknown')
    return <CircleHelp className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  return <Clock3 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

// Plain rows with hairlines between them, not a box per step (MYK9-2968): the icon says the state.
const STEP_CLASS =
  'flex min-h-11 w-full flex-wrap items-center gap-x-2 gap-y-0.5 px-1 py-1.5 text-left text-sm';
const TARGET_CLASS =
  'hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function BlockedReason({ action }: { action: Extract<ClassStepAction, { kind: 'blocked' }> }) {
  return (
    <span className="text-xs text-muted-foreground">
      {action.label}
      {action.href && (
        <>
          {' '}
          <Link to={action.href} className="font-medium text-primary underline">
            {action.linkLabel ?? 'Fix it'}
          </Link>
        </>
      )}
    </span>
  );
}

function StepFace({
  item,
  isNext,
  actionLabel,
  guideId,
}: {
  item: ClassStep;
  guideId?: string | undefined;
  isNext: boolean;
  actionLabel?: string | undefined;
}) {
  const detail = item.detail ?? STEP_STATE_TEXT[item.state];
  const guidance = classStepGuidance(item.id);
  return (
    <>
      <StateIcon state={item.state} />
      <span className={cn('font-medium', isNext && 'text-primary')}>{item.label}</span>
      {isNext && (
        // Spoken as aria-current on the step, so the word stays out of the accessible name.
        <span
          aria-hidden="true"
          className="shrink-0 rounded-full bg-primary px-1.5 text-[0.65rem] font-semibold uppercase leading-5 tracking-wide text-primary-foreground"
        >
          Next
        </span>
      )}
      <span
        className="min-w-0 basis-full text-xs text-muted-foreground sm:flex-1 sm:basis-0 sm:truncate"
        title={detail}
      >
        {detail}
      </span>
      {actionLabel && (
        <span aria-hidden="true" className="shrink-0 text-xs font-medium text-primary">
          {actionLabel}
        </span>
      )}
      {guidance && (
        <span id={guideId} className="basis-full pl-6">
          {item.state !== 'done' && (
            <span className="block text-xs text-foreground/80">{guidance.description}</span>
          )}
          <span className="block text-[0.7rem] text-muted-foreground">
            {classStepTag(guidance)}
          </span>
        </span>
      )}
    </>
  );
}

/**
 * The class's checklist (MYK9-2380): one summary line ("Checklist · 2 of 7 done · Next: Print
 * paperwork") with the next step's own action on it, and a "Show steps" toggle that opens
 * every step as a one-line row. Each openable step is a real button or link.
 */
export function ClassStepBar({
  steps,
  summary,
  actionFor,
  onPrint,
  onOpenRecords,
  recordsId,
  recordsOpen,
  onEditStart,
  editorTriggerRef,
  toggleRef,
  progress,
  quietNext = false,
  compact = false,
  aside,
  expanded: expandedProp,
  onExpandedChange,
}: {
  steps: readonly ClassStep[];
  /** The checklist items' count (the Print paperwork card stands for several of them). */
  summary: ClassChecklistSummary;
  actionFor: (step: ClassStep) => ClassStepAction | null;
  onPrint: (reportId: string) => void;
  /** The Print paperwork card: reveal the print records for this class. */
  onOpenRecords: () => void;
  /** The print records' element id and whether they are open, for the Print paperwork card. */
  recordsId: string;
  recordsOpen: boolean;
  onEditStart: () => void;
  /** Lands on the editor step's button so closing the editor returns focus to it. */
  editorTriggerRef?: Ref<HTMLButtonElement>;
  /** The Show steps toggle; focus falls back to it when no step holds the editor trigger. */
  toggleRef?: Ref<HTMLButtonElement>;
  /**
   * A finished class (MYK9-2693, decision 9): the line names the next step but offers no button
   * for it, because the class's one button sits in the bar below its scores.
   */
  /** The class's own progress, for the "ready for show day" line (MYK9-2964). */
  progress: ClassProgress;
  quietNext?: boolean;
  /**
   * One line above the entries where height is short (MYK9-2968): a tinted row with the segments
   * small inside it; the step words and the full bar come with Show steps. Without it the bar has
   * its labels and the next step has an area of its own.
   */
  compact?: boolean;
  /** Said at the end of the row before Show steps: the dog in the ring. */
  aside?: ReactNode;
  /** Whether the steps are shown: held by the section, which also shows the print records then. */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}) {
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = expandedProp ?? ownExpanded;
  const setExpanded = (update: (open: boolean) => boolean) => {
    const next = update(expanded);
    setOwnExpanded(next);
    onExpandedChange?.(next);
  };
  const listId = recordsId + '-steps';
  const groups = buildStepSegmentGroups(steps, summary);
  // The first step not yet done is the one to do next; the rest stay quiet.
  const next = steps.find(item => item.state !== 'done');
  const nextId = next?.id;
  const nextAction = next && !quietNext ? actionFor(next) : null;
  const nextOpenable =
    next && !quietNext && (next.opensRecords || (nextAction && nextAction.kind !== 'blocked'));
  const nextActionLabel = next?.opensRecords ? 'Show print records' : nextAction?.label;
  const press = (step: ClassStep, action: ClassStepAction | null) => {
    if (step.opensRecords) onOpenRecords();
    else if (action?.kind === 'print') onPrint(action.reportId);
    else onEditStart();
  };
  // The next step's button says what it does. The paperwork step's button carries the step's own
  // words ("Print paperwork") and opens the print records.
  const nextButtonText = next?.opensRecords ? stepPhaseLabel(next, 'current') : nextActionLabel;
  const nextControl = next && (
    <>
      {nextOpenable && nextAction?.kind === 'link' && (
        // The section's one main action (MYK9-2968): filled, worded as what happens.
        <Button asChild size="sm" className="min-h-11 shrink-0">
          <Link to={nextAction.href} aria-label={`${nextAction.label}: ${next.label}`}>
            {nextAction.label}
          </Link>
        </Button>
      )}
      {nextOpenable && nextAction?.kind !== 'link' && (
        <Button
          type="button"
          size="sm"
          className="min-h-11 shrink-0"
          ref={!expanded && nextAction?.kind === 'editor' ? editorTriggerRef : undefined}
          aria-label={`${nextActionLabel}: ${next.label}`}
          {...(next.opensRecords && {
            'aria-controls': recordsId,
            'aria-expanded': recordsOpen,
          })}
          onClick={() => press(next, nextAction)}
        >
          {nextButtonText}
        </Button>
      )}
      {nextAction?.kind === 'blocked' && <BlockedReason action={nextAction} />}
    </>
  );
  const toggle = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="ml-auto min-h-11 shrink-0 gap-1.5 px-2.5"
      ref={toggleRef}
      aria-expanded={expanded}
      aria-controls={listId}
      onClick={() => setExpanded(open => !open)}
      {...(compact && { 'aria-label': expanded ? 'Hide steps' : 'Show steps' })}
    >
      {compact ? 'Steps' : expanded ? 'Hide steps' : 'Show steps'}
      <ChevronDown
        className={cn('h-4 w-4 transition-transform', expanded && 'rotate-180')}
        aria-hidden="true"
      />
    </Button>
  );
  const milestone = classMilestone(steps, progress);
  const milestoneLine = milestone && (
    <p
      role="status"
      className="mt-2 rounded-lg bg-success/10 px-3 py-2 text-sm font-semibold text-success"
      data-testid="class-milestone"
    >
      {CLASS_MILESTONE_TEXT[milestone]}
    </p>
  );
  const count = (
    <span className="shrink-0 whitespace-nowrap text-muted-foreground">
      {next ? `${summary.done} of ${summary.total} done` : `all ${summary.total} done`}
      {/* The one line stays one line: the unknown count waits in the steps. */}
      {next && !compact && summary.unknown > 0 ? ` · ${summary.unknown} unknown` : ''}
    </span>
  );
  return (
    <>
      {compact ? (
        // One line above the entries where height is short (MYK9-2968): the count, the small bar,
        // then the next step's button, or its name when it has none. Nothing truncates: a narrow
        // panel wraps the line instead.
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-muted/40 px-3 text-sm"
          data-testid="class-checklist-summary"
        >
          <span className="font-semibold">Checklist</span>
          {count}
          {/* The labelled bar replaces the small one while the steps are open: one bar at a time. */}
          {!expanded && <ClassStepSegments groups={groups} total={summary.total} inline />}
          {next && !nextOpenable && <span className="whitespace-nowrap">Next: {next.label}</span>}
          {nextControl}
          {aside}
          {toggle}
        </div>
      ) : (
        // Where there is room: the count, the labelled bar, and the next step in an area of its
        // own with its words in full and its button.
        <div data-testid="class-checklist-summary">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-semibold">Checklist</span>
            {count}
            {aside}
            {/* Open, the steps' NEXT row says what is next, so the button moves up here and the
                words below go (MYK9-2968). */}
            <span className="ml-auto flex items-center gap-2">
              {expanded && next && nextControl}
              {toggle}
            </span>
          </div>
          <ClassStepSegments groups={groups} total={summary.total} />
          {next && !expanded && (
            <div
              className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2"
              data-testid="class-next-step"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">Next: {next.label}</p>
                {next.detail && <p className="text-xs text-muted-foreground">{next.detail}</p>}
                {classStepGuidance(next.id) && (
                  <p className="text-xs text-muted-foreground">
                    {classStepGuidance(next.id)!.description}{' '}
                    {classStepTag(classStepGuidance(next.id)!)}
                  </p>
                )}
              </div>
              {nextControl}
            </div>
          )}
        </div>
      )}
      {milestoneLine}
      {compact && expanded && <ClassStepSegments groups={groups} total={summary.total} />}
      <ol id={listId} hidden={!expanded} className="mt-2 divide-y border-y">
        {expanded &&
          steps.map(item => {
            const action = actionFor(item);
            const openable = action !== null && action.kind !== 'blocked';
            const className = cn(STEP_CLASS, openable && TARGET_CLASS);
            const current = item.id === nextId ? ({ 'aria-current': 'step' } as const) : {};
            const name = item.accessibleName ?? classStepAccessibleName(item, action);
            const guideId = `${listId}-${item.id}-guide`;
            // The explicit name replaces the row's visible words, so the guidance is the description.
            const described = classStepGuidance(item.id) ? { 'aria-describedby': guideId } : {};
            const isNext = item.id === nextId;
            return (
              <li key={item.id} className="min-w-0">
                {item.opensRecords ? (
                  <button
                    type="button"
                    className={cn(className, TARGET_CLASS)}
                    aria-label={name}
                    aria-controls={recordsId}
                    aria-expanded={recordsOpen}
                    onClick={onOpenRecords}
                    {...current}
                    {...described}
                  >
                    <StepFace
                      item={item}
                      isNext={isNext}
                      guideId={guideId}
                      actionLabel="Show print records"
                    />
                  </button>
                ) : action?.kind === 'link' ? (
                  <Link
                    to={action.href}
                    className={className}
                    aria-label={name}
                    {...current}
                    {...described}
                  >
                    <StepFace
                      item={item}
                      isNext={isNext}
                      guideId={guideId}
                      actionLabel={action.label}
                    />
                  </Link>
                ) : action && action.kind !== 'blocked' ? (
                  <button
                    type="button"
                    ref={action.kind === 'editor' ? editorTriggerRef : undefined}
                    className={className}
                    aria-label={name}
                    onClick={() => press(item, action)}
                    {...current}
                    {...described}
                  >
                    <StepFace
                      item={item}
                      isNext={isNext}
                      guideId={guideId}
                      actionLabel={action.label}
                    />
                  </button>
                ) : (
                  <div
                    className={className}
                    role="group"
                    aria-label={name}
                    {...current}
                    {...described}
                  >
                    <StepFace item={item} isNext={isNext} guideId={guideId} />
                    {action?.kind === 'blocked' && (
                      <span className="basis-full pl-6">
                        <BlockedReason action={action} />
                      </span>
                    )}
                  </div>
                )}
              </li>
            );
          })}
      </ol>
    </>
  );
}
