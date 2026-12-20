import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import ReactDOMServer from 'react-dom/server';
import { ChevronDown, ChevronRight, MoreHorizontal, Printer, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { queryKeys } from '@/lib/queryClient';
import { renderReportToHtml } from '@/lib/reports/reportRenderer';
import { printIframe } from '@/pages/secretary/ReportsPage/reportPreviewUtils';
import { useOnlineStatus } from '@/lib/networkUtils';
import { getShowActivity } from './api';
import { ACTIVITY_FILTERS, visibleActivity } from './describe';
import { ShowActivityReport } from './ShowActivityReport';
import { ShowActivityTable } from './ShowActivityTable';
import { SHOW_ACTIVITY_LIMIT } from './types';

interface ShowActivitySectionProps {
  showId: string;
  showName: string;
  /** The show's IANA time zone; every time prints in it. */
  timeZone: string;
  /** The outer box; Details' Tools & logs list draws it as a divided row instead (MYK9-3253). */
  className?: string;
}

/**
 * MYK9-1948: what happened on the show, on the Details tab (owner decision, 2026-12-08: a section
 * inside Details, not a Reports page or a new tab). Closed until opened, and it reads nothing
 * until then. Read-only: it shows records other features already keep and writes none. The
 * route admits show managers only, and the server function refuses anyone else.
 *
 * MYK9-3253: the lines show as a native table in the app's theme, with a search box and the
 * kind filter. Print (under More) prints a hidden frame built from the same rows, filter and
 * search, so what is shown is what prints.
 */
export function ShowActivitySection({
  showId,
  showName,
  timeZone,
  className = 'rounded-md border bg-card',
}: ShowActivitySectionProps) {
  const [open, setOpen] = useState(false);
  // When this section was last opened. Only a read that finished after that may show or print.
  const [openedAt, setOpenedAt] = useState(0);
  const [filter, setFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const frameRef = useRef<HTMLIFrameElement>(null);
  const isOnline = useOnlineStatus();
  const query = useQuery({
    queryKey: queryKeys.showActivityTimeline(showId),
    queryFn: () => getShowActivity(showId),
    enabled: open,
    // A record, never a cached answer.
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });

  // Rows cached from an earlier open (the observer outlives a collapse) are not a current read.
  const hasFreshRead = query.isSuccess && query.dataUpdatedAt >= openedAt;
  const readyRows = open && hasFreshRead && !query.isFetching && !query.isError ? query.data : null;
  const shownRows = useMemo(
    () => (readyRows ? visibleActivity(readyRows, filter, search) : []),
    [readyRows, filter, search]
  );

  const srcDoc = useMemo(() => {
    // Never a frame to read or print while the rows are being replaced, stale, or the read failed.
    if (!open || !hasFreshRead || query.isFetching || query.isError) return null;
    return renderReportToHtml(
      ReactDOMServer.renderToStaticMarkup(
        <ShowActivityReport
          showId={showId}
          showName={showName}
          filter={filter}
          search={search}
          showActivity={{ data: query.data ?? [], isError: false, timeZone }}
        />
      )
    );
  }, [
    open,
    hasFreshRead,
    query.isFetching,
    query.isError,
    query.data,
    showId,
    showName,
    filter,
    search,
    timeZone,
  ]);

  return (
    <Collapsible
      open={open}
      onOpenChange={next => {
        if (next) setOpenedAt(Date.now());
        setOpen(next);
      }}
      className={className}
    >
      <CollapsibleTrigger className="min-h-12 px-4 py-3">
        <span className="flex items-center gap-2">
          {open ? (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          )}
          Show activity
        </span>
        <span className="hidden text-sm font-normal text-muted-foreground sm:inline">
          Who did what, and when
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="space-y-3 px-4">
          {!isOnline && !hasFreshRead ? (
            <p role="status" className="text-sm text-muted-foreground">
              Show activity needs a connection. Reconnect, then open this section again.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
                  <label htmlFor="show-activity-search" className="text-xs font-medium">
                    Search activity
                  </label>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="show-activity-search"
                      type="search"
                      value={search}
                      onChange={event => setSearch(event.target.value)}
                      placeholder="Dog, class or person"
                      className="h-11 pl-9"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="show-activity-filter" className="text-xs font-medium">
                    Show
                  </label>
                  <Select value={filter} onValueChange={value => setFilter(value ?? 'all')}>
                    <SelectTrigger id="show-activity-filter" className="h-11 w-full sm:w-[200px]">
                      <SelectValue>
                        {ACTIVITY_FILTERS.find(f => f.value === filter)?.label}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {ACTIVITY_FILTERS.map(f => (
                        <SelectItem key={f.value} value={f.value}>
                          {f.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline" className="min-h-11 gap-2">
                      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      More
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[200px]">
                    <DropdownMenuItem
                      className="min-h-11"
                      disabled={srcDoc === null}
                      onClick={() => printIframe(frameRef)}
                    >
                      <Printer aria-hidden="true" />
                      Print activity
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {query.isError && !query.isFetching ? (
                <div role="alert" className="space-y-2 text-sm">
                  <p>
                    We couldn&apos;t load this show&apos;s activity. Nothing is shown or printed.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    onClick={() => void query.refetch()}
                  >
                    Try again
                  </Button>
                </div>
              ) : readyRows === null ? (
                <p role="status" className="text-sm text-muted-foreground">
                  Loading show activity…
                </p>
              ) : (
                <>
                  {readyRows.length >= SHOW_ACTIVITY_LIMIT && (
                    <p role="status" className="text-sm text-muted-foreground">
                      Showing the newest {SHOW_ACTIVITY_LIMIT.toLocaleString('en-US')} events. Older
                      matches may exist.
                    </p>
                  )}
                  {shownRows.length === 0 ? (
                    <p role="status" className="text-sm text-muted-foreground">
                      {readyRows.length === 0
                        ? 'Nothing has been recorded for this show yet.'
                        : 'No activity matches this search or filter.'}
                    </p>
                  ) : (
                    <ShowActivityTable showId={showId} rows={shownRows} timeZone={timeZone} />
                  )}
                  {srcDoc !== null && (
                    // Print only: never seen, never focused; the table above is what people read.
                    <iframe
                      ref={frameRef}
                      title="Show activity printout"
                      srcDoc={srcDoc}
                      aria-hidden="true"
                      tabIndex={-1}
                      className="pointer-events-none fixed -left-[10000px] top-0 h-px w-px opacity-0"
                    />
                  )}
                </>
              )}
            </>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
