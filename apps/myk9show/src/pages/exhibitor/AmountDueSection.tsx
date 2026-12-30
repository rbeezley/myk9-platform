/**
 * AmountDueSection — what the exhibitor owes right now, and the one action
 * that clears it.
 *
 * Extracted from ExhibitorPaymentsPage to keep that file under the project's
 * 500-line limit; My Payments is its only consumer. The four branches are the
 * whole point of this component: loading, failed, *unknown*, and known. See
 * the comment on the unknown branch — collapsing it into "paid up" is the bug
 * this split makes harder to reintroduce.
 */

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, WalletCards } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { EntryBalanceSummary } from '@/features/payments/entryBalanceSummary';
import { formatPaymentCents } from '@/features/payments/moneyPresentation';
import { formatShowWithEntryCloseDeadline } from '@/features/payments/entryCloseDeadline';
import { useNow } from '@/hooks/useNow';
import {
  MAX_TIMEOUT_MS,
  msUntilEntryDayBoundary,
} from '@/features/_shared/landing/entryOpenBoundary';

/**
 * Milliseconds until the next show's closing moment or close-day midnight, so a "pay by ... at
 * 5:00 PM" line drops at 5:01 PM without waiting for the 15-minute tick. Only shows with a
 * stored closing time need it; the others are covered by the tick as before.
 */
function msUntilNextDeadlineMoment(
  shows: EntryBalanceSummary['onlineShowBalances'],
  now: Date
): number | null {
  const waits = shows.flatMap(show =>
    show.entryCloseDay && show.entryCloseTime
      ? [
          msUntilEntryDayBoundary(show.entryCloseDay, show.entryCloseDay, show.showTimezone, now, {
            entryCloseTime: show.entryCloseTime,
          }),
        ]
      : []
  );
  const due = waits.filter((wait): wait is number => wait !== null);
  return due.length > 0 ? Math.min(...due) : null;
}

export function AmountDueSection({
  summary,
  isLoading,
  isError,
}: {
  summary: EntryBalanceSummary | undefined;
  isLoading: boolean;
  isError: boolean;
}) {
  // One clock for the whole card, above every early return so the hook order
  // is stable. A deadline lapses at midnight in the SHOW's timezone, and this
  // page's queries never refetch on window focus (`refetchOnWindowFocus` is
  // false globally), so a `now` frozen at mount would leave a tab opened the
  // night before still promising a deadline that has since passed. A 15-minute
  // tick bounds that lag in every IANA zone, including the :30/:45-offset ones
  // whose midnight does not land on an hour boundary.
  const clockMs = useNow(15 * 60 * 1000);
  const [boundaryMs, setBoundaryMs] = useState(0);
  const nowMs = Math.max(clockMs, boundaryMs);
  const onlineShowBalances = summary?.onlineShowBalances;
  useEffect(() => {
    const wait = onlineShowBalances
      ? msUntilNextDeadlineMoment(onlineShowBalances, new Date())
      : null;
    if (wait === null) return;
    const id = setTimeout(() => setBoundaryMs(Date.now()), Math.min(wait + 250, MAX_TIMEOUT_MS));
    return () => clearTimeout(id);
  }, [onlineShowBalances, boundaryMs]);

  if (isLoading) {
    return (
      <Card>
        <CardContent
          role="status"
          aria-label="Loading your current balance"
          className="space-y-3 py-5"
        >
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-5 w-5/6" />
        </CardContent>
      </Card>
    );
  }

  if (isError) {
    return (
      <Card>
        <CardContent role="alert" className="py-5 text-sm text-muted-foreground">
          We couldn&apos;t load your current balance. Your payment history is still below.
        </CardContent>
      </Card>
    );
  }

  // "We don't know yet" is its own state and must never be drawn as "$0.00,
  // paid up". useMyEntryBalanceSummary is gated on `enabled: user?.id &&
  // personId`, and a *disabled* React Query reports isLoading:false,
  // isError:false, data:undefined — settled-looking, but never asked. Folding
  // that into the paid-up branch told an exhibitor who owed money that they
  // owed nothing: a flicker on a warm load, and permanent on a cold offline
  // boot where the person record never resolves (the MYK9-200 pattern).
  // A summary the authoritative read never confirmed (MYK9-536): served from
  // the replicated per-show snapshot offline, on a timeout, or when the view
  // came back empty against a populated snapshot. It arrives here already
  // zeroed by `summarizeEntryBalancesFromSource`, and it takes the same branch
  // as no summary at all. PR #2301 kept the figure with a caption beside it,
  // and a live "Finish payment" link for a balance nobody had confirmed went
  // out with it twice (MYK9-629, decision (a)).
  if (!summary || summary.kind === 'unknown') {
    return (
      <Card>
        <CardContent className="py-5">
          <h2 className="text-sm font-medium text-muted-foreground">Amount due</h2>
          {/* Do NOT send them to My Shows for the figure: that page withholds
              the same money from the same unconfirmed rows (MYK9-629), so the
              old copy pointed at a second blank. Say what is true instead. */}
          <p className="mt-1 text-sm text-muted-foreground">
            We haven&apos;t been able to confirm your balance, so we&apos;re not showing a figure.
            Your payment history is still below.
          </p>
        </CardContent>
      </Card>
    );
  }

  const hasUnresolvedShows = (summary.unresolvedShowIds?.length ?? 0) > 0;

  if (hasUnresolvedShows && summary.amountDueCents <= 0) {
    return (
      <Card>
        <CardContent className="py-5">
          <h2 className="text-sm font-medium text-muted-foreground">Amount due</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            We couldn&apos;t confirm every show balance, so we&apos;re not showing a total yet. Your
            payment history is still below.
          </p>
        </CardContent>
      </Card>
    );
  }

  if (summary.amountDueCents <= 0) {
    return (
      <Card className="border-success/30">
        <CardContent className="flex items-center justify-between gap-4 py-4">
          <div>
            <h2 className="text-sm font-medium text-muted-foreground">Amount due</h2>
            <p className="text-2xl font-semibold tabular-nums text-success">$0.00</p>
          </div>
          <p className="text-right text-sm text-muted-foreground">Nothing is due right now.</p>
        </CardContent>
      </Card>
    );
  }

  const includesPastBalance = summary.amountDueCents > summary.currentFeesCents;

  // Shared by every row so the multi-show breakdown can never disagree with
  // the single-show line about what day it is.
  const now = new Date(nowMs);
  const singleOnlineShowBalance =
    summary.onlineShowBalances.length === 1 ? summary.onlineShowBalances[0] : null;
  const singleOnlineCanPay = singleOnlineShowBalance && !singleOnlineShowBalance.isPastShow;
  const singleOnlineCoversFullDue =
    summary.onlineDueCents === summary.amountDueCents && summary.payAtShowDueCents === 0;
  const singleOnlineButtonLabel =
    singleOnlineCanPay && singleOnlineCoversFullDue
      ? 'Finish payment'
      : singleOnlineCanPay
        ? `Pay ${formatPaymentCents(singleOnlineShowBalance.onlineDueCents, 'usd')} online`
        : null;

  return (
    // One block for what is owed (MYK9-2992): the amount, the show and its
    // pay-by date, then Finish payment as the only filled button on the page.
    // The faint warning tint sets it apart from the quiet history below.
    <Card className="border-warning/40 bg-warning/5">
      <CardContent className="space-y-3 py-4 sm:py-5">
        {hasUnresolvedShows && (
          <p role="status" className="text-sm text-muted-foreground">
            Some show balances could not be confirmed yet; the amount shown covers confirmed
            balances only.
          </p>
        )}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-medium text-muted-foreground">Amount due</h2>
            <p className="text-3xl font-bold tabular-nums text-warning">
              {formatPaymentCents(summary.amountDueCents, 'usd')}
            </p>
            {/* Name the show in the single-show case too: the name used to
                appear only in the multi-show breakdown, so the common case
                showed a total and a button with nothing saying what the money
                was for.

                The qualifier matters. The figure above is the AGGREGATE due,
                which can include pay-at-show or unresolved balances belonging
                to other shows. An unqualified name sitting directly under it
                would attribute the whole total to this one show, so name it
                bare only when this show's online balance IS the whole total,
                and otherwise say which part of it this show accounts for.

                The name now carries the show's entry-close day ("Spring Trial
                - pay by Sep 14") so the card answers "by when" as well as
                "how much". A show with no close date, or one whose close day
                has passed, renders the bare name — see
                `formatEntryCloseDeadline` for why a past deadline is silence
                rather than a warning. */}
            {singleOnlineShowBalance &&
              (singleOnlineCoversFullDue ? (
                <p className="mt-1 text-sm font-medium">
                  {formatShowWithEntryCloseDeadline(
                    singleOnlineShowBalance.showName,
                    singleOnlineShowBalance.entryCloseDay,
                    now,
                    singleOnlineShowBalance.showTimezone,
                    singleOnlineShowBalance.entryCloseTime
                  )}
                </p>
              ) : (
                /* Built as one string rather than interpolated JSX so the
                   sentence is a single text node — a screen reader reads it as
                   one phrase instead of three fragments. */
                <p className="mt-1 text-sm font-medium">
                  {`${formatPaymentCents(singleOnlineShowBalance.onlineDueCents, 'usd')} of this is for ${formatShowWithEntryCloseDeadline(
                    singleOnlineShowBalance.showName,
                    singleOnlineShowBalance.entryCloseDay,
                    now,
                    singleOnlineShowBalance.showTimezone,
                    singleOnlineShowBalance.entryCloseTime
                  )}`}
                </p>
              ))}
          </div>
          {singleOnlineShowBalance?.isPastShow ? (
            <p className="max-w-xs text-sm text-muted-foreground">
              Please contact the club to settle this outstanding balance.
            </p>
          ) : singleOnlineShowBalance && !singleOnlineShowBalance.paymentHref ? (
            <p className="max-w-xs text-sm text-muted-foreground">
              Contact the show secretary to pay.
            </p>
          ) : singleOnlineShowBalance?.paymentHref && singleOnlineButtonLabel ? (
            <Button asChild size="touch" className="w-full shrink-0 sm:w-auto">
              <Link to={singleOnlineShowBalance.paymentHref}>
                <CreditCard className="h-4 w-4" aria-hidden="true" />
                {singleOnlineButtonLabel}
              </Link>
            </Button>
          ) : null}
        </div>

        {/* Supporting detail sits under the action, so the amount, the show and
            Finish payment read as one unit on a phone. */}
        {/* MYK9-3179 (C21): no cross-page accounting note; only the past-balance fact, which
            changes what the amount means. */}
        {includesPastBalance && (
          <p className="text-sm text-muted-foreground">
            This includes an outstanding balance from an earlier entry.
          </p>
        )}

        {/* A positive balance with no online breakdown and nothing marked pay
            at show would otherwise render a number and no way to act on it.
            Reachable when an entry carries a fee but no resolvable show id. */}
        {summary.onlineShowBalances.length === 0 && summary.payAtShowDueCents === 0 && (
          <p className="text-sm text-muted-foreground">
            Open{' '}
            <Link to="/exhibitor/entries" className="text-primary hover:underline">
              My Shows
            </Link>{' '}
            to pay for these entries.
          </p>
        )}

        {summary.onlineShowBalances.length > 1 && (
          <div className="space-y-2">
            {summary.onlineShowBalances.map(show => (
              <div
                key={show.showId}
                className="flex flex-col gap-2 rounded-md border border-border px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="text-sm font-medium">
                  {formatShowWithEntryCloseDeadline(
                    show.showName,
                    show.entryCloseDay,
                    now,
                    show.showTimezone,
                    show.entryCloseTime
                  )}
                </span>
                {show.isPastShow ? (
                  <span className="text-sm text-muted-foreground">Contact the club to settle</span>
                ) : !show.paymentHref ? (
                  <span className="text-sm text-muted-foreground">
                    {formatPaymentCents(show.onlineDueCents, 'usd')} due. Contact the show secretary
                    to pay.
                  </span>
                ) : (
                  <Button asChild variant="outline" size="touch">
                    <Link to={show.paymentHref}>
                      Pay {formatPaymentCents(show.onlineDueCents, 'usd')}
                    </Link>
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}

        {summary.payAtShowDueCents > 0 && (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <WalletCards className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {formatPaymentCents(summary.payAtShowDueCents, 'usd')} is marked pay at show. Check each
            entry under My Shows for cash or check instructions.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
