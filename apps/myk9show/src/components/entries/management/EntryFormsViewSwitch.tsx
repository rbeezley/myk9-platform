import { Link, useLocation } from 'react-router-dom';
import { useWaitlistViewChoice } from '@/features/waiting-for-you/useWaitlistWaiting';
import { cn } from '@/lib/utils';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { ENTRY_LIST_LABELS, getEntryListHref } from './entryManagementViews';
import { getCheckInDeskHref } from './checkInDesk/checkInDeskRoutes';

/**
 * Entry Forms' views, always in reach (MYK9-3588): the forms, the Check-in desk and, for a show
 * with a waitlist or a draw, the Waitlist (MYK9-3712). Links, so the browser's Back works and each
 * view can be bookmarked.
 */
export function EntryFormsViewSwitch({
  showId,
  current,
  className,
}: {
  showId: string;
  current: 'forms' | 'check-in' | 'waitlist';
  className?: string;
}) {
  const { search } = useLocation();
  const waitlist = useWaitlistViewChoice(showId);
  const views: Array<{ id: typeof current; label: string; to: string; count?: number }> = [
    {
      id: 'forms',
      label: 'Entry forms',
      to: getEntryManagementHref({ showId }),
    },
    { id: 'check-in', label: ENTRY_LIST_LABELS['check-in'], to: getCheckInDeskHref({ showId }) },
  ];
  if (waitlist.offered || current === 'waitlist') {
    views.push({
      id: 'waitlist',
      label: ENTRY_LIST_LABELS.waitlist,
      to: getEntryListHref(showId, 'waitlist'),
      count: waitlist.waiting,
    });
  }

  return (
    <nav
      aria-label="Entry Forms views"
      className={cn('flex w-fit max-w-full gap-1 rounded-lg border bg-muted p-1', className)}
    >
      {views.map(view => (
        <Link
          key={view.id}
          // Tapping the view you are on keeps its queue, search and filter.
          to={view.id === current ? { search } : view.to}
          aria-current={view.id === current ? 'page' : undefined}
          className={cn(
            'flex min-h-11 min-w-0 flex-auto items-center justify-center rounded-md px-2 text-center text-sm font-medium leading-tight sm:px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            view.id === current
              ? 'bg-card text-foreground shadow-card ring-1 ring-input'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {view.label}
          {!!view.count && (
            <span className="ml-1.5 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
              {view.count}
              <span className="sr-only"> waiting</span>
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
