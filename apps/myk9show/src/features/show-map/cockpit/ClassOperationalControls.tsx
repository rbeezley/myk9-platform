import { useRef, useState } from 'react';
import { Check, Clock3, X } from 'lucide-react';
import { CLASS_STATUS, isUnresolvedClockTime, type ClassStatusValue } from '@myk9/core';
import { ClockTimeInput } from '@myk9/scoring-ui';

import { ConfirmDialog } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

import type { CockpitLifecycle } from './secretaryCockpitTypes';

export const STATUS_OPTIONS: readonly { value: ClassStatusValue; label: string }[] = [
  { value: CLASS_STATUS.SCHEDULED, label: 'Not started' },
  { value: CLASS_STATUS.IN_PROGRESS, label: 'In progress' },
  { value: CLASS_STATUS.COMPLETED, label: 'Complete' },
  { value: CLASS_STATUS.CANCELLED, label: 'Cancelled' },
];

export const STATUS_TIMING_HELP =
  'Ringside scoring fills in the start and finish times until you change the status here. After that, In progress records the start time if there isn’t one yet, and Complete records the finish time.';

export const STATUS_LABEL: Record<CockpitLifecycle, string> = {
  'not-started': 'Not started',
  'in-progress': 'In progress',
  complete: 'Complete',
  cancelled: 'Cancelled',
};

/** What the secretary must confirm before a status is written, or null when it needs no question. */
export function statusConfirmation(
  status: ClassStatusValue,
  {
    unenteredScoreCount,
    className,
  }: {
    /**
     * How many scores are still unentered, or `null` when that is UNKNOWN because the entries read
     * did not succeed. Null must not collapse to 0: this guard exists to stop a class being marked
     * complete over unentered paper scores, and skipping the confirmation when the count is
     * unknowable turns "I don't know whether scores are outstanding" into "there are none".
     */
    unenteredScoreCount: number | null;
    /** Named in the Cancelled question; "this class" when the caller has no name. */
    className?: string | undefined;
  }
): {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive: boolean;
} | null {
  const scoresUnknown = unenteredScoreCount === null;
  const outstanding = unenteredScoreCount ?? 0;
  if (status === CLASS_STATUS.COMPLETED && (scoresUnknown || outstanding > 0)) {
    return {
      title: 'Mark this Class complete?',
      description: scoresUnknown
        ? 'Entry data is unavailable, so we cannot tell whether paper scores still need entry. Mark this Class complete anyway?'
        : `${outstanding} paper ${outstanding === 1 ? 'score still needs' : 'scores still need'} entry. Mark this Class complete anyway?`,
      confirmLabel: 'Mark complete',
      cancelLabel: 'Cancel',
      destructive: false,
    };
  }
  // Cancelled tells ringside and exhibitors the class is off, so it asks first.
  if (status === CLASS_STATUS.CANCELLED) {
    return {
      title: 'Cancel this class?',
      description: `${className || 'This class'} will show as cancelled on the show schedule and will stop taking entries. Ringside shows the class as Cancelled and stops scoring and check-in. You can change the status back later.`,
      confirmLabel: 'Cancel class',
      cancelLabel: 'Keep class',
      destructive: true,
    };
  }
  return null;
}

/**
 * The status confirmations as a question the Save can wait on (MYK9-2805): Edit class holds the
 * chosen status as a draft and asks at Save, just before the write, so a status the secretary
 * changed their mind about is never asked about.
 */
export function useAskStatusConfirmation() {
  const [open, setOpen] = useState(false);
  // Kept after closing so the copy holds steady while the popup fades out.
  const [copy, setCopy] = useState<NonNullable<ReturnType<typeof statusConfirmation>> | null>(null);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);

  const settle = (confirmed: boolean) => {
    resolver.current?.(confirmed);
    resolver.current = null;
    setOpen(false);
  };

  const ask = (question: NonNullable<ReturnType<typeof statusConfirmation>>) =>
    new Promise<boolean>(resolve => {
      resolver.current?.(false);
      resolver.current = resolve;
      setCopy(question);
      setOpen(true);
    });

  const dialog = (
    <ConfirmDialog
      open={open}
      onOpenChange={next => {
        if (!next) settle(false);
      }}
      title={copy?.title ?? ''}
      description={copy?.description}
      confirmLabel={copy?.confirmLabel ?? 'Confirm'}
      cancelLabel={copy?.cancelLabel ?? 'Cancel'}
      destructive={copy?.destructive ?? false}
      onConfirm={() => settle(true)}
    />
  );

  return { ask, dialog };
}

/** The status choices (help text, routine statuses, then Cancelled), for the Actions menu's status submenu. */
export function ClassStatusChoices({
  label,
  onSelect,
}: {
  /** The current status label; that choice is shown ticked and disabled. */
  label: string;
  onSelect: (status: ClassStatusValue) => void;
}) {
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel className="max-w-72 text-xs font-normal text-muted-foreground">
          {STATUS_TIMING_HELP}
        </DropdownMenuLabel>
        {STATUS_OPTIONS.filter(option => option.value !== CLASS_STATUS.CANCELLED).map(option => (
          <DropdownMenuItem
            key={option.value}
            disabled={option.label === label}
            onClick={() => onSelect(option.value)}
          >
            {option.label}
            {option.label === label && <Check className="ml-auto h-4 w-4" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        disabled={label === 'Cancelled'}
        className="text-destructive focus:text-destructive"
        onClick={() => onSelect(CLASS_STATUS.CANCELLED)}
      >
        Cancelled
        {label === 'Cancelled' && <Check className="ml-auto h-4 w-4" />}
      </DropdownMenuItem>
    </>
  );
}

/**
 * The class's status in plain words, read-only; changing it goes through the header's Actions menu.
 * Color only when it means something (MYK9-2968): done green, cancelled red, running ink, the rest
 * grey. No pill: the words carry it.
 */
export function ClassStatusBadge({ lifecycle }: { lifecycle: CockpitLifecycle | null }) {
  const label = lifecycle ? STATUS_LABEL[lifecycle] : 'Status unknown';
  const tone =
    lifecycle === 'complete'
      ? 'text-success'
      : lifecycle === 'in-progress'
        ? 'text-foreground'
        : lifecycle === 'cancelled'
          ? 'text-destructive'
          : 'text-muted-foreground';

  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-semibold', tone)}>
      {lifecycle === 'complete' && <Check aria-hidden="true" className="h-3.5 w-3.5" />}
      {label}
    </span>
  );
}

/**
 * The expected-start editor inside Edit class (MYK9-2805). Its check mark and "Use scheduled time"
 * set the class's draft; nothing is written until Save Changes.
 */
export function ExpectedStartControl({
  effective,
  canRevert,
  canManageShow,
  editing,
  onEditingChange,
  onSet,
  onRevert,
}: {
  /** The time the class is set to start now, draft included, as HH:MM; '' when none. */
  effective: string;
  /** A revised time (saved or in the draft) is in force, so "Use scheduled time" means something. */
  canRevert: boolean;
  canManageShow: boolean;
  /**
   * Controlled by the Expected start field, which opens this editor in place. Without
   * `onEditingChange` (or without `canManageShow`) this renders the read-only value.
   */
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  onSet: (clockTime: string) => void;
  onRevert: () => void;
}) {
  // What is typed in the editor; null follows the time the class has now.
  const [typed, setTyped] = useState<string | null>(null);
  const value = typed ?? effective;
  const setValue = setTyped;

  if (onEditingChange !== undefined && !editing) return null;
  if (!canManageShow && !effective) {
    return (
      <span className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted-foreground">
        <Clock3 className="h-4 w-4" />
        Not set
      </span>
    );
  }
  if (!canManageShow || onEditingChange === undefined) {
    return (
      <span className="group inline-flex min-h-11 items-center gap-1.5 text-left text-sm font-semibold text-foreground">
        <Clock3 className="h-4 w-4 text-muted-foreground" />
        {effective || 'Set expected start'}
      </span>
    );
  }
  const setIsEditing = onEditingChange;

  const unresolved = isUnresolvedClockTime(value);

  const apply = () => {
    if (!value || unresolved) return;
    onSet(value);
    setTyped(null);
    setIsEditing(false);
  };

  return (
    <div className="flex flex-wrap items-start gap-1.5">
      <div className="flex min-w-0 max-w-full flex-wrap items-start gap-1.5">
        <ClockTimeInput
          value={value}
          storage="hhmm"
          onChange={setValue}
          ariaLabel="Revised expected start"
          onSubmit={apply}
          onCancel={() => {
            setTyped(null);
            setIsEditing(false);
          }}
        />
        <div className="flex shrink-0 items-start gap-2" data-testid="clock-time-actions">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={apply}
            disabled={!value || unresolved}
            aria-label="Use this expected start"
            className="h-11 w-11"
          >
            <Check className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => {
              setTyped(null);
              setIsEditing(false);
            }}
            aria-label="Cancel expected start edit"
            className="h-11 w-11"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
      {canRevert && (
        <button
          type="button"
          className="min-h-11 text-xs text-muted-foreground underline-offset-4 hover:underline"
          onClick={() => {
            onRevert();
            setTyped(null);
            setIsEditing(false);
          }}
        >
          Use scheduled time
        </button>
      )}
    </div>
  );
}
