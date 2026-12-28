/**
 * MYK9-3666: the one count of an entry being made against its limits, whether the spots left came
 * from the server or from this device's own copy. A class is held to its own limit, to EVERY
 * confirmed judge's day, to its trial's total and to the show's, as `evaluate_entry_capacity` holds it; each dog
 * takes one spot of each.
 */
import type { ClassJudgeDayAvailabilityRow } from '@/features/payments/cartCapacityFromJudgeDays';

export interface CapacitySelection {
  key: string;
  classId: string;
  /** The secretary chose Enter anyway for this line. */
  overLimitChosen?: boolean | undefined;
}

export interface CapacityLimits {
  /** Spots left under each limit, by limit key. */
  spotsLeft: ReadonlyMap<string, number>;
  /** By class: the keys of every limit it is held to. A class with none is absent or empty. */
  limitsOf: ReadonlyMap<string, ReadonlySet<string>>;
}

export interface EntryCount {
  /** By line key: the line goes over a limit. */
  overrides: Record<string, boolean>;
  /** Whether one more line in this class, after this entry, would go over a limit. */
  isFull: (classId: string) => boolean;
  /** MYK9-3672: whether the class's trial had no spot left before this entry. */
  isTrialFull: (classId: string) => boolean;
}

export const classLimitKey = (classId: string) => `class:${classId}`;
const JUDGE_DAY_PREFIX = 'judge:';
export const judgeDayLimitKey = (judgeId: string, date: string) =>
  `${JUDGE_DAY_PREFIX}${judgeId}|${date}`;
const TRIAL_PREFIX = 'trial:';
export const trialLimitKey = (trialId: string) => `${TRIAL_PREFIX}${trialId}`;
export const SHOW_LIMIT_KEY = 'show';

/** Whether a limit of this kind that the class is held to has no spot left. */
function isLimitFull({ spotsLeft, limitsOf }: CapacityLimits, classId: string, prefix: string) {
  return [...(limitsOf.get(classId) ?? [])].some(
    limit => limit.startsWith(prefix) && (spotsLeft.get(limit) ?? 0) <= 0
  );
}

/**
 * The lines of the entry use up the spots between them. Lines she already chose to enter over the
 * limit count last: whether the others all fit then depends on no order.
 */
export function countEntry(
  limits: CapacityLimits,
  selections: readonly CapacitySelection[]
): EntryCount {
  const { spotsLeft, limitsOf } = limits;
  const left = new Map(spotsLeft);
  const isFull = (classId: string) =>
    [...(limitsOf.get(classId) ?? [])].some(limit => (left.get(limit) ?? 0) <= 0);
  const overrides: Record<string, boolean> = {};
  for (const { key, classId } of [
    ...selections.filter(selection => !selection.overLimitChosen),
    ...selections.filter(selection => selection.overLimitChosen),
  ]) {
    overrides[key] = isFull(classId);
    for (const limit of limitsOf.get(classId) ?? []) left.set(limit, (left.get(limit) ?? 0) - 1);
  }
  return {
    overrides,
    isFull,
    isTrialFull: classId => isLimitFull(limits, classId, TRIAL_PREFIX),
  };
}

/** Whether any of the class's judges has no spot left that day. */
export function isJudgeDayFull(limits: CapacityLimits, classId: string): boolean {
  return isLimitFull(limits, classId, JUDGE_DAY_PREFIX);
}

/**
 * The limits staff are held to, from the server's own figures. The spots reserved for mail-in
 * entries are theirs to use, so a judge's day has capacity less taken left, not the online figure;
 * a missing figure is full, as on the server.
 */
export function staffLimitsFromServer(
  rows: readonly ClassJudgeDayAvailabilityRow[]
): CapacityLimits {
  const spotsLeft = new Map<string, number>();
  const limitsOf = new Map<string, Set<string>>();
  for (const row of rows) {
    const limits = limitsOf.get(row.class_id) ?? new Set<string>();
    limitsOf.set(row.class_id, limits);
    const hold = (limit: string, left: number) => {
      limits.add(limit);
      spotsLeft.set(limit, Math.min(spotsLeft.get(limit) ?? left, left));
    };
    if (row.class_full || row.class_remaining !== null) {
      hold(classLimitKey(row.class_id), row.class_full ? 0 : (row.class_remaining ?? 0));
    }
    if (row.judge_id && row.show_date) {
      hold(
        judgeDayLimitKey(row.judge_id, row.show_date),
        (row.day_capacity ?? 0) - (row.day_taken ?? 0)
      );
    }
    if (typeof row.show_remaining === 'number') hold(SHOW_LIMIT_KEY, row.show_remaining);
    if (row.trial_id && typeof row.trial_remaining === 'number') {
      hold(trialLimitKey(row.trial_id), row.trial_remaining);
    }
  }
  return { spotsLeft, limitsOf };
}
