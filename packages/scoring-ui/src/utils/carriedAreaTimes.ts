/**
 * Saved area times beyond the sheet's current areas (MYK9-2927): a flexible class changed from two
 * areas to one after the dog ran keeps its area 2 time through a correction.
 *
 * The server (entries_refuse_invalid_qualified) refuses a Qualified whose retired-area time is over
 * the limit it holds that area to, except when the result is not Qualified, or when a Qualified
 * correction leaves the result and every time as saved. A carried time is kept in those cases;
 * otherwise only while it fits that limit, or the save would be refused for it. One that does not
 * fit is dropped, as the sheet did before it carried any.
 */
import { parseDuration } from '@myk9/core';
import type { AreaScore, ResolvedClassRules, ScoreData } from '../types';

export function secondsOf(time: string | undefined): number {
  const parsed = time ? parseDuration(time, 'search') : null;
  return parsed?.ok ? parsed.seconds : 0;
}

/** Positions line up with the stored columns: index >= areas.length is a carried time. */
export function carriedAreaTimes(
  existingScore: ScoreData | undefined,
  areas: Pick<AreaScore, 'time'>[],
  qualifying: string,
  rules: Pick<ResolvedClassRules, 'maxTimeSeconds' | 'storedAreaMaxTimeSeconds'>
): string[] {
  const saved = existingScore?.areaTimes ?? [];
  const timesUnchanged =
    existingScore?.resultText === 'Q' &&
    areas.every((area, i) => secondsOf(area.time) === secondsOf(saved[i]));
  const serverSkipsLimitCheck = qualifying !== 'Q' || timesUnchanged;
  return saved.slice(areas.length).map((time, i) => {
    const limit = rules.storedAreaMaxTimeSeconds?.[areas.length + i] ?? rules.maxTimeSeconds;
    const fits = serverSkipsLimitCheck || limit <= 0 || secondsOf(time) <= limit;
    return time && fits ? time : '';
  });
}
