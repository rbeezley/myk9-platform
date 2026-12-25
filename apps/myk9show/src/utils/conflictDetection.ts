import { resolveClaim } from '@myk9/ringside/run-queue';
import type { ShowEntry } from '@/store/entry-store-types';
import { dogsAheadInClass, hasRunOrder } from './showEntryRunQueue';

/** `classes.status` as the database stores a running class, not the display label. */
export const STORED_CLASS_IN_PROGRESS = 'in_progress';

export interface ConflictInfo {
  className: string;
  dogsAhead: number;
}

export interface ClassContext {
  classId: string;
  className: string;
  status: string;
  entries: ShowEntry[];
  /** MYK9-1970: `classes.scores_on_paper` (null = follows the show) and the show's switch. */
  scoresOnPaper?: boolean | null | undefined;
  showUsesDeviceScoring?: boolean | null | undefined;
}

/**
 * Scan other in-progress classes for the same dog.
 * Returns conflict info for each class where the dog is within leadDogs range.
 *
 * `dogsAhead` is the shared run-queue count (`dogsAheadInClass`), the same
 * number the entry list pill and the "your turn" push notification report — it
 * counts the dogs still waiting ahead of this one and excludes the dog in the
 * ring. It used to be measured *from* the in-ring dog here, which made the
 * conflict label disagree by one with every other surface.
 */
export function detectConflicts(
  dogId: string,
  currentClassId: string,
  allClasses: ClassContext[],
  leadDogs: number
): ConflictInfo[] {
  const conflicts: ConflictInfo[] = [];

  for (const cls of allClasses) {
    if (cls.classId === currentClassId) continue;
    if (cls.status !== STORED_CLASS_IN_PROGRESS) continue;
    // A paper class has no countdown, so it makes no conflict (MYK9-1970).
    if (
      resolveClaim({
        classOnPaper: cls.scoresOnPaper,
        showUsesDeviceScoring: cls.showUsesDeviceScoring,
        unknown: 'live',
      }) === 'paper'
    ) {
      continue;
    }

    const dogEntry = cls.entries.find(e => e.dogId === dogId && !e.competitionData);
    // No run order: the server reports no place for it and Ringside shows none.
    if (!dogEntry || !hasRunOrder(dogEntry)) continue;

    const dogsAhead = dogsAheadInClass(cls.entries, dogEntry.id);
    if (dogsAhead === null) continue;

    // Same window the push monitor uses: the next `leadDogs` waiting dogs.
    if (dogsAhead < leadDogs) {
      conflicts.push({ className: cls.className, dogsAhead });
    }
  }

  return conflicts;
}
