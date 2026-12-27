/**
 * MYK9-3666: what staff do with a full class. The secretary chooses, per dog and class, between the
 * waitlist and entering the dog over the limit. With no internet there is no waitlist to join, so
 * a class that looks full on this device can only be entered over the limit.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { loadClassesLookingFull } from '@/features/registration/offlineCapacityOverride';
import type { ClassSelectionData, FullClassChoice } from '@/types/show-registration-types';
import type { ClassAvailabilityEntry } from './ClassSelectionStep.availability';

export const LOOKS_FULL_ON_DEVICE =
  'This class looks full on this device. Selecting it enters this dog over the limit.';

export function getFullClassChoice(
  selections: readonly ClassSelectionData[],
  dogId: string,
  classId: string
): FullClassChoice | undefined {
  return selections
    .find(selection => selection.dogId === dogId)
    ?.selectedClasses.find(cls => cls.classId === classId)?.fullClassChoice;
}

export function setFullClassChoice(
  selections: readonly ClassSelectionData[],
  dogId: string,
  classId: string,
  fullClassChoice: FullClassChoice
): ClassSelectionData[] {
  return selections.map(selection =>
    selection.dogId !== dogId
      ? selection
      : {
          ...selection,
          selectedClasses: selection.selectedClasses.map(cls =>
            cls.classId === classId ? { ...cls, fullClassChoice } : cls
          ),
        }
  );
}

/** A full class just picked starts on the waitlist where there is one; otherwise it is entered. */
export function withDefaultFullChoice(
  selections: ClassSelectionData[],
  dogId: string,
  classId: string,
  availability: ClassAvailabilityEntry | undefined
): ClassSelectionData[] {
  if (!availability?.isFull) return selections;
  const choice = availability.allowsWaitlist ? 'waitlist' : 'enter';
  return setFullClassChoice(selections, dogId, classId, choice);
}

/** The class has room now, so there is no waitlist to join: drops choices that no longer apply. */
export function clearOpenedWaitlistChoices(
  selections: ClassSelectionData[],
  availability: ReadonlyMap<string, ClassAvailabilityEntry>
): ClassSelectionData[] {
  const opened = (cls: ClassSelectionData['selectedClasses'][number]) =>
    cls.fullClassChoice === 'waitlist' && availability.get(cls.classId)?.isFull === false;
  if (!selections.some(selection => selection.selectedClasses.some(opened))) return selections;
  return selections.map(selection => ({
    ...selection,
    selectedClasses: selection.selectedClasses.map(cls =>
      opened(cls) ? { ...cls, fullClassChoice: undefined } : cls
    ),
  }));
}

/**
 * Class fullness counted from this device's own copy, while the server cannot be asked. Undefined
 * when it is not needed or could not be counted (the step then says availability is unknown).
 */
export function useDeviceAvailability(
  showId: string,
  classIds: readonly string[],
  enabled: boolean
): Map<string, ClassAvailabilityEntry> | undefined {
  const { data: fullClassIds } = useQuery({
    queryKey: ['device-class-fullness', showId, classIds],
    queryFn: () => loadClassesLookingFull(showId, classIds),
    enabled: enabled && classIds.length > 0,
    networkMode: 'always',
    retry: false,
    // Entries saved on this device since the last look count too.
    staleTime: 0,
  });
  return useMemo(
    () =>
      enabled && fullClassIds
        ? new Map(
            classIds.map(id => [
              id,
              { isFull: fullClassIds.includes(id), waitlistCount: 0, allowsWaitlist: false },
            ])
          )
        : undefined,
    [enabled, fullClassIds, classIds]
  );
}
