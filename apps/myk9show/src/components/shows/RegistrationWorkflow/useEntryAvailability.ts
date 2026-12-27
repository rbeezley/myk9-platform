/**
 * MYK9-3666: how full each class is for the entry being made, and whether a full class still needs
 * the secretary's choice. One answer for the Classes step and for Payment, where taking a dog out
 * can leave room for one she put on the waitlist.
 */
import { useMemo } from 'react';
import { useHasUnsentDog, useSavesEntryOnDevice } from '@/features/registration/entrySaveTarget';
import { useStaffCapacity } from '@/hooks/queries/useStaffCapacity';
import type { ClassAvailability } from '@/hooks/useClassAvailability';
import type { ClassSelectionData } from '@/types/show-registration-types';
import { buildAvailabilityMap } from './ClassSelectionStep.availability';
import {
  classesForStaff,
  eitherLooksFull,
  hasUnansweredFullChoice,
  useDeviceAvailability,
  withThisEntryCounted,
  type AvailabilityLookup,
} from './ClassSelectionStep.fullChoice';

interface EntryAvailabilityParams {
  showId: string;
  /** The classes to count on this device when the entry may be kept here. */
  classIds: readonly string[];
  /** The show's classes as the server reports them. */
  classes: ClassAvailability[];
  classSelections: readonly ClassSelectionData[];
  selectedDogs: readonly string[];
  /** Staff are asked about a full class; an exhibitor's follow the cart's own rules. */
  staff: boolean;
  drawEntry: boolean;
}

export function useEntryAvailability({
  showId,
  classIds,
  classes,
  classSelections,
  selectedDogs,
  staff,
  drawEntry,
}: EntryAvailabilityParams) {
  // With no internet, fullness is counted from this device's own entries.
  const savesOnDevice = useSavesEntryOnDevice(staff);
  // The save asks the same: a dog still being sent keeps the entry on this device too.
  const dogUnsent = useHasUnsentDog(selectedDogs, staff && !savesOnDevice);
  const deviceAvailability = useDeviceAvailability(
    showId,
    classIds,
    classSelections,
    selectedDogs,
    (savesOnDevice || dogUnsent) && !drawEntry
  );
  // Staff are held to other spots than an online entry is, so theirs are counted on their own.
  const countsForStaff = staff && !drawEntry;
  const { capacity, isLoading, isFetching } = useStaffCapacity(showId, countsForStaff);
  const limits = capacity?.limits;
  const countedClasses = useMemo(
    () => (countsForStaff ? classesForStaff(classes, capacity) : classes),
    [countsForStaff, classes, capacity]
  );
  const availabilityMap = useMemo(
    () =>
      buildAvailabilityMap(
        countedClasses.map(cls => ({
          ...cls,
          isFull: cls.isFull && !drawEntry,
          // An older answer still says what was full, but nobody can join a waitlist offline.
          allowsWaitlist: savesOnDevice ? false : cls.allowsWaitlist,
          countedOnDevice: savesOnDevice,
        }))
      ),
    [savesOnDevice, countedClasses, drawEntry]
  );
  const serverAvailability = useMemo<AvailabilityLookup>(
    () =>
      limits && countsForStaff
        ? withThisEntryCounted(availabilityMap, limits, classSelections, selectedDogs)
        : (_dogId, classId) => availabilityMap.get(classId),
    [countsForStaff, limits, availabilityMap, classSelections, selectedDogs]
  );
  const availabilityOf = !deviceAvailability
    ? serverAvailability
    : savesOnDevice
      ? deviceAvailability
      : eitherLooksFull(serverAvailability, deviceAvailability);

  return {
    availabilityOf,
    availabilityMap,
    countedClasses,
    staffCountsLoading: isLoading,
    /** The server is being asked again; not while the entry stays on this device. */
    staffCountsRefreshing: isFetching && !savesOnDevice,
    /** How many classes something is known about. */
    knownClassCount: deviceAvailability && savesOnDevice ? classIds.length : availabilityMap.size,
    dogUnsent,
    fullChoiceUnanswered:
      countsForStaff && hasUnansweredFullChoice(classSelections, selectedDogs, availabilityOf),
  };
}
