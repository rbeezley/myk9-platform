import { useState } from 'react';
import { qualifiedFaultProblem } from '@myk9/scoring-ui';
import { ConfirmDialog } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { cn } from '@/lib/utils';
import { DurationInput, disqualifyHelpText, type ScoresheetSportType } from '@myk9/scoring-ui';
import { isUnresolvedDuration } from '@myk9/core';
import type { ScoringEntry } from '../types';
import {
  getReasonOptions,
  deskQualifiedTimeProblem,
  resultRequiresReason,
  type DeskTimeRule,
  type PaperResult,
  type SessionSettings,
} from '../paper-scoring-types';
import { useScoreForm } from '../hooks/useScoreForm';

interface EntryPanelProps {
  entry: ScoringEntry;
  settings: SessionSettings;
  onSave: (result: PaperResult, timeDigits: string, faults: number, reason?: string) => void;
  onSaveAndNext: (result: PaperResult, timeDigits: string, faults: number, reason?: string) => void;
  /** Resolves false when the clear failed, so the panel keeps showing the saved score. */
  onClearResult?: (() => void | Promise<boolean>) | undefined;
  onClose: () => void;
  /** False when no other dog is left to score, so Save & Next would do nothing. Defaults to true. */
  hasNext?: boolean | undefined;
  isSaving: boolean;
  /** The class's time rule; a Q that breaks it cannot be saved. Omit when unknown. */
  timeRule?: DeskTimeRule | undefined;
  /** Registry of the class, for the DQ help text. Omit when unknown. */
  sportType?: ScoresheetSportType | null | undefined;
}

const RESULT_BUTTONS: { code: PaperResult; label: string; description: string }[] = [
  { code: 'Q', label: 'Q', description: 'Qualified' },
  { code: 'NQ', label: 'NQ', description: 'Not Qualified' },
  { code: 'ABS', label: 'ABS', description: 'Absent' },
  { code: 'EX', label: 'EX', description: 'Excused' },
  { code: 'DQ', label: 'DQ', description: 'Disqualified' },
];

/** True when selecting this result should immediately auto-save (no time needed) */
function shouldAutoSave(result: PaperResult, settings: SessionSettings): boolean {
  return result === 'ABS' && settings.timeRecordMode === 'q-only' && settings.preFill === 'none';
}

/** True when the time field should be shown given a selected result */
function showTimeField(result: PaperResult | null, settings: SessionSettings): boolean {
  if (result === null) return false;
  if (result === 'Q') return true;
  return settings.timeRecordMode === 'all-runs';
}

export function EntryPanel({
  entry,
  settings,
  onSave,
  onSaveAndNext,
  onClearResult,
  onClose,
  hasNext = true,
  isSaving,
  timeRule,
  sportType,
}: EntryPanelProps) {
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
  const form = useScoreForm(entry, settings);
  const { result: selectedResult, timeDigits, faults, reason } = form;

  const save = (
    send: EntryPanelProps['onSave'],
    result: PaperResult,
    time: string,
    faultCount: number,
    why?: string
  ) => {
    form.markSubmitted(result, time, faultCount, why);
    send(result, time, faultCount, why);
  };

  const handleResultClick = (result: PaperResult) => {
    form.set(result === selectedResult ? { result } : { result, reason: '' });
    if (shouldAutoSave(result, settings) && !form.conflict) {
      save(onSave, result, '', 0);
    }
  };

  const isPreFilled = (result: PaperResult) =>
    settings.preFill !== 'none' && result === settings.preFill;

  const showSaveButtons = selectedResult !== null;

  const displayTimeField = showTimeField(selectedResult, settings);
  const reasonOptions = getReasonOptions(selectedResult);
  const needsReason = resultRequiresReason(selectedResult);
  const timeProblem = deskQualifiedTimeProblem(selectedResult, timeDigits, timeRule);
  const faultProblem =
    selectedResult === 'Q' ? qualifiedFaultProblem(faults, timeRule?.faultLimit) : null;
  // A time that is not readable yet is never saved as some other time (MYK9-1503).
  const timeUnresolved = isUnresolvedDuration(timeDigits, 'search');
  const timeUnreadable = displayTimeField && timeUnresolved;
  // Unreadable text in a field that is now hidden (the result changed to NQ) is
  // dropped, never saved as 0.
  const timeToSave = timeUnresolved && !displayTimeField ? '' : timeDigits;
  const canSave =
    !form.conflict &&
    (!needsReason || reason.trim().length > 0) &&
    !timeUnreadable &&
    !timeProblem &&
    !faultProblem;
  const normalizedReason = needsReason ? reason.trim() : undefined;
  const canClearResult = !!onClearResult && (entry.isScored || entry.result);

  const handleClearResult = async () => {
    setIsClearConfirmOpen(false);
    form.markSubmitted(null);
    if ((await onClearResult?.()) === false) return;
    form.set({
      result: settings.preFill === 'none' ? null : settings.preFill,
      timeDigits: '',
      faults: 0,
      reason: '',
    });
  };

  return (
    <div className="flex flex-col gap-4 p-4 h-full">
      {/* Dog info */}
      <div className="flex items-center gap-3">
        <ArmbandBadge armband={entry.armband} />
        <div>
          <div className="font-semibold">{entry.callName}</div>
          <div className="text-sm text-muted-foreground">{entry.handler}</div>
        </div>
      </div>

      {form.conflict ? (
        <div role="alert" className="space-y-2 rounded-lg border-2 border-warning p-3 text-sm">
          <p className="font-medium">
            This dog&apos;s score changed on another device while you were typing.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={form.takeSaved}>
              Show the newer score
            </Button>
            <Button size="sm" variant="outline" onClick={form.keepTyped}>
              Keep what I typed
            </Button>
          </div>
        </div>
      ) : (
        form.reloadedNotice && (
          <p role="status" className="text-sm text-warning">
            This dog&apos;s score changed on another device. Showing the newer score.
          </p>
        )
      )}

      <div className="space-y-1">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
          Result
        </div>
        {/* Q, the common result, gets its own full-width row; the other four sit in
            a 2x2 grid below it, so time, faults and Save stay on screen. */}
        <div className="grid auto-rows-fr grid-cols-2 gap-2">
          {RESULT_BUTTONS.map(({ code, label, description }) => {
            const isSelected = selectedResult === code;
            const isPrefilled = isPreFilled(code);
            return (
              <button
                key={code}
                aria-label={label}
                onClick={() => handleResultClick(code)}
                data-selected={isSelected ? 'true' : undefined}
                data-prefilled={isPrefilled ? 'true' : undefined}
                className={cn(
                  'flex flex-col items-start justify-center px-3 py-2 rounded-lg border-2 text-left transition-colors font-semibold',
                  code === 'Q' && 'col-span-2 flex-row items-center justify-center gap-3',
                  isSelected && !isPrefilled && 'border-primary bg-primary text-primary-foreground',
                  isPrefilled && 'border-dashed border-primary bg-primary/10',
                  !isSelected && !isPrefilled && 'border-border hover:bg-accent'
                )}
              >
                <span className="text-base leading-tight">{label}</span>
                {/* Full-strength text when selected: opacity-80 over bg-primary measured 4.33:1 (axe, MYK9-1503). */}
                <span
                  data-testid="result-sublabel"
                  className={cn(
                    'text-xs font-normal',
                    !(isSelected && !isPrefilled) && 'opacity-80'
                  )}
                >
                  {description}
                </span>
                {isPrefilled && (
                  <span className="text-xs font-normal text-muted-foreground">
                    pre-filled · click to confirm
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {displayTimeField && (
        <div className="space-y-1">
          <label
            className="text-xs font-semibold text-muted-foreground uppercase tracking-wide"
            htmlFor="time-input"
          >
            Search Time
            {selectedResult !== 'Q' && (
              <span className="ml-1 text-muted-foreground normal-case">(optional)</span>
            )}
          </label>
          <DurationInput
            kind="search"
            id="time-input"
            value={timeDigits}
            onChange={value => form.set({ timeDigits: value })}
            onCancel={() => form.set({ timeDigits: '' })}
            autoFocus
            describedBy={timeProblem ? 'time-input-problem' : undefined}
            className={cn(
              'h-12 text-xl text-center font-mono rounded-lg border-2 focus:border-primary',
              timeProblem && 'border-warning focus:border-warning'
            )}
          />
          {timeProblem && (
            <p id="time-input-problem" role="alert" className="text-sm text-warning">
              {timeProblem}
            </p>
          )}
        </div>
      )}

      {selectedResult === 'Q' && (
        <div className="space-y-1">
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
            Faults <span className="normal-case text-muted-foreground">(optional)</span>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              onClick={() => form.set({ faults: Math.max(0, faults - 1) })}
              disabled={faults === 0}
            >
              −
            </Button>
            <span className="w-8 text-center font-semibold text-lg">{faults}</span>
            <Button variant="outline" size="icon" onClick={() => form.set({ faults: faults + 1 })}>
              +
            </Button>
          </div>
          {faultProblem && (
            <p role="alert" className="text-sm text-warning">
              {faultProblem}
            </p>
          )}
        </div>
      )}

      {selectedResult === 'DQ' && (
        <div className="space-y-1">
          <label
            className="text-xs font-semibold text-muted-foreground uppercase tracking-wide"
            htmlFor="dq-reason"
          >
            Disqualification reason (required)
          </label>
          <p className="text-sm text-muted-foreground" data-testid="dq-help">
            {disqualifyHelpText(sportType ?? undefined)}
          </p>
          <input
            id="dq-reason"
            type="text"
            value={reason}
            onChange={event => form.set({ reason: event.target.value })}
            maxLength={500}
            placeholder="Briefly describe what happened"
            className="h-11 w-full rounded-lg border-2 border-border bg-background px-3 text-sm font-medium focus:border-primary focus:outline-none"
          />
        </div>
      )}

      {needsReason && selectedResult !== 'DQ' && (
        <div className="space-y-1">
          <label
            className="text-xs font-semibold text-muted-foreground uppercase tracking-wide"
            htmlFor="reason-select"
          >
            Reason
          </label>
          <select
            id="reason-select"
            value={reason}
            onChange={event => form.set({ reason: event.target.value })}
            className="h-11 w-full rounded-lg border-2 border-border bg-background px-3 text-sm font-medium focus:border-primary focus:outline-none"
          >
            <option value="">Select reason...</option>
            {reasonOptions.map(option => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>
      )}

      {showSaveButtons && (
        <div className="flex gap-2 mt-auto pt-2">
          <Button
            variant={hasNext ? 'secondary' : 'default'}
            className="flex-1"
            onClick={() => save(onSave, selectedResult!, timeToSave, faults, normalizedReason)}
            disabled={isSaving || !canSave}
          >
            {isSaving && !hasNext ? 'Saving...' : 'Save'}
          </Button>
          {hasNext && (
            <Button
              className="flex-1"
              onClick={() =>
                save(onSaveAndNext, selectedResult!, timeToSave, faults, normalizedReason)
              }
              disabled={isSaving || !canSave}
            >
              {isSaving ? 'Saving...' : 'Save & Next'}
            </Button>
          )}
        </div>
      )}

      {canClearResult && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setIsClearConfirmOpen(true)}
          disabled={isSaving}
          className="border-destructive/40 text-destructive hover:bg-destructive/10"
        >
          Clear result
        </Button>
      )}

      <Button variant="ghost" size="sm" onClick={onClose} className="text-muted-foreground">
        Cancel
      </Button>

      <ConfirmDialog
        open={isClearConfirmOpen}
        onOpenChange={setIsClearConfirmOpen}
        title={`Clear the saved result for ${entry.callName}?`}
        description="This removes the saved result, time and faults so the dog can be scored again."
        confirmLabel="Clear result"
        cancelLabel="Keep result"
        destructive
        onConfirm={handleClearResult}
      />
    </div>
  );
}
