import { useEffect, useId, useRef, useState } from 'react';
import { TO_BE_ANNOUNCED_LABEL } from '@/lib/format/fallbackLabels';
import { Check, Pencil, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { formatClockTime24, isUnresolvedClockTime, parseStoredClockTime } from '@myk9/core';
import { ClockTimeInput } from '@myk9/scoring-ui';
import { Button } from '@/components/ui/button';
import { replicatedClassesTable } from '@/services/replication';
import { classKeys } from '@/hooks/queries/useClassesDatabase';
import { notifications } from '@/lib/notifications';
import { cn } from '@/lib/utils';
import { formatStartTime } from './schedule-timeline.utils';
import type { LevelDetail } from './schedule-timeline.types';

interface ClassStartTimeEditorProps {
  classId: string;
  /** Raw start_time value for this class (time-only or ISO), as stored/read via the replicated classes table. */
  startTime: string | null;
  showId: string;
  trialId: string;
  judgeId?: string | null | undefined;
  judgeName?: string | null | undefined;
  /** Every level in the trial, used to prevent double-booking one judge. */
  trialLevels?: readonly Pick<
    LevelDetail,
    'classId' | 'className' | 'startTime' | 'judgeId' | 'judgeName'
  >[];
  /** Shown before the time when an element aggregates more than one level (e.g. "Novice"). */
  label?: string | undefined;
  className?: string | undefined;
}

/** Converts a stored start_time value ("09:00:00", "9:00 AM", ISO timestamp) to the editor's "HH:MM" draft. */
function toTimeInputValue(startTime: string | null): string {
  if (!startTime) return '';
  const minutes = parseStoredClockTime(startTime);
  if (minutes !== null) return formatClockTime24(minutes);
  if (startTime.includes('T')) {
    const d = new Date(startTime);
    if (!isNaN(d.getTime())) return d.toTimeString().slice(0, 5);
  }
  return '';
}

/**
 * Inline start-time editor for a single class, used on manager schedule views.
 *
 * Renders as plain text with a pencil affordance when idle; switches to an
 * `<input type="time">` with explicit Save/Cancel on click. Writes through
 * `replicatedClassesTable` (IndexedDB-first, offline-safe) so the value stays
 * consistent with every other class/trial/show-day surface that reads class
 * start times.
 */
export function ClassStartTimeEditor({
  classId,
  startTime,
  showId,
  trialId,
  judgeId,
  judgeName,
  trialLevels = [],
  label,
  className,
}: ClassStartTimeEditorProps) {
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [savedStartTime, setSavedStartTime] = useState(startTime);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [localSave, setLocalSave] = useState<string | null>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const inputId = useId();

  useEffect(() => {
    setSavedStartTime(startTime);
  }, [startTime]);

  useEffect(() => {
    if (!localSave) return;
    if (document.activeElement === document.body)
      editButton.current?.focus({ preventScroll: true });
    const timer = window.setTimeout(() => setLocalSave(null), 2500);
    return () => window.clearTimeout(timer);
  }, [localSave]);

  useEffect(() => {
    if (error && !isSaving && document.activeElement === document.body) {
      saveButton.current?.focus({ preventScroll: true });
    }
  }, [error, isSaving]);

  const displayTime = formatStartTime(savedStartTime) ?? TO_BE_ANNOUNCED_LABEL;

  function openEditor() {
    setLocalSave(null);
    setDraft(toTimeInputValue(savedStartTime));
    setError(null);
    setIsEditing(true);
  }

  function cancelEditing() {
    setIsEditing(false);
    setError(null);
  }

  async function save() {
    if (draft === '' || isUnresolvedClockTime(draft)) {
      setError('Enter a valid time, like 9:00 AM.');
      return;
    }

    const conflict = judgeId
      ? trialLevels.find(
          level =>
            level.classId !== classId &&
            level.judgeId === judgeId &&
            toTimeInputValue(level.startTime) === draft
        )
      : undefined;
    if (conflict) {
      const formattedTime = formatStartTime(`${draft}:00`) ?? draft;
      setError(
        `${judgeName ?? conflict.judgeName ?? 'This judge'} is already assigned to ${conflict.className} at ${formattedTime}. Choose another time.`
      );
      return;
    }
    setIsSaving(true);
    setError(null);
    const nextStartTime = `${draft}:00`;
    try {
      await replicatedClassesTable.updateClass(classId, { startTime: nextStartTime });
      setSavedStartTime(nextStartTime);
      setLocalSave(nextStartTime);
      setIsEditing(false);
      notifications.success(`Start time set to ${formatStartTime(nextStartTime)} on this device`);
      queryClient.invalidateQueries({ queryKey: ['shows', showId, 'schedule-timeline'] });
      queryClient.invalidateQueries({ queryKey: classKeys.detail(classId) });
      queryClient.invalidateQueries({ queryKey: classKeys.byTrial(trialId) });
      queryClient.invalidateQueries({ queryKey: classKeys.lists() });
    } catch (err) {
      console.error('[ClassStartTimeEditor] failed to save start time', err);
      setError("Couldn't save that time. Try again.");
    } finally {
      setIsSaving(false);
    }
  }

  if (isEditing) {
    return (
      <div className={cn('flex flex-wrap items-center gap-1.5 py-0.5', className)}>
        {label && <span className="text-xs text-muted-foreground">{label}</span>}
        <div className="flex min-w-0 max-w-full flex-wrap items-start gap-1.5">
          <ClockTimeInput
            id={inputId}
            value={draft}
            storage="hhmm"
            onChange={value => {
              setDraft(value);
              setError(null);
            }}
            onSubmit={() => void save()}
            onCancel={cancelEditing}
            autoFocus
            disabled={isSaving}
            ariaLabel={label ? `Start time for ${label}` : 'Start time'}
            invalid={!!error}
            describedBy={error ? `${inputId}-error` : undefined}
          />
          <div className="flex shrink-0 items-start gap-2" data-testid="clock-time-actions">
            <Button
              type="button"
              size="icon-lg"
              variant="ghost"
              className="shrink-0"
              onClick={() => void save()}
              disabled={isSaving}
              ref={saveButton}
              aria-label="Save start time"
            >
              <Check className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="icon-lg"
              variant="ghost"
              className="shrink-0"
              onClick={cancelEditing}
              disabled={isSaving}
              aria-label="Cancel editing start time"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
        {isSaving && (
          <span role="status" className="text-xs text-muted-foreground">
            Saving…
          </span>
        )}
        {error && (
          <span id={`${inputId}-error`} role="alert" className="w-full text-xs text-destructive">
            {error}
          </span>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      ref={editButton}
      onClick={openEditor}
      className={cn(
        'flex min-h-[2.75rem] items-center gap-1 rounded-sm px-1 text-xs text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
      aria-label={label ? `Edit start time for ${label}` : 'Edit start time'}
    >
      {label && <span>{label}:</span>}
      <span>{displayTime}</span>
      {localSave && localSave === savedStartTime ? (
        <span
          role="status"
          className="inline-flex items-center gap-1 motion-safe:animate-in motion-safe:fade-in-50 motion-safe:duration-state"
        >
          <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
          Saved on this device
        </span>
      ) : (
        <Pencil className="h-3 w-3 shrink-0" aria-hidden="true" />
      )}
    </button>
  );
}
