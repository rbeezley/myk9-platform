import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Clock3 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  ClassStatusBadge,
  ClassStatusChoices,
  ExpectedStartControl,
  STATUS_LABEL,
} from './ClassOperationalControls';
import type { ClassStatusValue } from '@myk9/core';
import type { ClassShowDayDraftApi } from './useClassShowDayDraft';
import { scheduledClockValue } from './cockpitTime';
import { cn } from '@/lib/utils';
import { SCORING_COPY } from './classScoringModel';
import { expectedStartValue } from './focusedClassTiming';
import { useClassFormSlots } from '@/components/panels/edit/classFormSlots';
import {
  ClassLiveSettingsCard,
  ClassScoringCard,
} from '@/components/panels/edit/ClassLiveSettingsCard';
import type { FocusedClassModel, SecretaryCockpitClass } from './secretaryCockpitTypes';

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="mb-1 text-sm font-semibold text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

/** Status: the badge for everyone; a manager opens the choices from it. A pick is a draft until Save Changes. */
function StatusField({
  focused,
  canManageShow,
  lifecycle,
  onSelect,
}: {
  focused: FocusedClassModel;
  canManageShow: boolean;
  lifecycle: SecretaryCockpitClass['lifecycle'];
  onSelect: (status: ClassStatusValue) => void;
}) {
  if (!canManageShow) return <ClassStatusBadge lifecycle={lifecycle ?? null} />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild nativeButton>
        <Button
          type="button"
          variant="outline"
          aria-label={`Status: ${lifecycle ? STATUS_LABEL[lifecycle] : 'Status unknown'}. Change status of ${focused.name}`}
          className="h-11 w-full justify-between gap-1.5 bg-background px-3"
        >
          <ClassStatusBadge lifecycle={lifecycle ?? null} />
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <ClassStatusChoices
          label={lifecycle ? STATUS_LABEL[lifecycle] : 'Status unknown'}
          onSelect={onSelect}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ExpectedStartField({
  sourceClass,
  timeZone,
  canManageShow,
  draft,
}: {
  sourceClass: SecretaryCockpitClass;
  timeZone: string;
  canManageShow: boolean;
  draft: ClassShowDayDraftApi;
}) {
  const [editing, setEditing] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  // Closing the editor (save, cancel, Escape) unmounts what had focus; hand it back to the opener.
  useEffect(() => {
    if (wasEditing.current && !editing) openerRef.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const scheduledStart = sourceClass.scheduledStart ?? null;
  const scheduledValue = scheduledClockValue(scheduledStart);
  const stored = expectedStartValue(sourceClass, timeZone);
  const pick = draft.draft.expectedStart;
  // The time as it will stand after Save Changes, so the field reads the draft.
  const effective =
    pick?.kind === 'set' ? pick.clockTime : pick?.kind === 'revert' ? scheduledValue : stored;
  const revised =
    pick?.kind === 'set' || (pick === undefined && Boolean(sourceClass.revisedExpectedStart));
  return (
    <div className="space-y-0.5">
      {canManageShow && !editing ? (
        <button
          ref={openerRef}
          type="button"
          onClick={() => setEditing(true)}
          aria-label={`Expected start: ${effective || 'not set'}. Change expected start`}
          className="flex min-h-11 w-full items-center gap-2 rounded-md border border-input bg-background px-3 text-left text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Clock3 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          {effective || <span className="text-muted-foreground">Set a time</span>}
        </button>
      ) : (
        <ExpectedStartControl
          effective={effective}
          canRevert={revised}
          canManageShow={canManageShow}
          onSet={clockTime =>
            draft.setExpectedStart(clockTime === stored ? undefined : { kind: 'set', clockTime })
          }
          onRevert={() =>
            draft.setExpectedStart(
              sourceClass.revisedExpectedStart ? { kind: 'revert' } : undefined
            )
          }
          {...(canManageShow && { editing, onEditingChange: setEditing })}
        />
      )}
      {revised && scheduledStart && (
        <div className="text-xs text-muted-foreground">Scheduled {scheduledStart}</div>
      )}
    </div>
  );
}

/**
 * The focused class's settings, shown in Edit class opened from Show Desk (MYK9-2379; they sat in
 * the pinned header under Class settings before, MYK9-1867). A manager edits each in place, as a
 * draft that Save Changes writes (MYK9-2805): status (confirmed at Save), expected start through
 * the existing editor. The judge picker, Scoring and Stewards are the cockpit's own controls
 * (MYK9-1323, MYK9-1971, MYK9-2328). Ring, time limit and the fallback judge field belong to the
 * Edit class form, which hands them in through `useClassFormSlots` (MYK9-2856). Actual timing is the checklist's Class started step. Everyone else sees the values.
 */
export function FocusedClassFields({
  focused,
  sourceClass,
  timeZone,
  canManageShow,
  draft,
  judgeControl,
  scoringControl,
  stewardControl,
  judgeExtras,
}: {
  focused: FocusedClassModel;
  sourceClass: SecretaryCockpitClass;
  timeZone: string;
  canManageShow: boolean;
  draft: ClassShowDayDraftApi;
  judgeControl?: ReactNode;
  scoringControl?: ReactNode;
  /** The class's ring jobs from the volunteer list (MYK9-2328). Managers only. */
  stewardControl?: ReactNode;
  /** Judge-related actions that stay once the live picker is gone (a started class). */
  judgeExtras?: ReactNode;
}) {
  const slots = useClassFormSlots();
  const judge = judgeControl ?? slots.judge;
  return (
    <>
      <ClassLiveSettingsCard>
        <dl className="grid grid-cols-1 items-start gap-4 sm:grid-cols-3">
          <Field label="Status">
            <StatusField
              focused={focused}
              canManageShow={canManageShow}
              lifecycle={draft.effectiveLifecycle}
              onSelect={status =>
                draft.setStatus(status === draft.storedStatus ? undefined : status)
              }
            />
          </Field>
          <Field label="Expected start">
            <ExpectedStartField
              sourceClass={sourceClass}
              timeZone={timeZone}
              canManageShow={canManageShow}
              draft={draft}
            />
          </Field>
          {slots.ring && <Field label="Ring">{slots.ring}</Field>}
          {judge && (
            <Field label="Judge" className="sm:col-span-2">
              {judge}
            </Field>
          )}
          {slots.timeLimit && <Field label="Time limit">{slots.timeLimit}</Field>}
          {slots.judgingTime && <Field label="Judging time per dog">{slots.judgingTime}</Field>}
        </dl>
        {judgeExtras && <div className="mt-3 space-y-2">{judgeExtras}</div>}
      </ClassLiveSettingsCard>
      {(scoringControl || stewardControl) && (
        <ClassScoringCard>
          <dl className="space-y-4">
            {scoringControl && <Field label={SCORING_COPY.groupTitle}>{scoringControl}</Field>}
            {stewardControl && (
              <Field label="Stewards" className="border-t border-border pt-4">
                {stewardControl}
              </Field>
            )}
          </dl>
        </ClassScoringCard>
      )}
    </>
  );
}
