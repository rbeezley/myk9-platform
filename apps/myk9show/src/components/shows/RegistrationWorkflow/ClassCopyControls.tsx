/**
 * MYK9-3092: the two copy buttons under a trial's header, and the result panel that says what
 * was added, what was left out and why, with a one-tap undo. Kept stacked and full-width on a
 * phone: a 44px target, no horizontal scrolling, and the explanation inline where the
 * exhibitor pressed the button.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import type { ClassCopyResult } from './useClassCopy';

interface ClassCopyControlsProps {
  dogName: string;
  /** Null hides "Same as previous trial" (first trial, or nothing held in the previous one). */
  previousTrialName: string | null;
  /** Null hides "Apply to all trials"; otherwise the exact scope, e.g. "Add this class to 3 trials". */
  applyToAllLabel: string | null;
  busy: boolean;
  /** True only on the trial whose action is running, so one progress line is announced. */
  showWorking: boolean;
  /** Why no class may change right now (the cart is still opening); disables both buttons. */
  blockedReason: string | null;
  onCopyPrevious: () => void;
  onApplyToAll: () => void;
  /** The copy this trial started, while it is still on screen. */
  result: ClassCopyResult | null;
  /** MYK9-3430: added classes whose judge is not the one picked. */
  judgeNotes: readonly string[];
  trialName: (trialId: string) => string;
  onUndo: () => void;
  onDismiss: () => void;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 'es'}`;

function summarize(result: ClassCopyResult, dogName: string, trialName: (id: string) => string) {
  const trialIds = [...new Set(result.added.map(a => a.trialId))];
  const parts: string[] = [];
  if (result.added.length > 0) {
    parts.push(
      `Added ${plural(result.added.length, 'class')} for ${dogName} in ${
        trialIds.length === 1
          ? trialName(trialIds[0] ?? '') || '1 trial'
          : `${trialIds.length} trials`
      }.`
    );
  } else {
    parts.push(`Nothing new to add for ${dogName}.`);
  }
  if (result.alreadySelected > 0) {
    parts.push(`${plural(result.alreadySelected, 'class')} already selected, left as they were.`);
  }
  return parts.join(' ');
}

export const ClassCopyControls: React.FC<ClassCopyControlsProps> = ({
  dogName,
  previousTrialName,
  applyToAllLabel,
  busy,
  showWorking,
  blockedReason,
  onCopyPrevious,
  onApplyToAll,
  result,
  judgeNotes,
  trialName,
  onUndo,
  onDismiss,
}) => {
  if (previousTrialName === null && applyToAllLabel === null && !result) return null;
  const disabled = busy || Boolean(blockedReason);
  const skippedByTrial = new Map<string, ClassCopyResult['skipped']>();
  for (const skip of result?.skipped ?? []) {
    skippedByTrial.set(skip.trialId, [...(skippedByTrial.get(skip.trialId) ?? []), skip]);
  }
  const skippedCount = result?.skipped.length ?? 0;

  return (
    <div className="mt-3 space-y-3" data-testid="class-copy-controls">
      {(previousTrialName !== null || applyToAllLabel !== null) && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {previousTrialName !== null && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 w-full sm:min-h-8 sm:w-auto"
              disabled={disabled}
              aria-label={`Same as previous trial: copy ${dogName}'s classes from ${previousTrialName}`}
              onClick={onCopyPrevious}
            >
              Same as previous trial
            </Button>
          )}
          {applyToAllLabel !== null && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 w-full sm:min-h-8 sm:w-auto"
              disabled={disabled}
              aria-label={`Apply to all trials: ${applyToAllLabel} for ${dogName}`}
              onClick={onApplyToAll}
            >
              {applyToAllLabel}
            </Button>
          )}
        </div>
      )}
      {showWorking && (
        <p role="status" className="text-sm text-muted-foreground">
          Working on it. Please stay on this page.
        </p>
      )}
      {blockedReason && <p className="text-xs text-muted-foreground">{blockedReason}</p>}

      {result && (
        <div
          role="status"
          className="rounded-md border border-border bg-muted/40 p-3 text-sm"
          data-testid="class-copy-result"
        >
          <p className="font-medium text-foreground">{summarize(result, dogName, trialName)}</p>
          {judgeNotes.length > 0 && (
            <div className="mt-2 text-foreground">
              <p className="font-medium">Check the judge.</p>
              <ul className="space-y-1">
                {judgeNotes.map(note => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>
          )}
          {skippedCount > 0 && (
            <details className="mt-2" open={skippedCount <= 5}>
              <summary className="cursor-pointer text-muted-foreground">
                {skippedCount} not copied. Here is why.
              </summary>
              <div className="mt-2 space-y-2">
                {[...skippedByTrial].map(([trialId, skips]) => (
                  <div key={trialId}>
                    <p className="text-xs font-medium text-foreground">{trialName(trialId)}</p>
                    <ul className="mt-1 space-y-1 text-muted-foreground">
                      {skips.map(skip => (
                        <li key={`${skip.trialId}-${skip.label}-${skip.kind}`}>
                          <span className="text-foreground">{skip.label}</span>: {skip.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          )}
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            {result.added.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11 w-full sm:min-h-8 sm:w-auto"
                disabled={busy}
                onClick={onUndo}
              >
                Undo
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11 w-full sm:min-h-8 sm:w-auto"
              disabled={busy}
              onClick={onDismiss}
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
