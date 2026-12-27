import { addDays, startOfDay } from 'date-fns';

export type UrgencyBucket = 'overdue' | 'today' | 'this-week' | 'future';

/**
 * Parse a date-only string (YYYY-MM-DD) without timezone shift.
 * new Date('2024-03-15') is treated as UTC midnight, which can shift
 * to the previous day in negative-UTC-offset timezones.
 * We parse year/month/day explicitly and use local Date constructor.
 */
export function parseDateOnly(dateStr: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return null;
  const [, y, m, d] = match;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  if (isNaN(date.getTime())) return null;
  return date;
}

export function getUrgency(dueDate: Date, today: Date): UrgencyBucket {
  const due = startOfDay(dueDate);
  const t = startOfDay(today);
  const sevenDays = addDays(t, 7);

  if (due < t) return 'overdue';
  if (due.getTime() === t.getTime()) return 'today';
  if (due <= sevenDays) return 'this-week';
  return 'future';
}
