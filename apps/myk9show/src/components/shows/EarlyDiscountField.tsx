/**
 * EarlyDiscountField (MYK9-3085): the optional date a club that takes day-of entries states as
 * the last day of its early-entry discount. Statement only: the premium prints it, nothing
 * prices from it. Mounted only while day-of entries are on, so its messages go with the field.
 */
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useEarlyDiscountEnd } from './useDayOfEntrySettings';

/** The earliest trial day, `YYYY-MM-DD` text compares as dates; null with no trial yet. */
const firstTrialDay = (trials: { date: string }[]): string | null =>
  trials.map(trial => trial.date.slice(0, 10)).sort()[0] ?? null;

export function EarlyDiscountField({
  showId,
  stored,
  trials,
  isOnline,
}: {
  showId: string;
  stored: string;
  trials: { date: string }[];
  isOnline: boolean;
}) {
  const discount = useEarlyDiscountEnd(showId);
  const [problem, setProblem] = useState<string | null>(null);
  const lastDay = firstTrialDay(trials);
  // A date left after the first trial (the trial moved earlier) is not printed; say so here.
  const stale = !!stored && !!lastDay && stored > lastDay;

  const save = (input: HTMLInputElement) => {
    // A half-typed date reads as empty with badInput: that is not a wish to clear it.
    if (input.validity.badInput) {
      setProblem('Enter the whole date, or clear the field.');
    } else if (input.value && lastDay && input.value > lastDay) {
      setProblem('The discount has to end on or before the first trial day.');
    } else {
      setProblem(null);
      if (input.value !== stored) discount.mutate(input.value || null);
    }
  };

  return (
    <div className="space-y-1">
      <Label htmlFor="early-discount-ends-on" className="flex min-h-11 items-center">
        Early-entry discount ends (optional)
      </Label>
      <Input
        id="early-discount-ends-on"
        type="date"
        key={stored}
        defaultValue={stored}
        max={lastDay ?? undefined}
        disabled={!isOnline || discount.isPending}
        aria-describedby="early-discount-ends-on-help"
        onBlur={event => save(event.target)}
        className="min-h-11 max-w-xs"
      />
      <p className="text-sm text-muted-foreground" id="early-discount-ends-on-help">
        If you charge less for early entries, the premium states the last day of that discount.
        Leave it blank if you do not. myK9 does not apply the discount; you handle it yourself.
      </p>
      {(problem || stale) && (
        <p className="text-sm text-destructive" role="alert">
          {problem ??
            'The discount end date is after your first trial, so the premium leaves it out. Change it or clear it.'}
        </p>
      )}
      {discount.isError && (
        <p className="text-sm text-destructive" role="alert">
          Couldn't save that date. Check your connection and try again.
        </p>
      )}
    </div>
  );
}
