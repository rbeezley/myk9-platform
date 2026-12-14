import React, { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useWizardStore } from '@/store/wizardStore';
import { formatFee } from '@/utils/format';
import { ClassFeeBox } from './ClassFeeBox';
import { useClassFeeDraftStore } from './classFeeDraftStore';
import { wizardJuniorHandlerFee } from '@/pages/secretary/ShowCreationWizard/wizardJuniorHandlerFee';
import {
  applyFees,
  classFeeFieldId,
  collectFeeRows,
  countSetAllChanges,
  differingFeesNote,
  feeMapOf,
  juniorFeeConflict,
  parseClassFeeInput,
} from './wizardClassFees';

interface UndoState {
  /** Each class's fee before "Set", so Undo puts back exactly what was there. */
  before: Map<string, number>;
  changed: number;
}

/**
 * "Entry fee per class" on the Classes step (MYK9-3044): one box per class for the whole
 * show, and "Set every class to" with a count of what it will change and an Undo after.
 */
export const ClassFeeGrid: React.FC = () => {
  const { trials, updateTrial, preEntryFee, juniorFee } = useWizardStore(
    useShallow(state => ({
      trials: state.trials,
      updateTrial: state.updateTrial,
      preEntryFee: state.show.preEntryFee,
      juniorFee: wizardJuniorHandlerFee(state.show),
    }))
  );
  const rows = useMemo(() => collectFeeRows(trials), [trials]);
  const [setAllText, setSetAllText] = useState('');
  const [undo, setUndo] = useState<UndoState | null>(null);
  const { invalid, setInvalid, clear } = useClassFeeDraftStore();
  // Unreadable amounts belong to the boxes on screen; leaving the step forgets them.
  useEffect(() => clear, [clear]);

  if (rows.length === 0) return null;

  const showFee = formatFee(preEntryFee);
  const setAll = parseClassFeeInput(setAllText);
  const setAllFee = setAll.kind === 'set' ? setAll.amount : undefined;
  const setAllChanges = setAll.kind === 'error' ? 0 : countSetAllChanges(rows, setAllFee);

  const write = (feeFor: (key: string) => number | undefined) => {
    for (const { id, classes } of applyFees(trials, feeFor)) updateTrial(id, { classes });
  };

  const writeAll = (feeFor: (key: string) => number | undefined) => {
    // A bulk write replaces every box, so nothing typed in one is pending any more.
    clear();
    write(feeFor);
  };

  const setOne = (key: string, fee: number | undefined) => {
    setUndo(null);
    const current = feeMapOf(trials);
    write(k => (k === key ? fee : current.get(k)));
  };

  const applySetAll = () => {
    if (setAll.kind === 'error' || setAllChanges === 0) return;
    setUndo({ before: feeMapOf(trials), changed: setAllChanges });
    writeAll(() => setAllFee);
    setSetAllText('');
  };

  const undoSetAll = () => {
    if (!undo) return;
    writeAll(key => undo.before.get(key));
    setUndo(null);
  };

  const preview =
    setAll.kind === 'error'
      ? null
      : setAllChanges === 0
        ? setAllText.trim() === ''
          ? null
          : 'Every class already has this fee.'
        : setAll.kind === 'blank'
          ? `Set would return ${setAllChanges} of ${rows.length} fees to the show fee.`
          : `Set would change ${setAllChanges} of ${rows.length} fees.`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Entry fee per class</CardTitle>
        <p className="text-sm text-muted-foreground">
          These fees go in the premium and are charged to exhibitors. A blank fee charges the show
          fee ({showFee}). Each class has one fee in every trial.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1 sm:flex-none">
              <ClassFeeBox
                id="class-fee-set-all"
                label="Set every class to"
                text={setAllText}
                placeholder={`Show fee (${showFee})`}
                onTextChange={text => {
                  setSetAllText(text);
                  setUndo(null);
                }}
                error={setAll.kind === 'error' && setAllText.trim() !== '' ? setAll.message : null}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="touch"
              className={setAll.kind === 'error' && setAllText.trim() !== '' ? 'mb-7' : undefined}
              disabled={setAll.kind === 'error' || setAllChanges === 0}
              onClick={applySetAll}
            >
              Set
            </Button>
          </div>
          {preview && <p className="text-sm text-muted-foreground">{preview}</p>}
          {undo && (
            <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
              <span>
                Changed {undo.changed} {undo.changed === 1 ? 'fee' : 'fees'}.
              </span>
              <Button type="button" variant="ghost" size="touch" onClick={undoSetAll}>
                Undo
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((row, index) => (
            <ClassFeeBox
              key={row.key}
              id={classFeeFieldId(index)}
              label={row.className}
              value={row.fee}
              placeholder={`Show fee (${showFee})`}
              onCommit={fee => setOne(row.key, fee)}
              onInvalid={message => setInvalid(row.key, message)}
              error={invalid[row.key] ?? juniorFeeConflict(row.fee, juniorFee)}
              note={differingFeesNote(row)}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
};
