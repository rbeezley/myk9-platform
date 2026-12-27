import type { ClassSelectionData } from '@/types/show-registration-types';
import type { WorkflowMode } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
import type { ClassAvailability } from '@/hooks/useClassAvailability';

export interface RegistrationCapacityState {
  waitlistClassIds: Set<string>;
  blockedClassIds: Set<string>;
  unknownClassIds: Set<string>;
  /**
   * MYK9-2673: every selected class is a waitlist request, so nothing is due
   * and the Payment step must not say "pay".
   */
  waitlistOnly: boolean;
}

/**
 * Map the selected class lines to the same open/full/wait-list states shown in
 * class selection. Unknown selected classes are treated as unresolved so the
 * payment step cannot present a guessed amount as final.
 */
export function getRegistrationCapacityState(
  classSelections: ClassSelectionData[],
  availability: ClassAvailability[],
  selectedDogIds: ReadonlySet<string>,
  drawEntry = false
): RegistrationCapacityState {
  const selectedClassIds = new Set(
    classSelections
      .filter(selection => selectedDogIds.has(selection.dogId))
      .flatMap(selection => selection.selectedClasses.map(cls => cls.classId))
  );
  const waitlistClassIds = new Set<string>();
  const blockedClassIds = new Set<string>();
  const knownClassIds = new Set(availability.map(cls => cls.classId));

  for (const cls of availability) {
    // MYK9-3045: a random-draw show takes a request for any class, full or not.
    if (drawEntry) break;
    if (!selectedClassIds.has(cls.classId) || !cls.isFull) continue;
    if (cls.allowsWaitlist) {
      waitlistClassIds.add(cls.classId);
    } else {
      blockedClassIds.add(cls.classId);
    }
  }

  const unknownClassIds = new Set(
    [...selectedClassIds].filter(classId => !knownClassIds.has(classId))
  );

  const waitlistOnly =
    !drawEntry &&
    selectedClassIds.size > 0 &&
    [...selectedClassIds].every(id => waitlistClassIds.has(id));

  return { waitlistClassIds, blockedClassIds, unknownClassIds, waitlistOnly };
}

/** MYK9-3666: staff put every class on the waitlist, so nothing is due and no payment is asked. */
export function isStaffWaitlistOnly(
  workflowMode: WorkflowMode,
  selections: readonly ClassSelectionData[]
): boolean {
  const lines = selections.flatMap(selection => selection.selectedClasses);
  return (
    workflowMode !== 'exhibitor' &&
    lines.length > 0 &&
    lines.every(line => line.fullClassChoice === 'waitlist')
  );
}
