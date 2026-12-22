import type { ShowStatus } from './types';
import { toLocalDate } from '@/utils/date-format';

/** Get club initials for logo fallback display */
export const getClubInitials = (name: string): string => {
  return name
    .split(' ')
    .filter(Boolean)
    .map(word => word[0].toUpperCase())
    .join('')
    .slice(0, 2);
};

/** Determine show status based on cancellation, date and whether it is upcoming */
export const getShowStatus = (date: string, isUpcoming: boolean, cancelled = false): ShowStatus => {
  if (cancelled) return { status: 'cancelled', label: 'Cancelled' };

  const showDate = toLocalDate(date);
  const today = new Date();
  const daysUntil = Math.ceil((showDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  if (!isUpcoming) return { status: 'completed', label: 'Completed' };
  if (daysUntil > 30) return { status: 'registration', label: 'Entries Open' };
  if (daysUntil > 0) return { status: 'upcoming', label: 'Upcoming' };
  return { status: 'upcoming', label: 'This Week' };
};
