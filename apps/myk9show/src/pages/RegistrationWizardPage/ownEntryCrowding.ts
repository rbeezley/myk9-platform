/**
 * MYK9-3891 (owner, 2026-12-31: "Show it before they pay"): when this entry's own lines want
 * more spots than a class (or its judge's day, trial or show) has left, the later lines are not
 * entries. The review step says so before Submit, for card and check alike: a line whose class
 * takes a wait list is a wait-list request with nothing due, and one whose class takes none is
 * named and must be removed.
 *
 * The rule is checkout's own (`splitCartItemsByJudgeDayCapacity`), run on the same server read
 * (`get_show_class_judge_day_availability`) and in the order checkout files the lines
 * (`registrationToCartItems`: dog by dog, class by class). Only lines crowded out by THIS entry
 * (`takenByCart`) are reported here; a class that was already full is the class-level state
 * `getRegistrationCapacityState` reports. Advisory, like every capacity read: the server
 * decides again at Submit and at Pay.
 */

import { splitCartItemsByJudgeDayCapacity } from '@/features/payments/cartCapacitySplit';
import type { CartCapacityFacts } from '@/features/payments/cartCapacityFromJudgeDays';
import type { CartItemWithDetails } from '@/store/cartStore';
import { getDogDisplayName } from '@/types/dog-types';
import type { CrowdedLineNotice } from '@/components/shows/RegistrationWorkflow/PaymentStep/types';
import type { ClassSelectionData } from '@/types/show-registration-types';

/** One line of this entry that another line of it crowds out. */
export interface CrowdedLine {
  dogId: string;
  classId: string;
  /** `${dogId}:${classId}`, the entries panel's line key. */
  lineKey: string;
  /** True when the class takes a wait list, so the line is a wait-list request. */
  waitlist: boolean;
}

export const crowdedLineKey = (dogId: string, classId: string): string => `${dogId}:${classId}`;

/** The wizard's lines in checkout's order, as cart lines the split can read. */
function wizardLinesAsCartItems(
  classSelections: readonly ClassSelectionData[],
  selectedDogIds: ReadonlySet<string>
): CartItemWithDetails[] {
  return classSelections
    .filter(selection => selectedDogIds.has(selection.dogId))
    .flatMap(selection =>
      selection.selectedClasses.map(line => ({
        id: crowdedLineKey(selection.dogId, line.classId),
        cart_id: '',
        dog_id: selection.dogId,
        class_id: line.classId,
        handler_id: null,
        handler_name: null,
        entry_fee_cents: 0,
        junior_fee_declared: false,
        jump_height: null,
        special_requests: null,
        created_at: '',
      }))
    );
}

/** Every line of this entry that its own earlier lines crowd out, in checkout's order. */
export function findCrowdedLines(
  classSelections: readonly ClassSelectionData[],
  selectedDogIds: ReadonlySet<string>,
  facts: CartCapacityFacts
): CrowdedLine[] {
  const items = wizardLinesAsCartItems(classSelections, selectedDogIds);
  const decision = splitCartItemsByJudgeDayCapacity(
    items,
    facts.judgeDays,
    facts.classSpots,
    facts.waitlistClassIds,
    facts.showSpots,
    facts.trialSpots
  );
  return items.flatMap(item => {
    if (decision.fullReasonByItemId.get(item.id)?.takenByCart !== true) return [];
    if (!item.dog_id || !item.class_id) return [];
    return [
      {
        dogId: item.dog_id,
        classId: item.class_id,
        lineKey: item.id,
        waitlist: decision.deferredWaitlistItemIds.has(item.id),
      },
    ];
  });
}

/** The sentence the review step shows for one crowded line. */
export function describeCrowdedLine(dogName: string, className: string, waitlist: boolean): string {
  return waitlist
    ? `${dogName} in ${className}: your other entries take the last spots, so this is a waitlist request. No payment is due for it now.`
    : `${dogName} in ${className}: your other entries take the last spots, and this class does not take a waitlist. Remove it to continue.`;
}

/** The review step's sentences for the crowded lines, naming each dog and class. */
export function crowdedLineNotices(
  lines: readonly CrowdedLine[],
  dogs: readonly { id: string; callName?: string | undefined; name: string }[],
  classes: readonly { id: string; className?: string | undefined }[]
): CrowdedLineNotice[] {
  return lines.map(line => {
    const dog = dogs.find(candidate => candidate.id === line.dogId);
    const klass = classes.find(candidate => candidate.id === line.classId);
    const text = describeCrowdedLine(
      dog ? getDogDisplayName(dog) : 'Your dog',
      klass?.className?.trim() || 'this class',
      line.waitlist
    );
    return { lineKey: line.lineKey, text, blocked: !line.waitlist };
  });
}
