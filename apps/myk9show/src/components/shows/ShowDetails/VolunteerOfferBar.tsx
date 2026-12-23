import { entryWindowDay } from '@/features/_shared/entryWindowMoment';
import { showEntryWindow } from '@/features/_shared/landing/entryWindowContext';
import { todayInTimeZone } from '@/features/payments/entryCloseDeadline';
import { HandHeart } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import {
  VOLUNTEER_OFFER_COPY,
  isOfferHasJobsError,
  useVolunteerOfferActions,
  useVolunteerOfferStatus,
} from '@/hooks/queries/useVolunteerOffer';

/** A show that is over takes no more offers; the database refuses them too. */
const OFFER_STATUSES = new Set(['published', 'upcoming', 'in_progress']);

type OfferShow = {
  status?: string | null | undefined;
  endDate?: string | null | undefined;
} & Parameters<typeof showEntryWindow>[0];

/**
 * Whether the show still takes volunteer offers: an open status AND its last day, in the
 * show's own time zone, has not passed (MYK9-2331). The zone is the one the entry window uses
 * and the server's `private.show_time_zone`, so the page and `offer_to_volunteer` agree. A
 * show with no end date is not treated as over.
 */
export function showTakesVolunteerOffers(
  show: OfferShow | null | undefined,
  now: Date = new Date()
): boolean {
  if (!show?.status || !OFFER_STATUSES.has(show.status)) return false;
  const lastDay = entryWindowDay(show.endDate);
  if (!lastDay) return true;
  const today = todayInTimeZone(now, showEntryWindow(show).timeZone);
  return today === null || lastDay >= today;
}

interface VolunteerOfferBarProps {
  showId: string;
  /** Overrides the centered column, for a page whose own content is wider. */
  className?: string;
}

/**
 * MYK9-2331: "Volunteer at this show" on the public show page, one quiet line under "All
 * shows". Signed out it leads to sign-in and back here; signed in, one tap offers and the
 * same button takes the offer back. An offer gives no job and no ringside access.
 */
export function VolunteerOfferBar({ showId, className }: VolunteerOfferBarProps) {
  const { user } = useAuth();
  const location = useLocation();
  const signedIn = Boolean(user) && user?.is_anonymous !== true;
  const status = useVolunteerOfferStatus(showId, signedIn);
  const { offer, withdraw } = useVolunteerOfferActions(showId);

  const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);
  const buttonClass = 'min-h-11';

  if (!signedIn) {
    return (
      <div className={cn('mx-auto w-full max-w-5xl px-4', className)}>
        <Button asChild variant="outline" className={buttonClass}>
          <Link to={`/sign-in?returnTo=${returnTo}`}>
            <HandHeart className="mr-2 h-4 w-4" aria-hidden="true" />
            Volunteer at this show
          </Link>
        </Button>
      </div>
    );
  }

  if (status.isPending || status.isError) {
    // Not known yet, or the check failed: offer nothing that could be wrong.
    return null;
  }

  const current = status.data;
  const busy = offer.isPending || withdraw.isPending;
  const failure = offer.isError
    ? VOLUNTEER_OFFER_COPY.offerFailed
    : withdraw.isError
      ? isOfferHasJobsError(withdraw.error)
        ? VOLUNTEER_OFFER_COPY.hasJobs
        : VOLUNTEER_OFFER_COPY.withdrawFailed
      : null;

  return (
    <div className={cn('mx-auto w-full max-w-5xl px-4', className)}>
      {current === 'listed' ? (
        <p className="text-sm text-muted-foreground">
          You are on this show&apos;s volunteer list. Ask the secretary to change that.
        </p>
      ) : current === 'offered' ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-foreground">
            You offered to volunteer. The secretary will be in touch.
          </p>
          <Button
            type="button"
            variant="outline"
            className={buttonClass}
            disabled={busy}
            onClick={() => withdraw.mutate()}
          >
            {withdraw.isPending ? 'Taking back…' : 'Take back my offer'}
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          className={buttonClass}
          disabled={busy}
          onClick={() => offer.mutate()}
        >
          <HandHeart className="mr-2 h-4 w-4" aria-hidden="true" />
          {offer.isPending ? 'Sending…' : 'Volunteer at this show'}
        </Button>
      )}
      {failure && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {failure}
        </p>
      )}
    </div>
  );
}
