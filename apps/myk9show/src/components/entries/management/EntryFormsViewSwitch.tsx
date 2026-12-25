import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { ENTRY_LIST_LABELS } from './entryManagementViews';
import { getCheckInDeskHref } from './checkInDesk/checkInDeskRoutes';

/**
 * Entry Forms' two views, always in reach (MYK9-3588): the forms and the Check-in desk. Links, so
 * the browser's Back works and either view can be bookmarked.
 */
export function EntryFormsViewSwitch({
  showId,
  current,
  className,
}: {
  showId: string;
  current: 'forms' | 'check-in';
  className?: string;
}) {
  const { search } = useLocation();
  const views = [
    {
      id: 'forms',
      label: 'Entry forms',
      to: getEntryManagementHref({ showId }),
    },
    { id: 'check-in', label: ENTRY_LIST_LABELS['check-in'], to: getCheckInDeskHref({ showId }) },
  ] as const;

  return (
    <nav
      aria-label="Entry Forms views"
      className={cn(
        'flex w-fit max-w-full flex-wrap gap-1 rounded-lg border bg-muted p-1',
        className
      )}
    >
      {views.map(view => (
        <Link
          key={view.id}
          // Tapping the view you are on keeps its queue, search and filter.
          to={view.id === current ? { search } : view.to}
          aria-current={view.id === current ? 'page' : undefined}
          className={cn(
            'flex min-h-11 flex-auto items-center justify-center rounded-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            view.id === current
              ? 'bg-card text-foreground shadow-card ring-1 ring-input'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {view.label}
        </Link>
      ))}
    </nav>
  );
}
