import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Step {
  id: number;
  label: string;
}

interface HorizontalProgressIndicatorProps {
  steps: Step[];
  currentStep: number;
  completedSteps: number[];
  onStepClick?: (step: number) => void;
  /** Steps this mode may visit; others are never clickable and never the "next" step. */
  allowedSteps?: readonly number[] | null;
  className?: string;
  /**
   * `rail` (default): the numbered circle rail the registration wizard uses.
   * `compact`: one "Step N of T · name" line over small segments, no card
   * (MYK9-2972, the Show Desk checklist pattern), for the Add Show wizard.
   */
  variant?: 'rail' | 'compact';
  /**
   * Compact only: status shown at the right end of the "Step N of T" line (the registration
   * wizard's draft-saved note), so it stays in the pinned header while the step scrolls.
   */
  trailing?: React.ReactNode;
}

/**
 * Horizontal step indicator for the Show Creation and Registration wizards.
 *
 * A numbered rail: one row of circles joined by a connector, with a single
 * title under each circle. It is one row at every width from 320px up — the
 * previous two-column card grid gave each label a ~48px box at 1024px and
 * `break-words` then split titles between characters ("Pa"/"ym"/"en"/"t").
 *
 * The title therefore NEVER wraps: it is `truncate` (nowrap + clip + ellipsis)
 * inside a `min-w-0` flex child, so a title too wide for its share of the row
 * is cut with an ellipsis while the full text stays in the step's accessible
 * name. State is carried by the circle (check / ring / number) and by
 * `aria-current` plus the accessible-name suffix — there is no status word and
 * no description line to compete with the title for the row.
 */
export const HorizontalProgressIndicator: React.FC<HorizontalProgressIndicatorProps> = ({
  steps: allSteps,
  currentStep,
  completedSteps,
  onStepClick,
  allowedSteps = null,
  className,
  variant = 'rail',
  trailing,
}) => {
  // A mode that hides a step (Add trials skips Limits) shows only the steps it can visit, so
  // "Step N of M" and the progress bar count what the secretary will actually go through.
  const steps = allowedSteps ? allSteps.filter(step => allowedSteps.includes(step.id)) : allSteps;
  const position = Math.max(steps.findIndex(step => step.id === currentStep) + 1, 1);
  const isStepCompleted = (stepId: number) => completedSteps.includes(stepId);
  const isStepCurrent = (stepId: number) => currentStep === stepId;
  const isStepClickable = (stepId: number) => {
    if (!onStepClick) return false;
    const firstIncompleteStep = steps.find(step => !isStepCompleted(step.id))?.id;
    return isStepCompleted(stepId) || stepId === firstIncompleteStep;
  };
  const completedCount = new Set(
    completedSteps.filter(step => steps.some(candidate => candidate.id === step))
  ).size;

  if (variant === 'compact') {
    const current = steps.find(step => step.id === currentStep);
    const columns = { gridTemplateColumns: `repeat(${Math.max(steps.length, 1)}, minmax(0, 1fr))` };
    return (
      // data-sticky-pin is on the nav, not the step list: a collapsing sticky header (the
      // registration wizard shell) keeps from this element down in view, so the "Step N of T"
      // line and the trailing draft status stay pinned with the segments (MYK9-2990).
      <nav
        data-sticky-pin=""
        className={cn('w-full', className)}
        role="navigation"
        aria-label="Wizard progress"
      >
        <div className="flex items-baseline gap-2 text-sm">
          <span className="font-semibold text-foreground">
            Step {position} of {steps.length}
          </span>
          <span
            data-testid="wizard-step-current-name"
            className="min-w-0 truncate text-muted-foreground"
          >
            {current?.label}
          </span>
          {trailing && <span className="ml-auto shrink-0">{trailing}</span>}
        </div>
        {/* A sibling of the step list, not its parent: a progressbar's children are
            presentational to assistive tech, which would hide the step buttons. */}
        <div
          className="sr-only"
          role="progressbar"
          aria-label="Wizard steps completed"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={completedCount}
          aria-valuetext={`${completedCount} of ${steps.length} steps complete`}
        />
        {/* Each step is one 44px
            touch target (slim bar, and from 640px up its name) so the visible label is
            clickable too. On a phone the pull-up margins let the targets overlap the
            text line above and the strip's padding below, keeping the strip about 60px. */}
        <ol
          data-testid="wizard-step-list"
          className="-mb-2.5 -mt-3 grid gap-1 sm:mb-0 sm:mt-1"
          style={columns}
        >
          {steps.map(step => {
            const isCompleted = isStepCompleted(step.id);
            const isCurrent = isStepCurrent(step.id);
            const isClickable = isStepClickable(step.id);
            return (
              <li key={step.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => isClickable && onStepClick?.(step.id)}
                  disabled={!isClickable}
                  aria-current={isCurrent ? 'step' : undefined}
                  aria-label={`${step.label}${isCurrent ? ' (current)' : isCompleted ? ' (completed)' : ''}`}
                  className={cn(
                    'flex min-h-[44px] w-full flex-col justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isClickable ? 'cursor-pointer' : 'cursor-default'
                  )}
                >
                  <span
                    data-testid={`wizard-step-segment-${step.id}`}
                    data-state={isCurrent ? 'current' : isCompleted ? 'done' : 'later'}
                    className={cn(
                      'block w-full rounded-full transition-colors',
                      // Position is a thicker bar as well as a color, so it
                      // survives without color.
                      isCurrent ? 'h-2' : 'h-1.5',
                      isCurrent ? 'bg-primary' : isCompleted ? 'bg-success' : 'bg-border'
                    )}
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-1.5 hidden min-w-0 truncate text-left text-xs sm:block',
                      isCurrent
                        ? 'font-semibold text-primary'
                        : isCompleted
                          ? 'text-foreground'
                          : 'text-muted-foreground'
                    )}
                  >
                    {isCompleted && !isCurrent && (
                      <Check className="mr-0.5 inline h-3.5 w-3.5 align-[-2px] text-success" />
                    )}
                    {step.label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    );
  }

  return (
    <nav
      className={cn('w-full pb-2 sm:pb-3', className)}
      role="navigation"
      aria-label="Wizard progress"
    >
      <div className="mb-3 flex items-center justify-between gap-3 text-sm">
        <span className="font-semibold text-foreground">
          Step {position} of {steps.length}
        </span>
        <span className="text-right text-muted-foreground">Complete each step in order</span>
      </div>

      <div
        className="mb-4 h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Wizard steps completed"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={completedCount}
        aria-valuetext={`${completedCount} of ${steps.length} steps complete`}
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300"
          style={{ width: `${steps.length > 0 ? (completedCount / steps.length) * 100 : 0}%` }}
        />
      </div>

      {/* data-sticky-pin: the part of the stepper a collapsing sticky header
          keeps in view on a phone (RegistrationWizardShell, MYK9-622). */}
      <div
        data-testid="wizard-step-list"
        data-sticky-pin=""
        className="mx-auto w-full max-w-[640px] px-1 pb-1"
      >
        <ol className="flex items-start">
          {steps.map((step, index) => {
            const isCompleted = isStepCompleted(step.id);
            const isCurrent = isStepCurrent(step.id);
            const isClickable = isStepClickable(step.id);
            const isLast = index === steps.length - 1;

            return (
              <li key={step.id} className="relative flex min-w-0 flex-1 flex-col items-center">
                {/* Connector runs between the outer edges of adjacent circles at
                  circle mid-height, so it can never cross a title. The circle is
                  28px, hence the 0.875rem inset on each side. */}
                {!isLast && (
                  <div
                    data-testid={`wizard-step-connector-${step.id}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-[calc(50%+0.875rem)] top-5 h-0.5 w-[calc(100%-1.75rem)] -translate-y-1/2"
                  >
                    <div className="absolute inset-0 rounded-full bg-border" />
                    <div
                      className={cn(
                        'absolute inset-y-0 left-0 rounded-full bg-primary transition-all duration-500 ease-out',
                        isCompleted ? 'w-full' : 'w-0'
                      )}
                    />
                  </div>
                )}

                {/* The whole step — circle and title — is one touch target.
                  Future steps stay disabled so the visible path cannot be
                  mistaken for a way to skip required work. */}
                <button
                  type="button"
                  onClick={() => isClickable && onStepClick?.(step.id)}
                  disabled={!isClickable}
                  aria-current={isCurrent ? 'step' : undefined}
                  /* Current WINS over completed: a step the user has gone back
                     to is both, and the name must say where they ARE. The
                     circle still shows the check — history is visual, position
                     is announced. */
                  aria-label={`${step.label}${isCurrent ? ' (current)' : isCompleted ? ' (completed)' : ''}`}
                  className={cn(
                    // No horizontal padding below `sm`: the registration
                    // rail gives each title little room at 390px, and the 4px on each
                    // side was the difference between a longer title fitting and
                    // being cut (MYK9-517). The titles are centred, so the gap
                    // between two of them is what is left over, not this.
                    'relative z-10 flex min-h-[44px] w-full min-w-0 flex-col items-center gap-1.5 rounded-lg px-0 py-1.5 sm:px-1',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                    isClickable ? 'cursor-pointer' : 'cursor-default'
                  )}
                >
                  <span
                    data-testid={`wizard-step-circle-${step.id}`}
                    className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 bg-background transition-colors',
                      isCompleted && 'border-primary bg-primary text-primary-foreground',
                      // MYK9-2861: position is visible even on a step already done, so Back
                      // marks where she is now, not only a check on every earlier step.
                      isCurrent && 'ring-2 ring-primary/30',
                      isCurrent && !isCompleted && 'border-primary text-primary',
                      !isCompleted && !isCurrent && 'border-border text-muted-foreground'
                    )}
                  >
                    {isCompleted ? (
                      <Check className="h-4 w-4" strokeWidth={3} />
                    ) : (
                      <span className="text-xs font-semibold">{index + 1}</span>
                    )}
                  </span>
                  <span
                    className={cn(
                      'block w-full min-w-0 truncate text-center text-xs font-semibold leading-tight',
                      isCurrent && 'text-primary',
                      isCompleted && !isCurrent && 'text-foreground',
                      !isCompleted && !isCurrent && 'text-muted-foreground'
                    )}
                  >
                    {step.label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
};

export default HorizontalProgressIndicator;
