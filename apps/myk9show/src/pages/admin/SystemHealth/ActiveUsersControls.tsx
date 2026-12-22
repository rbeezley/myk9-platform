/** Day, show and time-range controls for the "Active users" chart (MYK9-3351). */
import { useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { shiftDay, type PresenceRange } from '@/features/admin-system-health/presenceDay';
import { calendarDateLocal } from '@/utils/calendarDate';
import { formatWeekdayMonthDay } from '@/lib/format/dates';

/** How long the samples are kept (sample_app_presence prunes the rest). */
const KEPT_DAYS = 90;
const ALL_SHOWS = 'all';

/** The calendar works in the viewer's own zone, so build the day from its parts. */
function calendarDate(day: string): Date {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function ActiveUsersControls({
  day,
  today,
  onDay,
  shows,
  showId,
  onShow,
  ranges,
  range,
  onRange,
  asTable,
  onAsTable,
}: {
  day: string;
  today: string;
  onDay: (day: string | null) => void;
  shows: { show_id: string; name: string }[];
  showId: string | null;
  onShow: (showId: string | null) => void;
  ranges: { id: PresenceRange; label: string }[];
  range: PresenceRange;
  onRange: (range: PresenceRange) => void;
  asTable: boolean;
  onAsTable: (asTable: boolean) => void;
}) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const firstDay = shiftDay(today, 1 - KEPT_DAYS);
  const pick = (next: string) => onDay(next >= today ? null : next);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          className="size-11"
          aria-label="Previous day"
          disabled={day <= firstDay}
          onClick={() => pick(shiftDay(day, -1))}
        >
          <ChevronLeft aria-hidden className="size-4" />
        </Button>
        <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              className="min-h-11"
              aria-label={`Choose a date, ${formatWeekdayMonthDay(day)}`}
            >
              {formatWeekdayMonthDay(day)}
              <CalendarIcon aria-hidden className="ml-2 size-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="single"
              selected={calendarDate(day)}
              defaultMonth={calendarDate(day)}
              disabled={{ before: calendarDate(firstDay), after: calendarDate(today) }}
              onSelect={date => {
                if (date) pick(calendarDateLocal(date));
                setCalendarOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
        <Button
          variant="outline"
          size="icon"
          className="size-11"
          aria-label="Next day"
          disabled={day >= today}
          onClick={() => pick(shiftDay(day, 1))}
        >
          <ChevronRight aria-hidden className="size-4" />
        </Button>
        <Button variant="outline" className="min-h-11" onClick={() => onDay(null)}>
          Today
        </Button>
        <Select
          value={showId ?? ALL_SHOWS}
          onValueChange={value => onShow(value === ALL_SHOWS ? null : value)}
        >
          <SelectTrigger aria-label="Show" className="min-h-11 w-auto max-w-full gap-2">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_SHOWS}>All shows</SelectItem>
            {shows.map(show => (
              <SelectItem key={show.show_id} value={show.show_id}>
                {show.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          className="min-h-11 sm:ml-auto"
          onClick={() => onAsTable(!asTable)}
        >
          {asTable ? 'Show as chart' : 'Show as table'}
        </Button>
      </div>
      {!asTable && ranges.length > 1 && (
        <div role="group" aria-label="Time range" className="flex flex-wrap gap-1.5">
          {ranges.map(option => (
            <Button
              key={option.id}
              variant={option.id === range ? 'default' : 'outline'}
              className="min-h-11"
              aria-pressed={option.id === range}
              onClick={() => onRange(option.id)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
