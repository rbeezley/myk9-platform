/**
 * EarlyDiscountField (MYK9-3085): the optional date a club that takes day-of entries states as
 * the last day of its early-entry discount. The premium prints it and, since MYK9-3098, it sets
 * the price: from the next day new entries pay the day-of fee (when that is higher). Mounted
 * only while day-of entries are on, so its messages go with the field.
 */
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useEarlyDiscountEnd } from './useDayOfEntrySettings';
import { useReportUnsavedCard } from '@/components/panels/edit/unsavedCards';

/** The earliest trial day, `YYYY-MM-DD` text compares as dates; null with no trial yet. */
const firstTrialDay = (trials: { date: string }[]): string | null =>
  trials.map(trial => trial.date.slice(0, 10)).sort()[0] ?? null;

/** The calendar day before `day` (`YYYY-MM-DD`), for the date input's max. */
const dayBefore = (day: string): string => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

export function EarlyDiscountField({
  showId,
  stored,
  trials,
  isOnline,
  hasHigherPrice,
}: {
  showId: string;
  stored: string;
  trials: { date: string }[];
  isOnline: boolean;
  /** The day-of fee is above the pre-entry fee, so the date changes what entries cost. */
  hasHigherPrice: boolean;
}) {
  const discount = useEarlyDiscountEnd(showId);
  const [problem, setProblem] = useState<string | null>(null);
  const lastDay = firstTrialDay(trials);
  // A date left after the first trial (the trial moved earlier) is not printed; say so here.
  // MYK9-3098: the day-of price starts on the first trial day, so a discount can only run
  // through the day before it. A date left on or after it (the trial moved) is flagged.
  const stale = !!stored && !!lastDay && stored >= lastDay;

  const save = (input: HTMLInputElement) => {
    // A half-typed date reads as empty with badInput: that is not a wish to clear it.
    if (input.validity.badInput) {
      setProblem('Enter the whole date, or clear the field.');
    } else if (input.value && lastDay && input.value >= lastDay) {
      setProblem('The discount has to end before the first trial day.');
    } else {
      setProblem(null);
      if (input.value !== stored) discount.mutate(input.value || null);
      // Put back to the saved date: nothing is left unsaved, so an old failure is retired.
      else discount.reset();
    }
  };

  // Saves on blur, so only a date that was refused or failed to save is left unsaved.
  const anchor = useReportUnsavedCard(
    problem !== null || discount.isError,
    'Early-entry discount date',
    'It saves when you leave the box: enter a whole date before the first trial, or clear it.'
  );

  return (
    <div ref={anchor} className="space-y-1">
      <Label htmlFor="early-discount-ends-on" className="flex min-h-11 items-center">
        Early-entry discount ends (optional)
      </Label>
      <Input
        id="early-discount-ends-on"
        type="date"
        key={stored}
        defaultValue={stored}
        max={lastDay ? dayBefore(lastDay) : undefined}
        disabled={!isOnline || discount.isPending}
        aria-describedby="early-discount-ends-on-help"
        onBlur={event => save(event.target)}
        className="min-h-11 max-w-xs"
      />
      <p className="text-sm text-muted-foreground" id="early-discount-ends-on-help">
        If you charge less for early entries, enter the last day of that discount. The premium
        states it, and from the next day new entries are charged your day-of fee. Leave it blank if
        you do not.
      </p>
      {!!stored && !hasHigherPrice && (
        <p className="text-sm text-muted-foreground" role="status">
          Your day-of fee is not higher than your pre-entry fee, so this date does not change what
          entries cost. Check the show's pre-entry and day-of fees.
        </p>
      )}
      {(problem || stale) && (
        <p className="text-sm text-destructive" role="alert">
          {problem ??
            'The discount end date is not before your first trial, so the premium leaves it out. Change it or clear it.'}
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
