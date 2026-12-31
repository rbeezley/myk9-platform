import type { CartItemWithDetails } from '@/store/cartStore';
import type { JudgeDayCapacity } from '@/types/waitlist-types';

/**
 * One judge's day, as the split reads it: the self-service spots left and every
 * class that takes a spot on it. A full `JudgeDayCapacity` satisfies it; the
 * cart builds these from `get_show_class_judge_day_availability` (MYK9-753).
 */
export type CartJudgeDayCapacity = Pick<
  JudgeDayCapacity,
  'judgeId' | 'showDate' | 'availableSpots' | 'classIds'
>;

/** Spots left in a class with an entry limit. Unlimited classes are omitted. */
export interface CartClassCapacity {
  classId: string;
  availableSpots: number;
}

/** MYK9-3672: spots left in a trial with its own entry limit. Unlimited trials are omitted. */
export interface CartTrialCapacity {
  trialId: string;
  availableSpots: number;
  classIds: string[];
}

/**
 * Why a line cannot be paid now: its class, one judge's day it runs on, its trial's entry limit
 * (MYK9-3672; `spotsLeft` as for the show), or the show's
 * total entry limit (MYK9-3355; `spotsLeft` is the show's spots left when the cart was read).
 *
 * `takenByCart`: the limit still had spots when the cart was read, and earlier lines in this
 * cart take them. Such a line is a deferred wait-list request when its class takes one (see the
 * split below), and blocked otherwise.
 */
export type CartFullReason = (
  | { kind: 'class' }
  | { kind: 'judge-day'; judgeId: string; showDate: string }
  | { kind: 'trial'; trialId: string; spotsLeft: number }
  | { kind: 'show'; spotsLeft: number }
) & { takenByCart?: true };

export interface CartCapacitySplitDecision {
  confirmedItemIds: Set<string>;
  waitlistItemIds: Set<string>;
  /**
   * MYK9-3891: lines that earlier lines in this cart crowd out of a class that takes a wait list.
   * They are wait-list requests, filed only AFTER Pay holds the payable lines' spots.
   */
  deferredWaitlistItemIds: Set<string>;
  blockedItems: CartItemWithDetails[];
  /** For every wait-list or blocked line: what is full. */
  fullReasonByItemId: Map<string, CartFullReason>;
}

/**
 * Decide which new cart lines can be paid now, in cart order.
 *
 * The rule is the server's (`evaluate_entry_capacity`): a line needs a spot in
 * its class (when the class has a limit) AND a spot on EVERY judge day its
 * class runs on, and once admitted it takes one of each. A class has one judge,
 * so that is its judge's day, shared by every cart line on that judge's day:
 * lines earlier in the cart use up spots before later ones are judged.
 * Advisory only: payment re-decides under the server's locks.
 *
 * A full line goes to the wait list only when its class is in
 * `waitlistClassIds`: the classes the server's availability read reports as
 * taking a wait list (`allow_waitlist`, the EFFECTIVE value: the class's own
 * setting, else the show's, MYK9-1019). The cart never works that out itself,
 * so checkout's refetch carries a setting changed while the cart was open.
 *
 * MYK9-3355: `showSpots` is the show's spots left under its total entry limit
 * (null = no limit). It is one budget shared by every line, like a judge's day.
 * MYK9-3672: `trialSpots` is the same for each trial with its own limit.
 *
 * A limit that was ALREADY full when the cart was read sends a line to `waitlistItemIds`,
 * filed before Pay. A limit that earlier lines in this cart use up still has room on the
 * server until Pay holds those lines, and the server would refuse a request filed before then
 * as "a spot opened". MYK9-3891 (owner, 2026-12-31: "Show it before they pay"): such a line
 * still becomes a wait-list request when its class takes one, in `deferredWaitlistItemIds`,
 * filed after the hold. Without a wait list it is blocked with `takenByCart`, whatever the
 * limit (class, judge's day, trial or show).
 *
 * A class missing from the set is "no", so a denied class never becomes a
 * wait-list request.
 */
export function splitCartItemsByJudgeDayCapacity(
  items: CartItemWithDetails[],
  judgeDays: readonly CartJudgeDayCapacity[],
  classSpots: readonly CartClassCapacity[] = [],
  waitlistClassIds: readonly string[] = [],
  showSpots: number | null = null,
  trialSpots: readonly CartTrialCapacity[] = []
): CartCapacitySplitDecision {
  const showAtStart = showSpots === null ? null : Math.max(0, showSpots);
  let showLeft = showAtStart;
  const takesWaitlist = new Set(waitlistClassIds);
  const remainingByJudgeDay = new Map<string, number>();
  const remainingByClass = new Map<string, number>();

  for (const day of judgeDays) {
    remainingByJudgeDay.set(judgeDayKey(day), Math.max(0, day.availableSpots));
  }
  for (const cls of classSpots) {
    remainingByClass.set(cls.classId, Math.max(0, cls.availableSpots));
  }
  const classAtStart = new Map(remainingByClass);
  const remainingByTrial = new Map(
    trialSpots.map(trial => [trial.trialId, Math.max(0, trial.availableSpots)])
  );

  const confirmedItemIds = new Set<string>();
  const waitlistItemIds = new Set<string>();
  const deferredWaitlistItemIds = new Set<string>();
  const blockedItems: CartItemWithDetails[] = [];
  const fullReasonByItemId = new Map<string, CartFullReason>();

  for (const item of items) {
    // Recovery carts contain entries that were already submitted before the
    // class filled. Capacity gates new submissions, but must not strand an
    // existing unpaid entry that is being recovered for payment.
    if (item.entry_id) {
      confirmedItemIds.add(item.id);
      continue;
    }

    const classId = item.class_id;
    if (!classId) {
      confirmedItemIds.add(item.id);
      continue;
    }

    const itemJudgeDays = judgeDays.filter(day => day.classIds.includes(classId));
    const classLeft = remainingByClass.get(classId);
    const trial = trialSpots.find(candidate => candidate.classIds.includes(classId));
    const trialAtStart = trial && {
      trialId: trial.trialId,
      left: Math.max(0, trial.availableSpots),
      atStart: Math.max(0, trial.availableSpots),
    };
    const trialNow = trialAtStart && {
      ...trialAtStart,
      left: remainingByTrial.get(trialAtStart.trialId) ?? 0,
    };
    const exhausted = firstFullLimit(
      classLeft,
      itemJudgeDays.map(day => [day, remainingByJudgeDay.get(judgeDayKey(day)) ?? 0] as const),
      trialNow,
      showLeft,
      showAtStart
    );

    if (exhausted) {
      // The same limits as they were when the cart was read: full there means full on the server.
      const fullAtStart = firstFullLimit(
        classAtStart.get(classId),
        itemJudgeDays.map(day => [day, Math.max(0, day.availableSpots)] as const),
        trialAtStart,
        showAtStart,
        showAtStart
      );
      const reason: CartFullReason = fullAtStart ?? { ...exhausted, takenByCart: true };
      fullReasonByItemId.set(item.id, reason);
      if (!takesWaitlist.has(classId)) {
        blockedItems.push(item);
      } else if (fullAtStart) {
        waitlistItemIds.add(item.id);
      } else {
        deferredWaitlistItemIds.add(item.id);
      }
      continue;
    }

    confirmedItemIds.add(item.id);
    if (classLeft !== undefined) remainingByClass.set(classId, classLeft - 1);
    if (trialNow) remainingByTrial.set(trialNow.trialId, trialNow.left - 1);
    if (showLeft !== null) showLeft -= 1;
    for (const day of itemJudgeDays) {
      const key = judgeDayKey(day);
      remainingByJudgeDay.set(key, (remainingByJudgeDay.get(key) ?? 0) - 1);
    }
  }

  return {
    confirmedItemIds,
    waitlistItemIds,
    deferredWaitlistItemIds,
    blockedItems,
    fullReasonByItemId,
  };
}

/** The first limit with no spot left, in the server's order: class, judge's day, trial, show. */
function firstFullLimit(
  classLeft: number | undefined,
  days: readonly (readonly [CartJudgeDayCapacity, number])[],
  trial: { trialId: string; left: number; atStart: number } | undefined,
  showLeft: number | null,
  showAtStart: number | null
): CartFullReason | null {
  if (classLeft !== undefined && classLeft <= 0) return { kind: 'class' };
  const fullDay = days.find(([, left]) => left <= 0)?.[0];
  if (fullDay) return { kind: 'judge-day', judgeId: fullDay.judgeId, showDate: fullDay.showDate };
  if (trial && trial.left <= 0) {
    return { kind: 'trial', trialId: trial.trialId, spotsLeft: trial.atStart };
  }
  if (showLeft !== null && showLeft <= 0) return { kind: 'show', spotsLeft: showAtStart ?? 0 };
  return null;
}

function judgeDayKey(day: CartJudgeDayCapacity): string {
  return `${day.judgeId}:${day.showDate}`;
}
