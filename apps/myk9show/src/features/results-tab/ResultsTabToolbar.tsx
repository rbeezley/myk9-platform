import { useMemo } from 'react';
import { Printer } from 'lucide-react';

import { ListFilterBar, type ListFilterField } from '@/components/list-toolkit';
import { Button } from '@/components/ui/button';
import { calculateResultsRowsLeft } from '@/features/show-closeout/fromResultsRows';
import { countClassesForFilter } from '@/features/show-closeout/whatIsLeft';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import type { SyncableTrial } from '@/store/trial-store-types';
import type { ResultsClassRow } from './buildResultsClassRows';
import { RESULTS_STATUS_FILTER_OPTIONS, type ResultsStatusFilterId } from './resultsNextAction';
import type { ResultsTabUrlState, ResultsTabViewState } from './resultsTabRoutes';

interface ResultsTabToolbarProps {
  state: ResultsTabViewState;
  trials: readonly SyncableTrial[];
  /** Every class in the show, so the status counts do not shrink with the other filters. */
  rows: readonly ResultsClassRow[];
  onChange: (next: Partial<ResultsTabUrlState>) => void;
  /** Applies the Needs printing filter (and opens the first match where the detail sits beside the list). */
  onPrintAllReady: () => void;
}

function trialOptionLabel(trial: SyncableTrial): string {
  const day = formatWeekdayMonthDay(trial.trialDate);
  const name = trial.name?.trim() || (trial.trialNumber ? `Trial ${trial.trialNumber}` : 'Trial');
  return [day, name].filter(Boolean).join(' · ');
}

/**
 * Filter bar (search, Trial, status) and the primary Print all ready (a shortcut to the Needs printing filter), on the same
 * list toolkit the Entry Forms tab uses. Density is not offered: the rows are two short lines and
 * the shared control only reshapes the Entry Forms queue.
 */
export function ResultsTabToolbar({
  state,
  trials,
  rows,
  onChange,
  onPrintAllReady,
}: ResultsTabToolbarProps) {
  const left = useMemo(() => calculateResultsRowsLeft(rows), [rows]);
  const countFor = (filter: ResultsStatusFilterId) => countClassesForFilter(left, filter);
  const printCount = countFor('needs-printing');
  const fields: ListFilterField[] = [
    {
      kind: 'options',
      key: 'trial',
      label: 'Trial',
      allLabel: 'All trials',
      value: state.trialId,
      options: trials.map(trial => ({ value: trial.id, label: trialOptionLabel(trial) })),
      onChange: value => onChange({ trialId: value }),
    },
    {
      kind: 'options',
      key: 'status',
      label: 'Show',
      allLabel: 'All classes',
      value: state.status === 'all' ? null : state.status,
      options: RESULTS_STATUS_FILTER_OPTIONS.filter(option => option.id !== 'all').map(option => ({
        value: option.id,
        label: option.label,
        count: countFor(option.id),
      })),
      onChange: value => onChange({ status: (value as ResultsStatusFilterId | null) ?? 'all' }),
    },
  ];
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1 basis-[22rem]">
        <ListFilterBar
          searchValue={state.search}
          onSearchChange={search => onChange({ search })}
          searchPlaceholder="Search class or dog…"
          fields={fields}
        />
      </div>
      <div className="flex flex-none items-center gap-2">
        <Button
          type="button"
          className="min-h-11 gap-2"
          disabled={printCount === 0}
          onClick={onPrintAllReady}
        >
          <Printer className="h-4 w-4" aria-hidden="true" />
          Print all ready
          {printCount > 0 && <span aria-hidden="true">({printCount})</span>}
        </Button>
      </div>
    </div>
  );
}
