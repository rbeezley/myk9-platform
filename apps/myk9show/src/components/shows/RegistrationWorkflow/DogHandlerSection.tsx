import React, { useEffect, useMemo, useRef, useState } from 'react';
import { UserRound } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { makeHandlerKey, OWNER_HANDLER_FALLBACK_LABEL } from '@/types/show-registration-types';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';
import { getDogDisplayName } from '@/types/dog-types';
import { useTrialStore } from '@/store/trialStore';
import { buildClassDisambiguator, buildFullClassLabel } from '@/features/_shared/classLabel';
import { pairKeyDogIds } from './handlerClashes';
import { readDogHandler, typedHandlerName, writeHandlerToClasses } from './dogHandlerAssignments';
import { useHandlerClassInfo } from './useHandlerClassInfo';

export interface DogHandlerSectionProps {
  selectedDogs: string[];
  classSelections: ClassSelectionData[];
  handlerAssignments: Record<string, HandlerInfo>;
  onHandlerAssignmentChange: (assignments: Record<string, HandlerInfo>) => void;
  /** "Decide at the show" choices; editing a dog's handler here clears the ones that name it. */
  deferredPairKeys: string[];
  onDeferredChange: (pairKeys: string[]) => void;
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
  deferredPairKeys,
  onDeferredChange,
}) => {
  const { dogs } = useDogStoreCompat();
  const classInfo = useHandlerClassInfo();
  const trials = useTrialStore(s => s.trials);
  const [openDogs, setOpenDogs] = useState<ReadonlySet<string>>(() => new Set());
  // The dog-wide handler last chosen per dog, and the entries already seen, so a
  // class added later takes it instead of the owner default (MYK9-3094).
  const dogWide = useRef(new Map<string, string>());
  const seen = useRef<Set<string> | null>(null);

  const rows = useMemo(
    () =>
      selectedDogs
        .map(dogId => ({
          dogId,
          classIds:
            classSelections.find(s => s.dogId === dogId)?.selectedClasses.map(c => c.classId) ?? [],
        }))
        .filter(row => row.classIds.length > 0),
    [selectedDogs, classSelections]
  );

  useEffect(() => {
    const keys = rows.flatMap(row => row.classIds.map(id => makeHandlerKey(row.dogId, id)));
    if (seen.current === null) {
      seen.current = new Set(keys);
      for (const row of rows) {
        const view = readDogHandler(handlerAssignments, row.dogId, row.classIds);
        if (!view.mixed && view.sharedName) dogWide.current.set(row.dogId, view.sharedName);
      }
      return;
    }
    let next = handlerAssignments;
    for (const row of rows) {
      const wide = dogWide.current.get(row.dogId) ?? '';
      const fresh = row.classIds.filter(id => !seen.current!.has(makeHandlerKey(row.dogId, id)));
      if (fresh.length > 0 && wide.trim()) {
        const dog = dogs.find(d => d.id === row.dogId);
        const owner: HandlerInfo = {
          handlerId: dog?.ownerId ?? '',
          handlerName: dog?.ownerName || OWNER_HANDLER_FALLBACK_LABEL,
          isOwner: true,
        };
        next = writeHandlerToClasses(next, row.dogId, fresh, wide, owner);
      }
    }
    seen.current = new Set(keys);
    if (next !== handlerAssignments) onHandlerAssignmentChange(next);
  }, [rows, handlerAssignments, dogs, onHandlerAssignmentChange]);

  const ownerFor = (dogId: string): HandlerInfo => {
    const dog = dogs.find(d => d.id === dogId);
    return {
      handlerId: dog?.ownerId ?? '',
      handlerName: dog?.ownerName || OWNER_HANDLER_FALLBACK_LABEL,
      isOwner: true,
    };
  };

  const trialLabel = (trialId: string | undefined): string => {
    const trial = trials.find(t => t.id === trialId);
    if (!trial) return 'another trial';
    return [trial.trialDate, trial.trialNumber ? `trial ${trial.trialNumber}` : '']
      .filter(Boolean)
      .join(' ');
  };

  // The class selector's own rule for telling two same-looking classes apart,
  // then the trial when the same class is entered in more than one trial.
  const labelsFor = (classIds: readonly string[]): Map<string, string> => {
    const infos = classIds.map(id => ({ id, info: classInfo.get(id) }));
    const disambiguate = buildClassDisambiguator(
      infos.map(({ info }) => ({
        name: info?.name,
        element: info?.element,
        level: info?.level,
        section: info?.section,
      }))
    );
    const base = infos.map(({ id, info }) => ({
      id,
      trialId: info?.trialId,
      label: buildFullClassLabel(
        { element: info?.element, level: info?.level, section: info?.section },
        disambiguate({
          name: info?.name,
          element: info?.element,
          level: info?.level,
          section: info?.section,
        }),
        info?.name
      ),
    }));
    const counts = new Map<string, number>();
    for (const row of base) counts.set(row.label, (counts.get(row.label) ?? 0) + 1);
    return new Map(
      base.map(row => [
        row.id,
        (counts.get(row.label) ?? 0) > 1 ? `${row.label} (${trialLabel(row.trialId)})` : row.label,
      ])
    );
  };

  const clearDeferrals = (dogId: string) => {
    const kept = deferredPairKeys.filter(key => !pairKeyDogIds(key).includes(dogId));
    if (kept.length !== deferredPairKeys.length) onDeferredChange(kept);
  };

  if (rows.length === 0) return null;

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
        const open = openDogs.has(dogId);
        const labels = labelsFor(classIds);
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
              onChange={event => {
                dogWide.current.set(dogId, event.target.value);
                clearDeferrals(dogId);
                onHandlerAssignmentChange(
                  writeHandlerToClasses(
                    handlerAssignments,
                    dogId,
                    classIds,
                    event.target.value,
                    ownerFor(dogId)
                  )
                );
              }}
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
                            {labels.get(classId) ?? 'Class'}
                          </label>
                          <Input
                            id={perId}
                            className="h-11"
                            placeholder="Owner"
                            value={typedHandlerName(
                              handlerAssignments[makeHandlerKey(dogId, classId)]
                            )}
                            onChange={event => {
                              clearDeferrals(dogId);
                              onHandlerAssignmentChange(
                                writeHandlerToClasses(
                                  handlerAssignments,
                                  dogId,
                                  [classId],
                                  event.target.value,
                                  ownerFor(dogId)
                                )
                              );
                            }}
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
