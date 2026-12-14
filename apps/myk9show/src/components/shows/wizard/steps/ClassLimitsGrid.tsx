import { clearLimitRefusals } from './limitRefusals';
import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useWizardStore } from '@/store/wizardStore';
import type { WizardTrialView } from '@/utils/wizardTrialNames';
import { LimitBox } from './LimitBox';
import {
  applyLimits,
  buildLimitGrid,
  classLimitAboveJudgeLimit,
  copyTrialLimits,
  DEFAULT_JUDGE_DAY_CAPACITY,
  countEmptyLimits,
  countTrialLimits,
  fillEmptyLimits,
  judgeDayKey,
  limitClassLabel,
  parseLimitInput,
  type LimitTrial,
} from './wizardLimits';

interface UndoState {
  message: string;
  restore: () => void;
}

/**
 * "Entry limit per class" on the Limits step (MYK9-3043). A class is an element, level and
 * section; each box is the most entries that class takes in that one trial. Trials open one at
 * a time. "Fill empty limits" and "Copy these limits to the other trials" say first how many
 * limits they will change and offer Undo after.
 */
export const ClassLimitsGrid: React.FC<{ trialView: WizardTrialView }> = ({ trialView }) => {
  const { trials, updateTrial, judgeDayLimits } = useWizardStore(
    useShallow(state => ({
      trials: state.trials,
      updateTrial: state.updateTrial,
      judgeDayLimits: state.judgeDayLimits,
    }))
  );
  const [openId, setOpenId] = useState<string | null>(trials[0]?.id ?? null);
  const [fillText, setFillText] = useState('');
  const [undo, setUndo] = useState<UndoState | null>(null);
  const limitTrials: LimitTrial[] = trials;
  const emptyCount = useMemo(() => countEmptyLimits(limitTrials), [limitTrials]);

  const fill = parseLimitInput(fillText);
  const fillError = fill.kind === 'error' && fillText.trim() !== '' ? fill.message : null;

  const writeAll = (changed: Array<{ id: string; classes: LimitTrial['classes'] }>) => {
    clearLimitRefusals(); // a bulk write replaces whatever a refused box was keeping
    for (const { id, classes } of changed) updateTrial(id, { classes });
  };

  /** Writes `changed` and remembers each trial's classes as they were, for Undo. */
  const writeWithUndo = (
    changed: Array<{ id: string; classes: LimitTrial['classes'] }>,
    message: string
  ) => {
    const before = changed.map(({ id }) => ({
      id,
      classes: trials.find(trial => trial.id === id)?.classes ?? [],
    }));
    writeAll(changed);
    setUndo({ message, restore: () => writeAll(before) });
  };

  const applyFill = () => {
    if (fill.kind !== 'set' || emptyCount === 0) return;
    writeWithUndo(
      fillEmptyLimits(limitTrials, fill.value),
      `Set ${emptyCount} empty ${emptyCount === 1 ? 'limit' : 'limits'} to ${fill.value}.`
    );
    setFillText('');
  };

  const setOne = (trialId: string, index: number, limit: number | undefined) => {
    setUndo(null);
    const trial = limitTrials.find(t => t.id === trialId);
    if (!trial) return;
    writeAll(
      applyLimits([trial], (_id, cls, current) => (cls === trial.classes[index] ? limit : current))
    );
  };

  const copyFrom = (trialId: string) => {
    const { changed, count } = copyTrialLimits(limitTrials, trialId);
    if (count === 0) return;
    writeWithUndo(changed, `Changed ${count} ${count === 1 ? 'limit' : 'limits'} in other trials.`);
  };

  if (trials.every(trial => trial.classes.length === 0)) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Entry limit per class</CardTitle>
        <p className="text-sm text-muted-foreground">
          A class is an element, level and section, such as Container Novice A or Interior Advanced.
          Each box is the most entries that one class takes in that trial. Only the classes you
          chose on the Classes step are shown. A full class closes only that class; other classes
          keep taking entries until the judge&apos;s daily limit. When a limit is full, new entries
          follow the show&apos;s waitlist setting.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="class-limit-fill" className="text-sm font-medium">
                Fill empty limits with
              </label>
              <input
                id="class-limit-fill"
                inputMode="numeric"
                autoComplete="off"
                value={fillText}
                placeholder="Entries"
                aria-invalid={fillError ? true : undefined}
                className="h-11 w-32 rounded-md border bg-background px-3 text-right text-sm"
                onChange={event => {
                  if (!/^\d{0,6}$/.test(event.target.value)) return;
                  setFillText(event.target.value);
                  setUndo(null);
                }}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="touch"
              disabled={fill.kind !== 'set' || emptyCount === 0}
              onClick={applyFill}
            >
              Fill
            </Button>
          </div>
          {fillError && <p className="text-sm text-destructive">{fillError}</p>}
          {fill.kind === 'set' && (
            <p className="text-sm text-muted-foreground">
              {emptyCount === 0
                ? 'Every class already has a limit.'
                : `Fill would set ${emptyCount} empty ${emptyCount === 1 ? 'limit' : 'limits'} to ${fill.value}. Existing limits stay.`}
            </p>
          )}
          {undo && (
            <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
              <span>{undo.message}</span>
              <Button
                type="button"
                variant="ghost"
                size="touch"
                onClick={() => {
                  undo.restore();
                  setUndo(null);
                }}
              >
                Undo
              </Button>
            </div>
          )}
        </div>

        {trials.map(trial => {
          const name = trialView.effectiveNamesByTrialId.get(trial.id) ?? 'Trial';
          const counts = countTrialLimits(trial);
          const open = openId === trial.id;
          const grid = buildLimitGrid(trial);
          const copyChanges = copyTrialLimits(limitTrials, trial.id).count;
          return (
            <section key={trial.id} className="rounded-lg border">
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-2 p-3 text-left"
                aria-expanded={open}
                aria-controls={`limits-${trial.id}`}
                onClick={() => setOpenId(open ? null : trial.id)}
              >
                <span className="font-medium">
                  {name}
                  {trial.trialDate && (
                    <span className="ml-2 text-sm font-normal text-muted-foreground">
                      {format(parseISO(trial.trialDate), 'EEE MMM d')}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-1 text-sm text-muted-foreground">
                  {counts.total === 0
                    ? 'No classes'
                    : counts.set === 0
                      ? 'None set'
                      : `${counts.set} of ${counts.total} set`}
                  {open ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </span>
              </button>
              {open && (
                <div id={`limits-${trial.id}`} className="space-y-4 border-t p-3">
                  {grid.rows.map(row => (
                    <div key={row.element} className="space-y-1">
                      <p className="text-sm font-medium">{row.element}</p>
                      <div className="flex flex-wrap gap-3">
                        {row.cells.map(cell => {
                          if (!cell) return null;
                          const cls = trial.classes[cell.index]!;
                          const ownJudgeLimit =
                            cls.judgeId && trial.trialDate
                              ? judgeDayLimits?.[judgeDayKey(cls.judgeId, trial.trialDate)]
                              : undefined;
                          // A judge day with no limit still has the default capacity.
                          const judgeLimit =
                            cls.judgeId && trial.trialDate
                              ? (ownJudgeLimit ?? DEFAULT_JUDGE_DAY_CAPACITY)
                              : undefined;
                          return (
                            <div key={cell.column} className="flex flex-col gap-1">
                              <span className="text-xs text-muted-foreground">
                                {grid.columns.length > 1 || cell.column !== 'Class'
                                  ? cell.column
                                  : 'Entries'}
                              </span>
                              <LimitBox
                                id={`class-limit-${trial.id}-${cell.index}`}
                                ariaLabel={`Entry limit for ${limitClassLabel(cls)}, ${name}`}
                                value={cell.limit}
                                onCommit={limit => setOne(trial.id, cell.index, limit)}
                                warning={
                                  classLimitAboveJudgeLimit(cell.limit, judgeLimit)
                                    ? `The judge's daily ${ownJudgeLimit === undefined ? 'default' : 'limit'} of ${judgeLimit} will fill first. You can keep ${cell.limit}.`
                                    : null
                                }
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  {trials.length > 1 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="touch"
                      disabled={copyChanges === 0}
                      onClick={() => copyFrom(trial.id)}
                    >
                      Copy these limits to the other trials
                    </Button>
                  )}
                  {trials.length > 1 && (
                    <p className="text-sm text-muted-foreground">
                      {copyChanges === 0
                        ? 'The other trials already match these limits.'
                        : `Copying would change ${copyChanges} ${copyChanges === 1 ? 'limit' : 'limits'} in the other trials, matching classes by element, level and section.`}
                    </p>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </CardContent>
    </Card>
  );
};
