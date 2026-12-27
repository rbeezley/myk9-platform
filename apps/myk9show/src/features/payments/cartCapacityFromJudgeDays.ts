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
 *   - `classSpots`: spots left in each class that has an entry limit;
 *   - `showSpots`: the show's entry spots left under its total entry limit, shared by every
 *     line in the cart, or null when the show has no limit (MYK9-3355);
 *   - `trialSpots`: spots left in each trial that has its own entry limit, with the classes that
 *     share them (MYK9-3672);
 *   - `waitlistClassIds`: every class whose `allow_waitlist` is true. The
 *     server reports the EFFECTIVE value (the class's own setting, else the
 *     show's "Allow wait lists", MYK9-1019), so the cart never resolves it.
 *
 * No count is made here: every number is the server's.
 */

import type { Database } from '@/types/supabase';
import type {
  CartClassCapacity,
  CartJudgeDayCapacity,
  CartTrialCapacity,
} from './cartCapacitySplit';

export type ClassJudgeDayAvailabilityRow =
  Database['public']['Functions']['get_show_class_judge_day_availability']['Returns'][number];

export interface CartCapacityFacts {
  judgeDays: CartJudgeDayCapacity[];
  classSpots: CartClassCapacity[];
  /** MYK9-3355: the show's spots left under its total entry limit; null = no limit. */
  showSpots: number | null;
  /** MYK9-3672: trials with their own entry limit; a trial with none is omitted. */
  trialSpots: CartTrialCapacity[];
  waitlistClassIds: string[];
}

export function cartCapacityFromJudgeDays(
  rows: readonly ClassJudgeDayAvailabilityRow[]
): CartCapacityFacts {
  const days = new Map<string, CartJudgeDayCapacity>();
  const classSpots = new Map<string, number>();
  const trialSpots = new Map<string, CartTrialCapacity>();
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
    if (row.trial_id && typeof row.trial_remaining === 'number') {
      const trial = trialSpots.get(row.trial_id) ?? {
        trialId: row.trial_id,
        availableSpots: row.trial_remaining,
        classIds: [],
      };
      trial.availableSpots = Math.min(trial.availableSpots, row.trial_remaining);
      if (!trial.classIds.includes(row.class_id)) trial.classIds.push(row.class_id);
      trialSpots.set(row.trial_id, trial);
    }
    if (row.class_remaining !== null) {
      classSpots.set(row.class_id, row.class_full ? 0 : row.class_remaining);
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
    trialSpots: Array.from(trialSpots.values()),
    waitlistClassIds: Array.from(waitlistClassIds),
  };
}
