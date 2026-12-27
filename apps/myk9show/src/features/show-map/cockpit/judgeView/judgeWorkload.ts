/**
 * One judge's entries on one day against the daily limit (MYK9-3662). The server's figure counts
 * held spots, so it is the base; classes moved on or off that judge since it was read (a write
 * that has not synced yet, or the classes about to be assigned) are added or taken away.
 */
import type { JudgeDayCapacity } from '@/types/waitlist-types';
import { overLimitCount } from '@/utils/overLimitLabel';

export interface LoadClass {
  entryCount: number;
  cancelled: boolean;
}

export interface JudgeDayLoad {
  entries: number;
  /** Null when the limit cannot be read (offline): the count shows with no limit. */
  limit: number | null;
  waiting: number;
  full: boolean;
  over: number;
}

export function judgeDayLoad({
  classIds,
  addedClassIds = [],
  classById,
  serverDay,
  figuresCurrent,
  defaultLimit,
}: {
  /** The classes this judge has on the day, as this device holds them. */
  classIds: readonly string[];
  /** Classes about to be given to the judge. */
  addedClassIds?: readonly string[];
  classById: ReadonlyMap<string, LoadClass>;
  serverDay: JudgeDayCapacity | undefined;
  figuresCurrent: boolean;
  defaultLimit: number | null;
}): JudgeDayLoad {
  const local = new Set([...classIds, ...addedClassIds]);
  const sum = (ids: Iterable<string>) => {
    let total = 0;
    for (const id of ids) {
      const cls = classById.get(id);
      if (cls && !cls.cancelled) total += cls.entryCount;
    }
    return total;
  };
  const server = figuresCurrent ? serverDay : undefined;
  let entries: number;
  if (server) {
    const counted = new Set(server.classIds);
    entries = Math.max(
      0,
      server.confirmedCount +
        sum([...local].filter(id => !counted.has(id))) -
        sum([...counted].filter(id => !local.has(id)))
    );
  } else {
    entries = sum(local);
  }
  const limit = server ? server.capacity : figuresCurrent ? defaultLimit : null;
  return {
    entries,
    limit,
    waiting: server?.waitlistCount ?? 0,
    full: limit !== null && entries >= limit,
    over: limit === null ? 0 : overLimitCount(entries, limit),
  };
}
