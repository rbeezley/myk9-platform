import { Link } from 'react-router-dom';
import { useWaitlistWaiting } from '@/features/waiting-for-you/useWaitlistWaiting';
import { getEntryListHref } from './entryManagementViews';

/** "8 on the waitlist": the count is dogs-in-classes, the unit the Waitlist list itself shows. */
function waitlistCountLabel(count: number): string {
  return `${count.toLocaleString()} on the waitlist`;
}

/**
 * MYK9-3186: entries that went to a waitlist are not in the entry forms below, so a secretary
 * looking at "4 entries from 1 entry form" had no sign that more dogs were waiting. This says how
 * many, with a link to the Waitlist list. Nothing renders while the count is unread or zero, so
 * a show with no waitlist looks as it did. The count comes from the replica read the Actions menu
 * row already shares, so it adds no server request.
 */
export function WaitlistCountLink({ showId }: { showId: string }) {
  const count = useWaitlistWaiting(showId)?.onWaitlist ?? 0;
  if (count <= 0) return null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="waitlist-count">
      <Link
        to={getEntryListHref(showId, 'waitlist')}
        className="font-medium text-primary underline underline-offset-2"
      >
        {waitlistCountLabel(count)}
      </Link>
      . Open the Waitlist to offer a spot or see who is waiting.
    </p>
  );
}
