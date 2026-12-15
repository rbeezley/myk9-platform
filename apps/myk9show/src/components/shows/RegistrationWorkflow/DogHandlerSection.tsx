import React, { useState } from 'react';
import { UserRound } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { makeHandlerKey, OWNER_HANDLER_FALLBACK_LABEL } from '@/types/show-registration-types';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';
import { getDogDisplayName } from '@/types/dog-types';
import { readDogHandler, typedHandlerName, writeHandlerToClasses } from './dogHandlerAssignments';
import { useHandlerClassInfo } from './useHandlerClassInfo';

export interface DogHandlerSectionProps {
  selectedDogs: string[];
  classSelections: ClassSelectionData[];
  handlerAssignments: Record<string, HandlerInfo>;
  onHandlerAssignmentChange: (assignments: Record<string, HandlerInfo>) => void;
}

/**
 * MYK9-3094: one handler field per dog, applied to every class the dog is
 * entered in, with a per-class exception. Optional: blank means the owner
 * handles. The same-class question (MYK9-2021) writes the same map, so it is
 * answered by whatever is typed here and still asks when a pair is unresolved.
 */
export const DogHandlerSection: React.FC<DogHandlerSectionProps> = ({
  selectedDogs,
  classSelections,
  handlerAssignments,
  onHandlerAssignmentChange,
}) => {
  const { dogs } = useDogStoreCompat();
  const classInfo = useHandlerClassInfo();
  const [openDogs, setOpenDogs] = useState<ReadonlySet<string>>(() => new Set());

  const rows = selectedDogs
    .map(dogId => ({
      dogId,
      classIds:
        classSelections.find(s => s.dogId === dogId)?.selectedClasses.map(c => c.classId) ?? [],
    }))
    .filter(row => row.classIds.length > 0);
  if (rows.length === 0) return null;

  const ownerFor = (dogId: string): HandlerInfo => {
    const dog = dogs.find(d => d.id === dogId);
    return {
      handlerId: dog?.ownerId ?? '',
      handlerName: dog?.ownerName || OWNER_HANDLER_FALLBACK_LABEL,
      isOwner: true,
    };
  };

  const classLabel = (classId: string): string => {
    const info = classInfo.get(classId);
    const label = [info?.element, info?.level, info?.section]
      .map(part => (part ?? '').trim())
      .filter(Boolean)
      .join(' ');
    return label || 'Class';
  };

  const toggle = (dogId: string) =>
    setOpenDogs(prev => {
      const next = new Set(prev);
      if (!next.delete(dogId)) next.add(dogId);
      return next;
    });

  return (
    <div className="mt-4 space-y-3" data-testid="dog-handlers">
      {rows.map(({ dogId, classIds }) => {
        const dog = dogs.find(d => d.id === dogId);
        const name = dog ? getDogDisplayName(dog) : 'this dog';
        const view = readDogHandler(handlerAssignments, dogId, classIds);
        const open = openDogs.has(dogId) || view.mixed;
        const inputId = `dog-handler-${dogId}`;
        return (
          <div key={dogId} className="rounded-lg border p-4 space-y-3">
            <div className="flex items-start gap-2">
              <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <label htmlFor={inputId} className="text-sm font-medium">
                Who handles {name}? Leave blank if the owner does.
              </label>
            </div>
            <Input
              id={inputId}
              className="h-11"
              placeholder={view.mixed ? 'Different for some classes' : "Handler's name"}
              value={view.sharedName}
              onChange={event =>
                onHandlerAssignmentChange(
                  writeHandlerToClasses(
                    handlerAssignments,
                    dogId,
                    classIds,
                    event.target.value,
                    ownerFor(dogId)
                  )
                )
              }
            />
            {classIds.length > 1 && (
              <>
                <Button
                  type="button"
                  variant="link"
                  className="h-auto min-h-11 px-0 text-sm"
                  aria-expanded={open}
                  onClick={() => toggle(dogId)}
                >
                  {open ? 'Hide per-class handlers' : 'Different handler for one class'}
                </Button>
                {open && (
                  <div className="space-y-2">
                    {classIds.map(classId => {
                      const perId = `${inputId}-${classId}`;
                      return (
                        <div key={classId} className="space-y-1">
                          <label htmlFor={perId} className="text-sm text-muted-foreground">
                            {classLabel(classId)}
                          </label>
                          <Input
                            id={perId}
                            className="h-11"
                            placeholder="Owner"
                            value={typedHandlerName(
                              handlerAssignments[makeHandlerKey(dogId, classId)]
                            )}
                            onChange={event =>
                              onHandlerAssignmentChange(
                                writeHandlerToClasses(
                                  handlerAssignments,
                                  dogId,
                                  [classId],
                                  event.target.value,
                                  ownerFor(dogId)
                                )
                              )
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
};
