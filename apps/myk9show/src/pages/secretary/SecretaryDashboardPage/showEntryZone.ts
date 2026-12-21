import { getTrialTimezone } from '@/features/registries';

/**
 * MYK9-3315: the one rule for "which zone is this show's entry window in", shared by the Upcoming
 * card and the Needs attention strip so they cannot disagree. The zone stamped on the show wins,
 * else the first trial's; with neither, the fallback zone counts only once the trials sync has
 * finished (`trialsReady`), and until then the answer is null: make no claim rather than a wrong
 * one. Every candidate goes through `getTrialTimezone`, so an invalid stored zone falls back
 * instead of throwing a RangeError in the date math.
 */
export function resolveShowEntryZone(
  stampedZone: string | undefined,
  firstTrial: { id?: string; timezone?: string | null } | undefined,
  trialsReady: boolean
): string | null {
  if (stampedZone) return getTrialTimezone({ timezone: stampedZone });
  if (firstTrial) return getTrialTimezone(firstTrial);
  return trialsReady ? getTrialTimezone(undefined) : null;
}
