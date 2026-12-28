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
import { SHOW_EDIT_FOCUS_TARGETS } from '@/components/shows/showEditRoutes';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useStagedCard } from '@/components/panels/edit/stagedCards';
import { dayOfEntryProblemText } from '@/features/dayOfEntry/dayOfEntryRule';
import { EarlyDiscountField } from './EarlyDiscountField';
import { dayOfEntrySettingsQueryOptions, useDayOfEntrySwitch } from './useDayOfEntrySettings';

export function DayOfEntryCard({ showId }: { showId: string }) {
  const { data, isError, refetch, isFetching } = useQuery(dayOfEntrySettingsQueryOptions(showId));
  const control = useDayOfEntrySwitch(showId);
  // MYK9-3697: flipped here, written by Save Changes.
  const [draft, setDraft] = useState<boolean | null>(null);
  const stored = data?.accepts ?? false;
  const checked = draft ?? stored;
  const dirty = draft !== null && draft !== stored;
  const { cardRef } = useStagedCard({
    dirty,
    label: 'Day-of entries',
    // Turning it off goes first: a close date moved in the same Save is allowed only once it is off.
    // Turning it off is what lets the entry close move, so that may be saved together with it.
    ...(dirty && !checked ? { name: 'day-of-off' } : { needsSaved: 'entry dates' }),
    save: async () => {
      await control.save(checked);
      setDraft(null);
    },
  });
  const unknown = data === undefined;
  // Show setup is online only: offline, a tap would show a policy the server is not enforcing.
  const isOnline = useIsOnline();

  if (unknown && isError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle id={SHOW_EDIT_FOCUS_TARGETS['day-of-entries']} tabIndex={-1}>
            Day-of entries
          </CardTitle>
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
  const blocked = !checked && !!problem;
  return (
    <Card ref={cardRef}>
      <CardHeader>
        <CardTitle id={SHOW_EDIT_FOCUS_TARGETS['day-of-entries']} tabIndex={-1}>
          Day-of entries
        </CardTitle>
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
            checked={checked}
            disabled={unknown || !isOnline || control.isPending || blocked}
            onCheckedChange={next => {
              control.reset();
              setDraft(next);
            }}
          />
          {/* The label is the switch's 44px target (docs/INTENT.md § Accessibility First). */}
          <Label htmlFor="accepts-day-of-entries" className="flex min-h-11 items-center">
            We take day-of entries
          </Label>
        </div>
        <p className="text-sm text-muted-foreground" id="accepts-day-of-entries-help">
          {unknown
            ? "Checking this show's setting."
            : checked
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
        {checked && data && (
          <EarlyDiscountField
            showId={showId}
            stored={data.earlyDiscountEndsOn?.slice(0, 10) ?? ''}
            trials={data.trials}
            isOnline={isOnline}
            hasHigherPrice={data.discountHasHigherPrice}
          />
        )}
        {checked && (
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
