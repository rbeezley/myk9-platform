import { useMemo } from 'react';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { getDogDisplayName } from '@/types/dog-types';
import type { ClassSelectionData } from '@/types/show-registration-types';
import { useHandlerClassInfo } from './useHandlerClassInfo';
import { findHandlerClashes, type ClashExistingEntry, type HandlerClash } from './handlerClashes';

/** The open "who handles the second dog?" questions for the dogs and classes picked. */
export function useHandlerClashes(
  selectedDogs: string[],
  classSelections: ClassSelectionData[],
  existingEntries: readonly ClashExistingEntry[]
): HandlerClash[] {
  const { dogs } = useDogStoreCompat();
  const classInfo = useHandlerClassInfo();

  return useMemo(
    () =>
      findHandlerClashes({
        selectedDogIds: selectedDogs,
        classSelections,
        dogs: dogs.map(dog => ({
          id: dog.id,
          ownerId: dog.ownerId,
          ownerName: dog.ownerName,
          name: getDogDisplayName(dog),
        })),
        existingEntries,
        getClass: classId => classInfo.get(classId),
      }),
    [selectedDogs, classSelections, dogs, existingEntries, classInfo]
  );
}
