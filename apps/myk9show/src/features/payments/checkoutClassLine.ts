import { formatEntryDate } from '@/lib/format/dates';

/**
 * MYK9-3798: one class on the checkout success page. The stored name usually states the level
 * already ("Interior Novice B"), and the day tells apart a class the show runs twice.
 */
export function checkoutClassLine(entry: {
  class_name: string;
  class_level: string | null;
  trial_date: string | null;
}): string {
  const { class_name: name, class_level: level } = entry;
  const withLevel =
    level && !name.toLowerCase().includes(level.toLowerCase()) ? `${name} - ${level}` : name;
  return [withLevel, formatEntryDate(entry.trial_date)].filter(Boolean).join(' · ');
}
