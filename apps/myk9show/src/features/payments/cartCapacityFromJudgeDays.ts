/**
 * MYK9-753: the cart split's inputs, from the server's per-judge-day read.
 *
 * `get_show_class_judge_day_availability` returns one row per (class, confirmed
 * judge day), at most one per class, each with that day's real self-service
 * spots left (`get_judge_day_capacity_live`, the figure payment's
 * `evaluate_entry_capacity` reads), plus the class's own spots left when it
 * has a limit. A class with no confirmed judge has one row with no day. This only regroups those rows:
 *
 *   - `judgeDays`: one bucket per (judge, date) listing every class that takes
 *     a spot on it, so several lines on one judge's day share what is left of it;
 *   - `classSpots`: spots left in each class that has an entry limit, and 0 for any class the
 *     server calls full (a show at its total entry limit fills classes with no limit, MYK9-3355);
 *   - `showSpots`: the show's entry spots left under its total entry limit, shared by every
 *     line in the cart, or null when the show has no limit (MYK9-3355);
 *   - `waitlistClassIds`: every class whose `allow_waitlist` is true. The
 *     server reports the EFFECTIVE value (the class's own setting, else the
 *     show's "Allow wait lists", MYK9-1019), so the cart never resolves it.
 *
 * No count is made here: every number is the server's.
 */

import type { Database } from '@/types/supabase';
import type { CartClassCapacity, CartJudgeDayCapacity } from './cartCapacitySplit';

export type ClassJudgeDayAvailabilityRow =
  Database['public']['Functions']['get_show_class_judge_day_availability']['Returns'][number];

export interface CartCapacityFacts {
  judgeDays: CartJudgeDayCapacity[];
  classSpots: CartClassCapacity[];
  /** MYK9-3355: the show's spots left under its total entry limit; null = no limit. */
  showSpots: number | null;
  waitlistClassIds: string[];
}

export function cartCapacityFromJudgeDays(
  rows: readonly ClassJudgeDayAvailabilityRow[]
): CartCapacityFacts {
  const days = new Map<string, CartJudgeDayCapacity>();
  const classSpots = new Map<string, number>();
  const waitlistClassIds = new Set<string>();
  // The server sends the same figure on every row; a missing column (a database without
  // MYK9-3355) reads as no limit, as it did before. The smallest wins on a disagreement.
  let showSpots: number | null = null;

  for (const row of rows) {
    if (row.allow_waitlist === true) waitlistClassIds.add(row.class_id);
    const showLeft: number | null | undefined = row.show_remaining;
    if (typeof showLeft === 'number') {
      showSpots = showSpots === null ? showLeft : Math.min(showSpots, showLeft);
    }
    // MYK9-3355: a class can be full with no limit of its own, when its show is at its total
    // entry limit; the server then reports class_full, so the class has no spot left.
    if (row.class_full) {
      classSpots.set(row.class_id, 0);
    } else if (row.class_remaining !== null) {
      classSpots.set(row.class_id, row.class_remaining);
    }

    if (!row.judge_id || !row.show_date) continue;
    const key = `${row.judge_id}:${row.show_date}`;
    // The server reports the same figure on every row of one day; taking the
    // smallest keeps a disagreement on the side of holding a line back.
    const remaining = row.day_remaining ?? 0;
    const day = days.get(key);
    if (!day) {
      days.set(key, {
        judgeId: row.judge_id,
        showDate: row.show_date,
        availableSpots: remaining,
        classIds: [row.class_id],
      });
      continue;
    }
    day.availableSpots = Math.min(day.availableSpots, remaining);
    if (!day.classIds.includes(row.class_id)) day.classIds.push(row.class_id);
  }

  return {
    judgeDays: Array.from(days.values()),
    classSpots: Array.from(classSpots, ([classId, availableSpots]) => ({
      classId,
      availableSpots,
    })),
    showSpots,
    waitlistClassIds: Array.from(waitlistClassIds),
  };
}
