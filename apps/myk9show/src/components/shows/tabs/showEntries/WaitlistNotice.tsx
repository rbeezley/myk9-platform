/**
 * MYK9-3365: says that this exhibitor is on this show's wait list, and sends them to My Shows,
 * the one place an offered spot is paid, declined or left.
 *
 * @module components/shows/tabs/showEntries/WaitlistNotice
 */

import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { UnconfirmedReadNotice } from '@/pages/MyEntriesPage/modules/UnconfirmedReadNotice';
import { useShowWaitlist } from './useShowWaitlist';

export function WaitlistNotice({
  showId,
  holdsSpot = false,
}: {
  showId: string;
  holdsSpot?: boolean;
}) {
  const { places, error, retry } = useShowWaitlist(showId);
  const offered = places.filter(place => place.status === 'offered');
  // With no places read, a held spot can only be an offer's own entry row.
  const hasOffer = offered.length > 0 || (holdsSpot && places.length === 0);
  const href = offered[0]
    ? `/exhibitor/entries?waitlistOffer=${encodeURIComponent(offered[0].id)}`
    : '/exhibitor/entries';

  return (
    <>
      {error && (
        <UnconfirmedReadNotice
          headline="We couldn't check your waitlist places for this show"
          onRetry={retry}
        />
      )}
      {(places.length > 0 || holdsSpot) && (
        <section
          aria-label="Your waitlist"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
        >
          <p className="min-w-0 font-semibold text-foreground">
            {hasOffer
              ? 'Your waitlist offer for this show is on My Shows.'
              : `You are on the waitlist for ${places.length} ${places.length === 1 ? 'class' : 'classes'} in this show.`}
          </p>
          <Button asChild variant={hasOffer ? 'default' : 'outline'} className="min-h-11">
            <Link to={href}>View on My Shows</Link>
          </Button>
        </section>
      )}
    </>
  );
}
