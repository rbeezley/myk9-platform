import { Link } from 'react-router-dom';
import { getJudgeLimitsHref } from '@/components/entries/management/entryManagementViews';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import type { JudgeDayCapacity } from '@/types/waitlist-types';
import { OVER_LIMIT_EXPLANATION, overLimitLabel } from '@/utils/overLimitLabel';
import { pluralize } from '@/utils/pluralize';

/** DOM id of a judge-day's card, so the selected view can return to it. */
export const judgeDayCardId = (judgeId: string, showDate: string) =>
  `judge-day-card-${judgeId}-${showDate}`;

interface JudgeCapacityOverviewProps {
  judgeDays: JudgeDayCapacity[];
  capacityShowId?: string;
  onViewWaitList: (judgeId: string, showDate: string) => void;
}

function getBarColor(confirmedCount: number, capacity: number): string {
  const pct = capacity > 0 ? (confirmedCount / capacity) * 100 : 0;
  if (pct >= 90) return 'bg-red-500';
  if (pct >= 70) return 'bg-amber-400';
  return 'bg-green-500';
}

export function JudgeCapacityOverview({
  judgeDays,
  onViewWaitList,
  capacityShowId,
}: JudgeCapacityOverviewProps) {
  if (judgeDays.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">No judge-day assignments found for this show.</p>
    );
  }

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-4">
      {judgeDays.map(day => {
        const fillPct =
          day.capacity > 0 ? Math.min(100, (day.confirmedCount / day.capacity) * 100) : 0;
        const barColor = getBarColor(day.confirmedCount, day.capacity);
        const isFull = day.availableSpots === 0;
        const overLimit = overLimitLabel(day.confirmedCount, day.capacity);

        return (
          <Card
            key={`${day.judgeId}-${day.showDate}`}
            id={judgeDayCardId(day.judgeId, day.showDate)}
            className="[container-type:inline-size]"
          >
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                {/* F20: the card was titled with a bare person name, so "Test Judge
                    -- 1 / 125 entries" read as an exhibitor with 125 entries rather
                    than a judge-day capacity. Say what the name is. */}
                <CardTitle className="text-base leading-tight">
                  <span className="text-muted-foreground block text-xs font-medium tracking-wide uppercase">
                    Judge
                  </span>
                  {day.judgeName}
                </CardTitle>
                {isFull && (
                  <Badge variant="destructive" className="shrink-0">
                    Full
                  </Badge>
                )}
              </div>
              <p className="text-muted-foreground text-sm">{formatWeekdayMonthDay(day.showDate)}</p>
            </CardHeader>

            <CardContent className="grid gap-x-8 gap-y-3 pb-6 [@container(min-width:40rem)]:grid-cols-2">
              <div className="space-y-3">
                <div>
                  <div className="mb-1 flex flex-wrap justify-between gap-x-3 text-sm">
                    <span className="font-medium">
                      {day.confirmedCount} / {day.capacity}{' '}
                      {pluralize(day.capacity, 'entry', 'entries')}
                    </span>
                    {overLimit ? (
                      <span className="text-destructive font-medium">{overLimit}</span>
                    ) : (
                      <span className="text-muted-foreground">
                        {day.availableSpots} spot{day.availableSpots !== 1 ? 's' : ''} available
                      </span>
                    )}
                  </div>
                  {overLimit && (
                    <p className="text-muted-foreground mb-1 text-xs">{OVER_LIMIT_EXPLANATION}</p>
                  )}
                  <div className="bg-muted h-2 w-full overflow-hidden rounded-full">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${fillPct}%` }}
                      role="progressbar"
                      aria-valuenow={day.confirmedCount}
                      aria-valuemin={0}
                      aria-valuemax={day.capacity}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {day.waitlistCount > 0 && (
                    <Badge variant="secondary">{day.waitlistCount} on waitlist</Badge>
                  )}
                  {day.mailInReserved > 0 && (
                    <span className="text-muted-foreground text-xs">
                      {day.mailInReserved} mail-in reserved
                    </span>
                  )}
                </div>
              </div>
              <div className="space-y-3">
                {capacityShowId && (
                  <Button asChild variant="link" size="touch" className="w-full">
                    <Link
                      to={getJudgeLimitsHref(capacityShowId)}
                      aria-label={`Change the entry limit for ${day.judgeName}`}
                    >
                      Change entry limit
                    </Link>
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="touch"
                  className="w-full"
                  id={`${judgeDayCardId(day.judgeId, day.showDate)}-view`}
                  onClick={() => onViewWaitList(day.judgeId, day.showDate)}
                >
                  View Waitlist
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
