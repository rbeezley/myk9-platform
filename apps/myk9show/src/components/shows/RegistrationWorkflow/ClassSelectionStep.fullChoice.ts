/**
 * MYK9-3666: what staff do with a full class. The secretary chooses, per dog and class, between the
 * waitlist and entering the dog over the limit. With no internet there is no waitlist to join, so
 * a class that looks full on this device can only be entered over the limit.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  countEntry,
  isJudgeDayFull,
  type CapacityLimits,
  type CapacitySelection,
} from '@/features/registration/entryCapacity';
import {
  countOfflineEntry,
  loadOfflineCapacityCounts,
} from '@/features/registration/offlineCapacityOverride';
import {
  makeHandlerKey,
  type ClassSelectionData,
  type FullClassChoice,
} from '@/types/show-registration-types';
import type { ClassAvailability } from '@/hooks/useClassAvailability';
import type { StaffCapacity } from '@/hooks/queries/useStaffCapacity';
import type { ClassAvailabilityEntry } from './ClassSelectionStep.availability';

/** What is known about one class for one dog. */
export type AvailabilityLookup = (
  dogId: string,
  classId: string
) => ClassAvailabilityEntry | undefined;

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
  fullClassChoice: FullClassChoice | undefined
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

/**
 * A picked class whose choice no longer fits what is known about it: it filled after it was picked,
 * or it was put on a waitlist that is not known to be open now (it has room, takes no waitlist, there
 * is no internet, or its availability could not be read). Nothing is changed for her, because either answer moves money: the row asks again
 * and Next waits.
 */
function needsFullChoice(
  choice: FullClassChoice | undefined,
  availability: ClassAvailabilityEntry | undefined
): boolean {
  if (choice === 'waitlist') return !(availability?.isFull && availability.allowsWaitlist);
  return availability?.isFull === true && !choice;
}

export function hasUnansweredFullChoice(
  selections: readonly ClassSelectionData[],
  selectedDogs: readonly string[],
  availabilityOf: AvailabilityLookup
): boolean {
  return selections.some(
    selection =>
      selectedDogs.includes(selection.dogId) &&
      selection.selectedClasses.some(cls =>
        needsFullChoice(cls.fullClassChoice, availabilityOf(selection.dogId, cls.classId))
      )
  );
}

/** The lines of the entry being made that take a spot; a waitlist request takes none. */
function entryLines(
  selections: readonly ClassSelectionData[],
  selectedDogs: readonly string[]
): CapacitySelection[] {
  return selections
    .filter(selection => selectedDogs.includes(selection.dogId))
    .flatMap(({ dogId, selectedClasses }) =>
      selectedClasses
        .filter(cls => cls.fullClassChoice !== 'waitlist')
        .map(cls => ({
          key: makeHandlerKey(dogId, cls.classId),
          classId: cls.classId,
          overLimitChosen: cls.fullClassChoice === 'enter',
        }))
    );
}

/**
 * The show's classes with fullness as staff are held to it, and the waitlist as it is now. Nothing while the staff counts are not
 * known: the step then says availability is unknown, never that a class is open.
 */
export function classesForStaff(
  classes: readonly ClassAvailability[],
  capacity: StaffCapacity | undefined
): ClassAvailability[] {
  if (!capacity) return [];
  const { limits, waitlistClassIds } = capacity;
  const { isFull } = countEntry(limits, []);
  return classes
    .filter(cls => limits.limitsOf.has(cls.classId))
    .map(cls => ({
      ...cls,
      isFull: isFull(cls.classId),
      judgeDayFull: isJudgeDayFull(limits, cls.classId),
      allowsWaitlist: waitlistClassIds.has(cls.classId),
    }));
}

/** The server's fullness less the spots this entry takes: two dogs cannot both get the last one. */
export function withThisEntryCounted(
  known: ReadonlyMap<string, ClassAvailabilityEntry>,
  limits: CapacityLimits,
  selections: readonly ClassSelectionData[],
  selectedDogs: readonly string[]
): AvailabilityLookup {
  const { overrides, isFull } = countEntry(limits, entryLines(selections, selectedDogs));
  return (dogId, classId) => {
    const entry = known.get(classId);
    if (!entry || entry.isFull) return entry;
    return (overrides[makeHandlerKey(dogId, classId)] ?? isFull(classId))
      ? { ...entry, isFull: true, filledByThisEntry: true }
      : entry;
  };
}

/**
 * While a dog is still being sent the entry may go to the server or stay on this device, so a class
 * is full when either says so. The waitlist is offered only where the server has one to join.
 */
export function eitherLooksFull(
  server: AvailabilityLookup,
  device: AvailabilityLookup
): AvailabilityLookup {
  return (dogId, classId) => {
    const fromServer = server(dogId, classId);
    if (fromServer?.isFull) return fromServer;
    const fromDevice = device(dogId, classId);
    return fromDevice?.isFull ? fromDevice : fromServer;
  };
}

/**
 * Fullness counted from this device's own copy, for an entry that may be kept here. The entry being
 * made counts too: a picked class is full when its line goes over a limit, any other when one more
 * would. Undefined when it is not needed or could not be counted (the step then says availability
 * is unknown).
 */
export function useDeviceAvailability(
  showId: string,
  classIds: readonly string[],
  selections: readonly ClassSelectionData[],
  selectedDogs: readonly string[],
  enabled: boolean
): AvailabilityLookup | undefined {
  const { data: counts } = useQuery({
    queryKey: ['device-class-capacity', showId, classIds],
    queryFn: () => loadOfflineCapacityCounts(showId, classIds),
    enabled: enabled && classIds.length > 0,
    networkMode: 'always',
    retry: false,
    // Entries saved on this device since the last look count too.
    staleTime: 0,
  });
  return useMemo(() => {
    if (!enabled || !counts) return undefined;
    const { overrides, isFull, isTrialFull } = countOfflineEntry({
      ...counts,
      selections: entryLines(selections, selectedDogs),
    });
    const known = new Map(classIds.map(id => [id, isFull(id)]));
    return (dogId, classId) => {
      const full = overrides[makeHandlerKey(dogId, classId)] ?? known.get(classId);
      return full === undefined
        ? undefined
        : {
            isFull: full,
            waitlistCount: 0,
            allowsWaitlist: false,
            countedOnDevice: true,
            trialFull: full && isTrialFull(classId),
          };
    };
  }, [enabled, counts, classIds, selections, selectedDogs]);
}
