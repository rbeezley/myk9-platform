import { useEffect, useState } from 'react';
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
import { formatMsAsMSSCC } from '@/lib/format/searchTime';
import { useReportDraft } from '../hooks/useReportDraft';

interface EntryPanelProps {
  entry: ScoringEntry;
  settings: SessionSettings;
  onSave: (result: PaperResult, timeDigits: string, faults: number, reason?: string) => void;
  onSaveAndNext: (result: PaperResult, timeDigits: string, faults: number, reason?: string) => void;
  /** Resolves false when the clear failed, so the panel keeps showing the saved score. */
  onClearResult?: (() => void | Promise<boolean>) | undefined;
  onClose: () => void;
  /** Told which stored score this form loaded, once, as it opens. */
  onFormOpen?: ((entryId: string, stamp: string | undefined, pulled?: number) => void) | undefined;
  /** Told when this form is closed or replaced. */
  onFormClose?: (() => void) | undefined;
  /** Told the dog while the form holds something not saved, else null (MYK9-3833). */
  onDraftChange?: ((entry: ScoringEntry | null) => void) | undefined;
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

const RESULT_TO_PAPER_RESULT: Record<string, PaperResult> = {
  Qualified: 'Q',
  'Not Qualified': 'NQ',
  Absent: 'ABS',
  Excused: 'EX',
  Disqualified: 'DQ',
  Withdrawn: 'EX',
};

function secondsToTimeValue(milliseconds: number | undefined): string {
  if (!milliseconds || milliseconds <= 0) return '';
  return formatMsAsMSSCC(milliseconds);
}

function initialResultForEntry(entry: ScoringEntry, settings: SessionSettings): PaperResult | null {
  const savedResult = entry.result?.qualification
    ? RESULT_TO_PAPER_RESULT[entry.result.qualification]
    : undefined;
  if (savedResult) return savedResult;
  return settings.preFill === 'none' ? null : settings.preFill;
}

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

interface FormValues {
  result: PaperResult | null;
  time: string;
  faults: number;
  reason: string;
}

function formValues(entry: ScoringEntry, settings: SessionSettings): FormValues {
  return {
    result: initialResultForEntry(entry, settings),
    time: secondsToTimeValue(entry.result?.time),
    faults: entry.result?.faults ?? 0,
    reason: entry.result?.reason ?? '',
  };
}

/** `0:42.31` and the typed `4231` are one time. */
const timeKey = (time: string) => time.replace(/\D/g, '').replace(/^0+/, '');

function sameValues(a: FormValues, b: FormValues): boolean {
  return (
    a.result === b.result &&
    timeKey(a.time) === timeKey(b.time) &&
    a.faults === b.faults &&
    a.reason === b.reason
  );
}

export function EntryPanel({
  entry,
  settings,
  onSave,
  onSaveAndNext,
  onClearResult,
  onClose,
  onFormOpen,
  onFormClose,
  onDraftChange,
  hasNext = true,
  isSaving,
  timeRule,
  sportType,
}: EntryPanelProps) {
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
  const [selectedResult, setSelectedResult] = useState<PaperResult | null>(() =>
    initialResultForEntry(entry, settings)
  );
  const [timeDigits, setTimeDigits] = useState(() => secondsToTimeValue(entry.result?.time));
  const [faults, setFaults] = useState(() => entry.result?.faults ?? 0);
  const [reason, setReason] = useState(() => entry.result?.reason ?? '');

  // The parent remounts this panel per dog; a later reload must not move the loaded stamp.
  const [opened] = useState(() => entry);
  const [loaded] = useState(() => formValues(entry, settings));
  useEffect(
    () => onFormOpen?.(opened.entryId, opened.scoreStamp, opened.pullLevel),
    [onFormOpen, opened.entryId, opened.scoreStamp, opened.pullLevel]
  );

  useEffect(() => () => onFormClose?.(), [onFormClose]);

  // Typed over what the form loaded, and not what is stored now: another device's score under
  // an untouched form is not a draft, and neither is what Save just stored (MYK9-3833).
  const typed = { result: selectedResult, time: timeDigits, faults, reason };
  useReportDraft(
    entry,
    !sameValues(typed, loaded) && !sameValues(typed, formValues(entry, settings)),
    onDraftChange
  );

  const handleResultClick = (result: PaperResult) => {
    if (result !== selectedResult) setReason('');
    setSelectedResult(result);
    if (shouldAutoSave(result, settings)) {
      onSave(result, '', 0);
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
    (!needsReason || reason.trim().length > 0) && !timeUnreadable && !timeProblem && !faultProblem;
  const normalizedReason = needsReason ? reason.trim() : undefined;
  const canClearResult = !!onClearResult && (entry.isScored || entry.result);

  const handleClearResult = async () => {
    setIsClearConfirmOpen(false);
    if ((await onClearResult?.()) === false) return;
    setSelectedResult(settings.preFill === 'none' ? null : settings.preFill);
    setTimeDigits('');
    setFaults(0);
    setReason('');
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
            onChange={setTimeDigits}
            onCancel={() => setTimeDigits('')}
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
              onClick={() => setFaults(f => Math.max(0, f - 1))}
              disabled={faults === 0}
            >
              −
            </Button>
            <span className="w-8 text-center font-semibold text-lg">{faults}</span>
            <Button variant="outline" size="icon" onClick={() => setFaults(f => f + 1)}>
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
            onChange={event => setReason(event.target.value)}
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
            onChange={event => setReason(event.target.value)}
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
            onClick={() => onSave(selectedResult!, timeToSave, faults, normalizedReason)}
            disabled={isSaving || !canSave}
          >
            {isSaving && !hasNext ? 'Saving...' : 'Save'}
          </Button>
          {hasNext && (
            <Button
              className="flex-1"
              onClick={() => onSaveAndNext(selectedResult!, timeToSave, faults, normalizedReason)}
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
