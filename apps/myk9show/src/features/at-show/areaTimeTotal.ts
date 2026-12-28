/**
 * A max time that every search area of a class shares (MYK9-3692). ASCA lets an
 * Advanced or Excellent Interior run as two areas, and the two times together may
 * not pass the class's 5:00 or 6:00 (rules §7.7.1 D, §8.7.1 D). ringside_update_class
 * enforces the same total server-side.
 *
 * The total comes from this table, not from the max-time rule cached on the class:
 * a device synced before the total existed, or with no rule yet, must still hold
 * to it offline.
 */
import { getTrialRegistry } from '@/features/registries';
import { replicatedTrialsTable } from '@/services/replication';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';

const AREA_TIME_TOTALS: Readonly<Record<string, number>> = {
  'ASCA|Interior|Advanced': 300,
  'ASCA|Interior|Excellent': 360,
};

/**
 * The most this class's areas may add up to; undefined when they share no total,
 * 'unknown' when this device cannot yet tell which registry the class is in.
 */
export async function classAreaTimeTotal(
  cls: Pick<ReplicatedClass, 'trialId' | 'element' | 'level'>
): Promise<number | undefined | 'unknown'> {
  const suffix = `|${cls.element ?? ''}|${cls.level ?? ''}`;
  if (!Object.keys(AREA_TIME_TOTALS).some(key => key.endsWith(suffix))) return undefined;
  const trial = cls.trialId ? await replicatedTrialsTable.getTrialById(cls.trialId) : null;
  if (!trial) return 'unknown';
  return AREA_TIME_TOTALS[`${getTrialRegistry(trial).id}${suffix}`];
}

/**
 * The seconds a class's areas add up to. An area with no time of its own runs area
 * 1's, as the scoresheet does.
 */
export function areaTimeTotalSeconds(cls: ReplicatedClass): number {
  const areas = cls.areaCount ?? cls.area_count ?? 1;
  const first = cls.timeLimitSeconds ?? cls.time_limit_seconds ?? 0;
  const second = cls.timeLimitArea2Seconds ?? cls.time_limit_area2_seconds ?? first;
  const third = cls.timeLimitArea3Seconds ?? cls.time_limit_area3_seconds ?? first;
  return first + (areas >= 2 ? second : 0) + (areas >= 3 ? third : 0);
}

/**
 * The area-count write for a class. A count whose areas would add up past the shared
 * total also clears the saved times, so the judge is asked for them again.
 */
export function areaCountUpdates(
  cls: ReplicatedClass,
  areaCount: number,
  totalSeconds: number | undefined
): Partial<ReplicatedClass> {
  if (!totalSeconds || areaTimeTotalSeconds({ ...cls, areaCount }) <= totalSeconds) {
    return { areaCount };
  }
  return {
    areaCount,
    timeLimitSeconds: undefined,
    time_limit_seconds: undefined,
    timeLimitArea2Seconds: undefined,
    time_limit_area2_seconds: undefined,
    timeLimitArea3Seconds: undefined,
    time_limit_area3_seconds: undefined,
  };
}
