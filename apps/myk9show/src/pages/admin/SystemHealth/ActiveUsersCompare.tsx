/** Peak-by-day and by-show lists under the chart; picking a row charts it (MYK9-3023, MYK9-3351). */
import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatTime, formatWeekdayMonthDay } from '@/lib/format/dates';
import type { PresenceSummary } from '@/features/admin-system-health/usePresenceSummary';

const HEADING = 'text-xs font-medium uppercase tracking-wide text-muted-foreground';
const ROW =
  'flex min-h-11 w-full items-center gap-3 px-2 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Central, the same zone the daily peaks are grouped by. */
const clockTime = (at: number | string) => formatTime(new Date(at), 'America/Chicago');

export function ActiveUsersCompare({
  summary,
  day,
  showId,
  onPickDay,
  onPickShow,
}: {
  summary: PresenceSummary;
  day: string | null;
  showId: string | null;
  onPickDay: (day: string) => void;
  onPickShow: (showId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const days = summary.days.slice(0, 7);
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <div className="border-t border-border pt-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Chevron aria-hidden className="size-4" />
        Compare days and shows
      </button>
      {open && (
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h3 className={HEADING}>Peak online at once, by day</h3>
            {days.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">
                No activity recorded yet. The first counts appear within a few minutes of use.
              </p>
            ) : (
              <ul className="mt-1 flex flex-col divide-y divide-border">
                {days.map(d => (
                  <li key={d.day}>
                    <button
                      type="button"
                      aria-current={d.day === day ? 'true' : undefined}
                      onClick={() => onPickDay(d.day)}
                      className={cn(ROW, d.day === day && 'bg-muted font-medium')}
                    >
                      <span className="flex-1">
                        {formatWeekdayMonthDay(d.day)}
                        {d.day === day && ' (charted)'}
                      </span>
                      <span className="font-mono tabular-nums">{d.peak_users}</span>
                      <span className="text-xs text-muted-foreground">
                        {d.peak_users > 0 ? `at ${clockTime(d.peak_at)}` : 'quiet'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className={HEADING}>By show, last 30 days: peak against people entered</h3>
            {summary.shows.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">
                No show has recorded activity yet.
              </p>
            ) : (
              <ul className="mt-1 flex flex-col divide-y divide-border">
                {summary.shows.map(s => (
                  <li key={s.show_id}>
                    <button
                      type="button"
                      aria-current={s.show_id === showId ? 'true' : undefined}
                      onClick={() => onPickShow(s.show_id)}
                      className={cn(ROW, 'block', s.show_id === showId && 'bg-muted')}
                    >
                      <span className="block font-medium">
                        {s.name}
                        {s.show_id === showId && ' (charted)'}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {s.entered_people} {s.entered_people === 1 ? 'person' : 'people'} entered,
                        up to {s.peak_users} online at once
                        {s.entered_people > 0 &&
                          ` (${Math.round((s.peak_users / s.entered_people) * 100)}% of entered)`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
