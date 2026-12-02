import { Link } from 'react-router-dom';

import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';

/**
 * MYK9-2703: entries nobody has accepted are not in the class, so they are left out of the AKC
 * file. Say that plainly and link to the same review Show Desk's "Review N entries" opens.
 */
export function WaitingReviewNotice({ showId, count }: { showId: string; count: number }) {
  return (
    <p className="mt-2 first:mt-0" data-testid="preflight-waiting-review">
      {count} {count === 1 ? 'entry is' : 'entries are'} still waiting for review, so{' '}
      {count === 1 ? 'it is' : 'they are'} left out of the file.{' '}
      <Link
        to={getEntryManagementHref({ showId, attention: 'pending', mode: 'review' })}
        className="font-medium underline"
      >
        Review {count} {count === 1 ? 'entry' : 'entries'}
      </Link>
    </p>
  );
}
