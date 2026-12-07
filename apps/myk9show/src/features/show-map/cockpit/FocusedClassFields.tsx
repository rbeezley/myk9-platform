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
import { SCORING_COPY } from './classScoringModel';
import { expectedStartValue } from './focusedClassTiming';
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
    <div className={className ?? 'min-w-0'}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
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
          variant="ghost"
          aria-label={`Status: ${lifecycle ? STATUS_LABEL[lifecycle] : 'Status unknown'}. Change status of ${focused.name}`}
          className="h-11 gap-1.5 px-1.5"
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
          className="inline-flex min-h-11 items-center gap-1.5 text-left text-sm font-semibold underline-offset-4 hover:underline"
        >
          <Clock3 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          {effective || 'Set expected start'}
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
 * the existing editor. The Judge, Scoring and Stewards stay the cockpit's own controls (MYK9-1323,
 * MYK9-1971, MYK9-2328). Actual timing is the checklist's Class started step. Everyone else sees the values.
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
  return (
    <>
      <dl className="flex flex-wrap items-start gap-x-6 gap-y-2">
        <Field label="Status">
          <StatusField
            focused={focused}
            canManageShow={canManageShow}
            lifecycle={draft.effectiveLifecycle}
            onSelect={status => draft.setStatus(status === draft.storedStatus ? undefined : status)}
          />
        </Field>
        {judgeControl && <Field label="Judge">{judgeControl}</Field>}
        {scoringControl && <Field label={SCORING_COPY.fieldLabel}>{scoringControl}</Field>}
        <Field label="Expected start">
          <ExpectedStartField
            sourceClass={sourceClass}
            timeZone={timeZone}
            canManageShow={canManageShow}
            draft={draft}
          />
        </Field>
        {stewardControl && (
          <Field label="Stewards" className="min-w-0 basis-full">
            {stewardControl}
          </Field>
        )}
      </dl>
      {judgeExtras && <div className="mt-3 space-y-2">{judgeExtras}</div>}
    </>
  );
}
