/**
 * MYK9-3365: this show's offered spots and wait-list places on the show page, drawn by the My
 * Shows sections. Paying stays on My Shows; declining and leaving happen here.
 *
 * @module components/shows/tabs/showEntries/ShowWaitlist
 */

import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { UnconfirmedReadNotice } from '@/pages/MyEntriesPage/modules/UnconfirmedReadNotice';
import { NeedsAttentionSection } from '@/pages/MyEntriesPage/modules/NeedsAttentionSection';
import { WaitListSection } from '@/pages/MyEntriesPage/modules/WaitListSection';
import { useWaitlistActions } from '@/pages/MyEntriesPage/modules/useWaitlistActions';
import { useShowWaitlist } from './useShowWaitlist';

export function ShowWaitlist({ showId }: { showId: string }) {
  const { waitlist, places, error, retry } = useShowWaitlist(showId);
  // A declined offer closes its entry too, so the page's entries are read again.
  const queryClient = useQueryClient();
  const declined = waitlist.decline.isSuccess;
  useEffect(() => {
    if (declined) void queryClient.invalidateQueries({ queryKey: queryKeys.showEntries(showId) });
  }, [declined, queryClient, showId]);
  const [searchParams, setSearchParams] = useSearchParams();
  const actions = useWaitlistActions(
    waitlist,
    searchParams.get('waitlistOffer'),
    searchParams,
    setSearchParams
  );

  // Saved places stay listed after a failed refresh, and are said to be unconfirmed.
  const unread = error ? (
    <UnconfirmedReadNotice headline="We couldn't load your waitlist places" onRetry={retry} />
  ) : null;
  if (places.length === 0) return unread;

  return (
    <div className="space-y-4">
      {unread}
      <NeedsAttentionSection
        orders={[]}
        now={actions.now}
        source="confirmed"
        waitlistEntries={places}
        waitlistActions={actions}
        offerPayHref={offer => `/exhibitor/entries?waitlistOffer=${encodeURIComponent(offer.id)}`}
      />
      <WaitListSection entries={places} isLoading={false} actions={actions} />
    </div>
  );
}
