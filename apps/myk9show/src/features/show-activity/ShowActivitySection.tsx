import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import ReactDOMServer from 'react-dom/server';
import { ChevronDown, ChevronRight, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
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
import { ACTIVITY_FILTERS } from './describe';
import { ShowActivityReport } from './ShowActivityReport';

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
 * What is read is what prints: the list is the report markup in a frame, and Print prints that
 * frame, so there is one renderer.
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

  const srcDoc = useMemo(() => {
    // Never a frame to read or print while the rows are being replaced, stale, or the read failed.
    if (!open || !hasFreshRead || query.isFetching || query.isError) return null;
    return renderReportToHtml(
      ReactDOMServer.renderToStaticMarkup(
        <ShowActivityReport
          showId={showId}
          showName={showName}
          filter={filter}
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
        <span className="text-sm font-normal text-muted-foreground">Who did what, and when</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="space-y-3 px-4">
          {!isOnline && !hasFreshRead ? (
            <p role="status" className="text-sm text-muted-foreground">
              Show activity needs a connection. Reconnect, then open this section again.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="show-activity-filter" className="text-xs font-medium">
                    Show
                  </label>
                  <Select value={filter} onValueChange={value => setFilter(value ?? 'all')}>
                    <SelectTrigger id="show-activity-filter" className="h-11 w-full sm:w-[220px]">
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
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={srcDoc === null}
                  onClick={() => printIframe(frameRef)}
                >
                  <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
                  Print
                </Button>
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
              ) : srcDoc === null ? (
                <p role="status" className="text-sm text-muted-foreground">
                  Loading show activity…
                </p>
              ) : (
                <iframe
                  ref={frameRef}
                  title="Show activity"
                  srcDoc={srcDoc}
                  className="h-[28rem] w-full rounded border bg-white"
                />
              )}
            </>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
