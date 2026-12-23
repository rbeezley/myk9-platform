/**
 * MYK9-3365: says that this exhibitor is on this show's wait list, and sends them to My Shows,
 * the one place an offered spot is paid, declined or left.
 *
 * @module components/shows/tabs/showEntries/WaitlistNotice
 */

import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { MY_WAITLIST_KEY } from '@/hooks/queries/useMyWaitlistEntries';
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
  const queryClient = useQueryClient();
  // My Shows acts on these rows. With no cached copy it shows none until a fresh read lands.
  const dropCachedWaitlist = () => queryClient.removeQueries({ queryKey: MY_WAITLIST_KEY });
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
          {/* One sentence for a place, an offer or a lapsed offer: a cached list cannot tell them apart. */}
          <p className="min-w-0 font-semibold text-foreground">
            Your waitlist status for this show is on My Shows.
          </p>
          <Button asChild variant="outline" className="min-h-11">
            <Link to="/exhibitor/entries" onClick={dropCachedWaitlist}>
              View on My Shows
            </Link>
          </Button>
        </section>
      )}
    </>
  );
}
