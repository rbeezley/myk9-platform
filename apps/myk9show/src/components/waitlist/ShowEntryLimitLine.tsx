import { Link } from 'react-router-dom';
import { getShowEditHref } from '@/components/shows/showEditRoutes';
import { useShowStore } from '@/store/showStore';
import { pluralize } from '@/utils/pluralize';

/**
 * MYK9-3654: a secretary looking for the whole show's limit comes to "Entry limits", which lists
 * only judge limits. This says what the show-wide one is and links to the field that owns it.
 * Renders nothing until the show is loaded, so it never reports "none" for an unread show.
 */
export function ShowEntryLimitLine({ showId }: { showId: string }) {
  const show = useShowStore(state => state.shows.find(candidate => candidate.id === showId));
  if (!show) return null;
  const limit = show.maxTotalEntries;
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-x-3 rounded-lg border bg-card px-4 py-2 text-sm"
      data-testid="show-entry-limit-line"
    >
      <p>
        Whole-show entry limit:{' '}
        <span className="font-medium">
          {limit ? `${limit} ${pluralize(limit, 'entry', 'entries')}` : 'none'}
        </span>
      </p>
      <Link
        to={getShowEditHref(showId, 'fees', 'show-entry-limit')}
        className="inline-flex min-h-[44px] items-center font-medium text-primary underline"
      >
        {limit ? 'Change the show limit' : 'Set a show limit'}
      </Link>
    </div>
  );
}
