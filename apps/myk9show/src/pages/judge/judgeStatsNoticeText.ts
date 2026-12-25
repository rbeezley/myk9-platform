import type { QualificationsReadState } from '@/features/judges/qualificationsReadState';

/** The one line above My Stats when a figure is missing or old, or null when all is well. */
export function judgeStatsNoticeText({
  states,
  isOnline,
  noPersonRecord,
}: {
  states: QualificationsReadState[];
  isOnline: boolean;
  noPersonRecord: boolean;
}): string | null {
  const missing = states.filter(state => state === 'unavailable').length;
  const stale = states.includes('stale');
  if (!missing && !stale) return null;
  if (noPersonRecord) {
    return "Your account isn't linked to a person record, so there are no stats to load. Contact support if this looks wrong.";
  }

  const problem = !missing
    ? "Couldn't refresh your stats. Showing what loaded last."
    : missing === states.length
      ? "Couldn't load your stats."
      : stale
        ? "Couldn't load some of your stats, and the rest may be out of date."
        : "Couldn't load some of your stats.";

  return isOnline
    ? `${problem} Check your connection and try again.`
    : `${problem} You're offline, so this will catch up when you reconnect.`;
}
