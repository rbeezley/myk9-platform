import { Link } from 'react-router-dom';
import { getEntryListHref } from './entryManagementViews';

/** "8 on waitlist": the count is dogs-in-classes, the unit the Waitlist list itself shows. */
function waitlistCountLabel(count: number): string {
  return `${count.toLocaleString()} on waitlist`;
}

/**
 * MYK9-3186: entries that went to a waitlist are not in the entry forms below, so a secretary
 * looking at "4 entries from 1 entry form" had no sign that more dogs were waiting. This says how
 * many, with a link to the Waitlist list (MYK9-3247: one short link on the totals line). Nothing renders while the count is unread or zero, so
 * a show with no waitlist looks as it did. The page hands it the count from the waitlist read the
 * Actions menu already holds (replica data, no extra request, no second subscriber).
 */
export function WaitlistCountLink({
  showId,
  count,
}: {
  showId: string;
  count: number | undefined;
}) {
  if (count === undefined || count <= 0) return null;
  return (
    <span className="text-sm text-muted-foreground" data-testid="waitlist-count">
      <Link
        to={getEntryListHref(showId, 'waitlist')}
        className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-2"
        aria-label={`${waitlistCountLabel(count)}: open the Waitlist to offer a spot`}
      >
        {waitlistCountLabel(count)}
      </Link>
    </span>
  );
}
