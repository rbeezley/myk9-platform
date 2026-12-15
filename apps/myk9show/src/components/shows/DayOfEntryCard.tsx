/**
 * DayOfEntryCard
 *
 * The show's "we take day-of entries" switch (MYK9-3065; AKC Ch. 3 s.11 makes day-of entries
 * optional). Off is the default and means pre-entry only. On, the premium says so and the Show
 * Flyer prints a second QR code that opens the existing registration; entries stop at the
 * published close like every other online entry. Rendered by the Edit show panel's Venue &
 * policies tab, beside the other entry rules.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { dayOfEntryProblemText } from '@/features/dayOfEntry/dayOfEntryRule';
import {
  dayOfEntrySettingsQueryOptions,
  useDayOfEntrySwitch,
  useEarlyDiscountEnd,
} from './useDayOfEntrySettings';

/** The earliest trial day, `YYYY-MM-DD` text compares as dates; null with no trial yet. */
const firstTrialDay = (trials: { date: string }[] | undefined): string | null =>
  trials?.map(trial => trial.date.slice(0, 10)).sort()[0] ?? null;

export function DayOfEntryCard({ showId }: { showId: string }) {
  const { data, isError, refetch, isFetching } = useQuery(dayOfEntrySettingsQueryOptions(showId));
  const control = useDayOfEntrySwitch(showId, data?.accepts);
  const discount = useEarlyDiscountEnd(showId);
  const unknown = data === undefined;
  // Show setup is online only: offline, a tap would show a policy the server is not enforcing.
  const isOnline = useIsOnline();

  if (unknown && isError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Day-of entries</CardTitle>
          <CardDescription>
            Couldn't load this show's day-of entry setting. Check your connection and try again.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  // Turning it off is always allowed. Turning it on waits for a close that works with it. A show
  // already on whose close was moved since still says so, so the premium is never left wrong.
  const problem = data?.problem;
  const blocked = !control.checked && !!problem;
  // MYK9-3085: a statement of when an early discount ends, so it cannot run past the trial.
  const lastDay = firstTrialDay(data?.trials);
  const stored = data?.earlyDiscountEndsOn?.slice(0, 10) ?? '';
  const [discountProblem, setDiscountProblem] = useState<string | null>(null);
  // A date left after the first trial (the trial moved earlier) is not printed; say so here.
  const staleDiscount = !!stored && !!lastDay && stored > lastDay;
  const saveDiscount = (input: HTMLInputElement) => {
    // A half-typed date reads as empty with badInput: that is not a wish to clear it.
    if (input.validity.badInput) {
      setDiscountProblem('Enter the whole date, or clear the field.');
    } else if (input.value && lastDay && input.value > lastDay) {
      setDiscountProblem('The discount has to end on or before the first trial day.');
    } else {
      setDiscountProblem(null);
      if (input.value !== stored) discount.mutate(input.value || null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Day-of entries</CardTitle>
        <CardDescription>
          Choose whether you take entries on the day of the trial. Off means pre-entry only.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!isOnline && (
          <p className="text-sm text-muted-foreground">Changing this setting needs a connection.</p>
        )}
        <div className="flex items-center gap-3">
          <Switch
            id="accepts-day-of-entries"
            aria-describedby="accepts-day-of-entries-help"
            checked={control.checked}
            disabled={unknown || !isOnline || control.isPending || blocked}
            onCheckedChange={checked => control.save(checked)}
          />
          {/* The label is the switch's 44px target (docs/INTENT.md § Accessibility First). */}
          <Label htmlFor="accepts-day-of-entries" className="flex min-h-11 items-center">
            We take day-of entries
          </Label>
        </div>
        <p className="text-sm text-muted-foreground" id="accepts-day-of-entries-help">
          {unknown
            ? "Checking this show's setting."
            : control.checked
              ? 'Exhibitors can enter online until your published close, which has to be the first trial day. The premium says so, and the Show Flyer prints a QR code that opens the entry form. Once entries close, a scan is refused and the exhibitor is told why.'
              : 'Entries stop at your published close, before the trial. The premium says the show is pre-entry only.'}
        </p>
        {problem && (
          <p className="text-sm text-destructive" role="alert">
            {dayOfEntryProblemText(problem)}
          </p>
        )}
        {control.isError && (
          <p className="text-sm text-destructive" role="alert">
            {control.refusal
              ? dayOfEntryProblemText(control.refusal)
              : "Couldn't save that change. Check your connection and try again."}
          </p>
        )}
        {control.checked && (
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
              onBlur={event => saveDiscount(event.target)}
              className="min-h-11 max-w-xs"
            />
            <p className="text-sm text-muted-foreground" id="early-discount-ends-on-help">
              If you charge less for early entries, the premium states the last day of that
              discount. Leave it blank if you do not. myK9 does not apply the discount; you handle
              it yourself.
            </p>
            {(discountProblem || staleDiscount) && (
              <p className="text-sm text-destructive" role="alert">
                {discountProblem ??
                  'The discount end date is after your first trial, so the premium leaves it out. Change it or clear it.'}
              </p>
            )}
            {discount.isError && (
              <p className="text-sm text-destructive" role="alert">
                Couldn't save that date. Check your connection and try again.
              </p>
            )}
          </div>
        )}
        {control.checked && (
          <Button asChild variant="outline" className="min-h-11">
            <Link to={`/shows/${encodeURIComponent(showId)}/reports?report=show-flyer`}>
              Print the Show Flyer
            </Link>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
