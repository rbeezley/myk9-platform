import { ChevronDown } from 'lucide-react';

import { FinancialSummary } from '@/components/secretary/FinancialSummary';
import { Button } from '@/components/ui/button';
import { formatTrialOptionLabel } from './trialOptionLabel';

interface TrialFinancialsCardProps {
  /** The Reports page's trial pick; `'all'` means no trial is picked. */
  trialId: string;
  trials: ReadonlyArray<{ id: string; name: string; trial_number: string; date: string }>;
  onPickTrial: (trialId: string) => void;
}

/**
 * MYK9-1320: one trial's entries and fees, in the After phase beside the Financial Report. This
 * is the view the trial page's Financials tab was, the same FinancialSummary on the same trial
 * id, so the figures cannot drift. With no trial picked it asks for one rather than repeating
 * the show-wide Financial Report.
 *
 * MYK9-2710: payments and refunds are recorded on the entry form, which can cover more than
 * one trial, so no trial's money is printed here (owner, 2026-12-05): the card says where the
 * money is.
 */
export const TRIAL_MONEY_NOTE =
  'Payments and refunds are kept per entry form, not per trial. The Financial Report shows what was collected, refunded and is still owed.';

export function TrialFinancialsCard({ trialId, trials, onPickTrial }: TrialFinancialsCardProps) {
  // A trial id that is not in the list (still loading, or stale) counts as none picked.
  const picked = trials.find(t => t.id === trialId);

  return (
    <details
      className="group mb-6 rounded-lg border"
      data-testid="trial-financials-card"
      open={Boolean(picked)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-base font-semibold [&::-webkit-details-marker]:hidden">
        {picked ? `Trial financials: ${formatTrialOptionLabel(picked)}` : 'Trial financials'}
        <ChevronDown
          className="ml-auto h-4 w-4 text-muted-foreground group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="space-y-4 border-t p-3">
        {!picked && (
          <p className="text-sm text-muted-foreground">
            Pick a trial to see its entries and fees. For the whole show, use the Financial Report.
          </p>
        )}
        {/* Stays after a pick: another trial is one tap away, without leaving Reports. */}
        <div className="flex flex-wrap gap-2">
          {trials.map(trial => (
            <Button
              key={trial.id}
              type="button"
              size="sm"
              variant={trial.id === picked?.id ? 'secondary' : 'outline'}
              aria-pressed={trial.id === picked?.id}
              className="min-h-11"
              onClick={() => onPickTrial(trial.id)}
            >
              {formatTrialOptionLabel(trial)}
            </Button>
          ))}
        </div>
        {picked && <p className="text-sm text-muted-foreground">{TRIAL_MONEY_NOTE}</p>}
        {picked && <FinancialSummary trialId={picked.id} />}
      </div>
    </details>
  );
}
