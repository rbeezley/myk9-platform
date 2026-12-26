/**
 * ScoreConfirmationDialog -- the read-back every sport's Save opens (MYK9-1501).
 *
 * INTENT: this is the read-back the judge copies onto the paper scoresheet, so
 * it must not be removed, skipped or auto-dismissed. It is deliberate and is not
 * the "Are you sure?" popup docs/INTENT.md warns against: it shows the whole
 * score (result in words, every time, faults, any reason) for the judge to
 * check against the sheet, then Confirm & Submit.
 *
 * The steward shows it to the judge at arm's length, so the armband, dog name
 * and each row are large (MYK9-1724), the reason too, right under the result
 * (MYK9-2008).
 *
 * One component so every sport reads back the same words, the same reasons and
 * the same layout, and the longest case (a DQ with a reason, or a multi-area
 * class) still fits a 375 x 667 phone.
 *
 * Modal (MYK9-3598): focus starts on the read-back itself, so a second Enter
 * cannot submit, and stays inside; the page behind is inert. Cancel or Escape
 * returns it to Save (neither while sending); a press outside does nothing.
 *
 * A double tap on Save never reaches Confirm (MYK9-3617, useRepeatTapGuard), nor
 * Cancel, which can sit on Save's spot when the buttons stack (MYK9-3612).
 */

import React, { useId, useRef, type ReactNode } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { Button, Card, cn } from '@myk9/ui';
import { resultLabel } from '../utils/resultLabel';
import { useInertBackground } from './useInertBackground';
import { useRepeatTapGuard } from './useRepeatTapGuard';

export interface ConfirmationRow {
  label: string;
  value: ReactNode;
  mono?: boolean;
  className?: string;
}

/**
 * Time rows for the read-back: one per area plus the total when the class has
 * several areas, a single row otherwise.
 */
export function timeRows(
  areas: { areaName: string; time: string }[],
  totalTime: string,
  singleLabel = 'Time'
): ConfirmationRow[] {
  if (areas.length < 2) return [{ label: singleLabel, value: totalTime, mono: true }];
  return [
    ...areas.map(a => ({ label: a.areaName, value: a.time || '--', mono: true })),
    { label: 'Total time', value: totalTime, mono: true },
  ];
}

const RESULT_CLASS: Record<string, string> = {
  Q: 'text-primary',
  NQ: 'text-red-600',
  ABS: 'text-purple-600',
  EX: 'text-red-700',
  DQ: 'font-bold text-zinc-900 dark:text-zinc-100',
};

export interface ScoreConfirmationDialogProps {
  subtitle: string;
  armband: number | string;
  dogName: string;
  handlerName: string;
  /** Result code (Q, NQ, ABS, EX, DQ) or a placement; shown in words. */
  result: string | null | undefined;
  /** Times, faults and points, in the order the judge writes them down. */
  rows: ConfirmationRow[];
  /** The NQ, Excused or DQ reason; shown whenever one was recorded for those results. */
  reason?: string | undefined;
  /** Extra read-back below the rows (Nationals' area breakdown). */
  children?: ReactNode;
  isSubmitting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ScoreConfirmationDialog: React.FC<ScoreConfirmationDialogProps> = ({
  subtitle,
  armband,
  dogName,
  handlerName,
  result,
  rows,
  reason,
  children,
  isSubmitting,
  onCancel,
  onConfirm,
}) => {
  const popupRef = useRef<HTMLDivElement>(null);
  const readBackId = useId();
  const sealBackground = useInertBackground();
  const confirm = useRepeatTapGuard(onConfirm);
  const cancel = useRepeatTapGuard(onCancel);
  const showReason =
    (result === 'NQ' || result === 'EX' || result === 'DQ') && Boolean(reason?.trim());
  // The reason sits right under the result, as large as it, so the judge reads
  // "Not Qualified, Max Time" as one line of the sheet (MYK9-2008).
  const allRows: ConfirmationRow[] = [
    { label: 'Result', value: resultLabel(result) },
    ...(showReason
      ? [
          {
            label: `${resultLabel(result)} Reason`,
            value: reason?.trim(),
            className: cn(result && RESULT_CLASS[result]),
          },
        ]
      : []),
    ...rows,
  ];

  return (
    <Dialog.Root
      open
      disablePointerDismissal
      onOpenChange={open => {
        // A send already under way cannot be called back.
        if (!open && !isSubmitting) onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
        <Dialog.Viewport
          ref={sealBackground}
          className="fixed inset-0 z-50 flex items-center justify-center p-3"
          data-testid="confirmation-dialog"
        >
          <Dialog.Popup
            ref={popupRef}
            initialFocus={popupRef}
            aria-modal="true"
            aria-describedby={readBackId}
            render={<Card />}
            className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md space-y-3 overflow-y-auto p-4 animate-in fade-in zoom-in-95"
          >
            <div id={readBackId} className="space-y-3">
              <div>
                <Dialog.Title className="text-xl font-semibold">Score Confirmation</Dialog.Title>
                <p className="text-sm text-muted-foreground">{subtitle}</p>
              </div>

              {/* A long name drops below the armband at full width instead of being cut. */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted/50 p-2">
                <div className="flex h-14 min-w-14 flex-shrink-0 items-center justify-center rounded-lg bg-primary px-2 shadow-sm">
                  <span
                    className="text-3xl font-bold tabular-nums text-primary-foreground"
                    data-testid="confirmation-armband"
                  >
                    {armband}
                  </span>
                </div>
                <div className="min-w-0 max-w-full">
                  <div
                    className="break-words text-2xl font-semibold leading-tight"
                    data-testid="confirmation-dog-name"
                  >
                    {dogName}
                  </div>
                  <div className="break-words text-xs text-muted-foreground">
                    Handler: {handlerName}
                  </div>
                </div>
              </div>

              <div>
                {allRows.map((row, i) => (
                  <div
                    key={`${row.label}-${i}`}
                    className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border py-2 sm:flex-nowrap"
                  >
                    <span className="min-w-0 break-words text-lg text-muted-foreground sm:shrink-0">
                      {row.label}
                    </span>
                    <span
                      className={cn(
                        // Phones: too wide to sit beside its label: takes its own line (MYK9-3612).
                        'ml-auto min-w-0 max-w-full break-words text-right text-2xl font-semibold',
                        row.mono && 'font-mono',
                        row.label === 'Result' && result && RESULT_CLASS[result],
                        row.className
                      )}
                    >
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>

              {children}
            </div>

            {/* Side by side when both labels fit, a full row each when not (MYK9-3612). */}
            <div className="flex flex-wrap gap-3 pt-1">
              <Button
                variant="outline"
                className="h-auto min-h-12 flex-1"
                onClick={cancel}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                className="h-auto min-h-12 flex-1"
                onClick={confirm}
                disabled={isSubmitting}
                data-testid="confirm-submit-btn"
              >
                {isSubmitting ? 'Submitting...' : 'Confirm & Submit'}
              </Button>
            </div>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
