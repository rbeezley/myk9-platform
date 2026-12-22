/**
 * MYK9-3365: this show's offered spots and wait-list places on the show page, drawn by the My
 * Shows sections. Paying stays on My Shows; declining and leaving happen here.
 *
 * @module components/shows/tabs/showEntries/ShowWaitlist
 */

import { useSearchParams } from 'react-router-dom';
import { UnconfirmedReadNotice } from '@/pages/MyEntriesPage/modules/UnconfirmedReadNotice';
import { NeedsAttentionSection } from '@/pages/MyEntriesPage/modules/NeedsAttentionSection';
import { WaitListSection } from '@/pages/MyEntriesPage/modules/WaitListSection';
import { useWaitlistActions } from '@/pages/MyEntriesPage/modules/useWaitlistActions';
import { useShowWaitlist } from './useShowWaitlist';

export function ShowWaitlist({ showId }: { showId: string }) {
  const { waitlist, places, error } = useShowWaitlist(showId);
  const [searchParams, setSearchParams] = useSearchParams();
  const actions = useWaitlistActions(
    waitlist,
    searchParams.get('waitlistOffer'),
    searchParams,
    setSearchParams
  );

  if (places.length === 0) {
    return error ? (
      <UnconfirmedReadNotice detail="We could not load your waitlist places." />
    ) : null;
  }

  return (
    <div className="space-y-4">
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
