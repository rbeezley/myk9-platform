/**
 * "How full" (MYK9-3712): each judge-day against its limit, then the whole show's. Limits are set
 * in Edit show, Entry limits (MYK9-3700), which this links to.
 */

import { Link } from 'react-router-dom';
import { getJudgeLimitsHref } from '@/components/entries/management/entryManagementViews';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import { useShowStore } from '@/store/showStore';
import type { JudgeDayCapacity } from '@/types/waitlist-types';
import { OVER_LIMIT_EXPLANATION, overLimitLabel } from '@/utils/overLimitLabel';
import { pluralize } from '@/utils/pluralize';

/** DOM id of a judge-day's row, so the selected view can return to it. */
export const judgeDayCardId = (judgeId: string, showDate: string) =>
  `judge-day-card-${judgeId}-${showDate}`;

interface HowFullCardProps {
  showId: string;
  judgeDays: JudgeDayCapacity[];
  onViewWaitList: (judgeId: string, showDate: string) => void;
}

/** Says what the show-wide limit is; nothing until the show is loaded, so never "none" unread. */
function WholeShowLine({ showId }: { showId: string }) {
  const show = useShowStore(state => state.shows.find(candidate => candidate.id === showId));
  if (!show) return null;
  const limit = show.maxTotalEntries;
  return (
    <p className="px-4 py-3 text-sm text-muted-foreground" data-testid="show-entry-limit-line">
      Whole show: {limit ? `${limit} ${pluralize(limit, 'entry', 'entries')}` : 'no limit'}
    </p>
  );
}

export function HowFullCard({ showId, judgeDays, onViewWaitList }: HowFullCardProps) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b py-2">
        <CardTitle className="text-base">How full</CardTitle>
        <Link
          to={getJudgeLimitsHref(showId)}
          className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline"
        >
          Change limits
        </Link>
      </CardHeader>
      <CardContent className="divide-y p-0">
        {judgeDays.map(day => {
          const id = judgeDayCardId(day.judgeId, day.showDate);
          const full = day.availableSpots === 0;
          const over = overLimitLabel(day.confirmedCount, day.capacity);
          const percent =
            day.capacity > 0 ? Math.min(100, (day.confirmedCount / day.capacity) * 100) : 0;
          const date = formatWeekdayMonthDay(day.showDate);
          return (
            <div key={id} id={id}>
              <button
                type="button"
                id={`${id}-view`}
                aria-label={`Show who is waiting for ${day.judgeName}, ${date}`}
                aria-describedby={`${id}-figures ${id}-notes ${id}-over`}
                onClick={() => onViewWaitList(day.judgeId, day.showDate)}
                className="block min-h-11 w-full px-4 py-3 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span>
                    <span className="font-semibold">{day.judgeName}</span>
                    <span className="text-muted-foreground"> · {date}</span>
                  </span>
                  <span className="text-sm" id={`${id}-figures`}>
                    {day.confirmedCount} of {day.capacity}
                    {full && <span className="font-semibold text-destructive"> · Full</span>}
                  </span>
                </span>
                <span
                  className="mt-2 block h-2 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label={`${day.judgeName}, ${date}`}
                  aria-valuenow={day.confirmedCount}
                  aria-valuemin={0}
                  aria-valuemax={day.capacity}
                >
                  <span
                    className={`block h-full rounded-full ${full ? 'bg-destructive' : 'bg-primary'}`}
                    style={{ width: `${percent}%` }}
                  />
                </span>
                {(day.waitlistCount > 0 || day.mailInReserved > 0 || over) && (
                  <span id={`${id}-notes`} className="mt-1 block text-sm text-muted-foreground">
                    {[
                      day.waitlistCount > 0 ? `${day.waitlistCount} waiting` : null,
                      day.mailInReserved > 0 ? `${day.mailInReserved} mail-in reserved` : null,
                      over,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
                {over && (
                  <span id={`${id}-over`} className="block text-xs text-muted-foreground">
                    {OVER_LIMIT_EXPLANATION}
                  </span>
                )}
              </button>
            </div>
          );
        })}
        <WholeShowLine showId={showId} />
      </CardContent>
    </Card>
  );
}
