/**
 * The class lines on the Next show card (MYK9-3497): the same classes every day are
 * said once with their dates; days that differ get a line each.
 */
import { formatActivityDate } from '@/features/_shared/dogActivity';
import { toLocalDate } from '@/utils/date-format';

export interface ScheduledClass {
  date: string | null;
  className: string;
}

interface Day {
  date: Date | null;
  label: string | null;
  classes: string[];
}

function groupByDay(entries: ScheduledClass[]): Day[] {
  const days = new Map<string, Day>();
  for (const { date, className } of entries) {
    const label = formatActivityDate(date)?.monthDay ?? null;
    const key = label && date ? date.slice(0, 10) : '';
    const day = days.get(key);
    if (day) day.classes.push(className);
    else {
      days.set(key, {
        date: label && date ? toLocalDate(date) : null,
        label,
        classes: [className],
      });
    }
  }
  return [...days.values()].sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0));
}

const isDayAfter = (later: Date, earlier: Date) => {
  const next = new Date(earlier);
  next.setDate(next.getDate() + 1);
  return next.toDateString() === later.toDateString();
};

/** "Dec 23 to 27" only for an unbroken run; a skipped day is never implied. */
function formatDates(dates: Date[]): string {
  const labels = dates.map((date, i) =>
    i > 0 && date.getMonth() === dates[i - 1].getMonth()
      ? String(date.getDate())
      : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  );
  const unbroken = dates.every((date, i) => i === 0 || isDayAfter(date, dates[i - 1]));
  if (unbroken) {
    const last = dates[dates.length - 1];
    const sameMonth = last.getMonth() === dates[0].getMonth();
    const end = sameMonth
      ? String(last.getDate())
      : last.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return `${labels[0]} to ${end}`;
  }
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

export function describeSchedule(entries: ScheduledClass[]): string[] {
  const days = groupByDay(entries);
  if (days.length <= 1) return [entries.map(entry => entry.className).join(', ')];

  const signature = (day: Day) => JSON.stringify([...day.classes].sort());
  const dates = days.flatMap(day => (day.date ? [day.date] : []));
  if (dates.length === days.length && days.every(day => signature(day) === signature(days[0]))) {
    return [`${days[0].classes.join(', ')}, ${formatDates(dates)}`];
  }
  return days.map(day => {
    const classes = day.classes.join(', ');
    return day.label ? `${day.label}: ${classes}` : classes;
  });
}
