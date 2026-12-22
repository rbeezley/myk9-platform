import React, { useMemo, useState } from 'react';
import { UserRound } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { makeHandlerKey, OWNER_HANDLER_FALLBACK_LABEL } from '@/types/show-registration-types';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';
import { getDogDisplayName } from '@/types/dog-types';
import { useTrialStore } from '@/store/trialStore';
import {
  buildClassDisambiguatorsByGroup,
  buildFullClassLabel,
} from '@/features/_shared/classLabel';
import { readDogHandler, typedHandlerName, writeHandlerToClasses } from './dogHandlerAssignments';
import { useHandlerClassInfo } from './useHandlerClassInfo';
import { useHandlerClashes } from './useHandlerClashes';
import { isClashAnswered, type ClashExistingEntry } from './handlerClashes';

export interface DogHandlerSectionProps {
  showId: string;
  selectedDogs: string[];
  classSelections: ClassSelectionData[];
  handlerAssignments: Record<string, HandlerInfo>;
  onHandlerAssignmentChange: (assignments: Record<string, HandlerInfo>) => void;
  /** With the next two, the one-line summary agrees with the same-class question. */
  existingEntries?: readonly ClashExistingEntry[];
  deferredPairKeys?: readonly string[];
}

const NO_ENTRIES: readonly ClashExistingEntry[] = [];

/**
 * MYK9-3296: a dog's handler reads as one line until Change opens it.
 *
 * MYK9-3094: one handler field per dog, applied to every class the dog is
 * entered in, with a per-class exception. Optional: blank means the owner
 * handles. The same-class question (MYK9-2021) writes the same map, so it is
 * answered by whatever is typed here and still asks when a pair is unresolved.
 */
export const DogHandlerSection: React.FC<DogHandlerSectionProps> = ({
  showId,
  selectedDogs,
  classSelections,
  handlerAssignments,
  onHandlerAssignmentChange,
  existingEntries = NO_ENTRIES,
  deferredPairKeys = [],
}) => {
  const clashes = useHandlerClashes(selectedDogs, classSelections, existingEntries);
  const { dogs } = useDogStoreCompat();
  const classInfo = useHandlerClassInfo();
  const allTrials = useTrialStore(s => s.trials);
  // The show's own trials in the class selector's order, so ordinals match what is shown above.
  const trials = useMemo(
    () =>
      allTrials
        .filter(t => t.showId === showId)
        .sort((a, b) => {
          const orderA = a.order ? parseInt(a.order, 10) : Infinity;
          const orderB = b.order ? parseInt(b.order, 10) : Infinity;
          if (orderA !== orderB) return orderA - orderB;
          return (a.trialDate || '').localeCompare(b.trialDate || '');
        }),
    [allTrials, showId]
  );
  const [openDogs, setOpenDogs] = useState<ReadonlySet<string>>(() => new Set());
  const [editingDogs, setEditingDogs] = useState<ReadonlySet<string>>(() => new Set());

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

  const ownerFor = (dogId: string): HandlerInfo => {
    const dog = dogs.find(d => d.id === dogId);
    return {
      handlerId: dog?.ownerId ?? '',
      handlerName: dog?.ownerName || OWNER_HANDLER_FALLBACK_LABEL,
      isOwner: true,
    };
  };

  // Date and trial number; when those still collide (same-day trials with a
  // missing or repeated number) the trial's position in the show tells them apart.
  const trialLabel = (trialId: string | undefined): string => {
    const base = (id: string | undefined): string => {
      const trial = trials.find(t => t.id === id);
      if (!trial) return 'another trial';
      return [trial.trialDate, trial.trialNumber ? `trial ${trial.trialNumber}` : '']
        .filter(Boolean)
        .join(' ');
    };
    const label = base(trialId);
    const same = trials.filter(t => base(t.id) === label);
    return same.length > 1 ? `${label} #${same.findIndex(t => t.id === trialId) + 1}` : label;
  };

  // The class selector's own rule for telling two same-looking classes apart,
  // then the trial when the same class is entered in more than one trial.
  const labelsFor = (classIds: readonly string[]): Map<string, string> => {
    const infos = classIds.map(id => ({ id, info: classInfo.get(id) }));
    // buildClassDisambiguator is a single-trial contract: scope it per trial, and
    // over every class the trial offers so the label matches the class chip.
    const trialIds = new Set(infos.map(({ info }) => info?.trialId ?? ''));
    const disambiguatorFor = buildClassDisambiguatorsByGroup(
      [...classInfo.values()]
        .filter(info => trialIds.has(info.trialId))
        .map(info => ({
          name: info.name,
          element: info.element,
          level: info.level,
          section: info.section,
          trialId: info.trialId,
        })),
      cls => cls.trialId
    );
    const base = infos.map(({ id, info }) => ({
      id,
      trialId: info?.trialId,
      label: buildFullClassLabel(
        { element: info?.element, level: info?.level, section: info?.section },
        disambiguatorFor(info?.trialId ?? '')({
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

  if (rows.length === 0) return null;

  const flip = (set: typeof setOpenDogs, dogId: string) =>
    set(prev => {
      const next = new Set(prev);
      if (!next.delete(dogId)) next.add(dogId);
      return next;
    });

  const summaryFor = (dogId: string, sharedName: string, mixed: boolean): string => {
    if (mixed) return 'different for some classes';
    if (sharedName) return sharedName;
    const asked = clashes.filter(clash => clash.subjectDogId === dogId);
    if (asked.some(clash => !isClashAnswered(clash, handlerAssignments, deferredPairKeys))) {
      return 'not chosen yet';
    }
    if (asked.some(clash => deferredPairKeys.includes(clash.pairKey))) return 'decide at the show';
    return 'the owner';
  };

  return (
    <div className="mt-4 space-y-3" data-testid="dog-handlers">
      {rows.map(({ dogId, classIds }) => {
        const dog = dogs.find(d => d.id === dogId);
        const name = dog ? getDogDisplayName(dog) : 'this dog';
        const view = readDogHandler(handlerAssignments, dogId, classIds);
        const open = openDogs.has(dogId);
        const editing = editingDogs.has(dogId);
        const labels = labelsFor(classIds);
        const inputId = `dog-handler-${dogId}`;
        return (
          <div key={dogId} className="rounded-lg border px-4 py-1 space-y-3">
            <div className="flex flex-wrap items-center gap-x-3">
              <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
              <p className="min-w-0 flex-1 basis-40 break-words text-sm">
                Handler for {name}:{' '}
                <span className="font-semibold">
                  {summaryFor(dogId, view.sharedName, view.mixed)}
                </span>
              </p>
              <Button
                type="button"
                variant="link"
                className="h-auto min-h-11 px-0 text-sm"
                aria-expanded={editing}
                aria-label={`${editing ? 'Done' : 'Change'} handler for ${name}`}
                onClick={() => flip(setEditingDogs, dogId)}
              >
                {editing ? 'Done' : 'Change'}
              </Button>
            </div>
            {editing && (
              <div className="space-y-1">
                <label htmlFor={inputId} className="text-sm text-muted-foreground">
                  Handler&apos;s name
                </label>
                <Input
                  id={inputId}
                  aria-label={`Handler's name for ${name}`}
                  className="h-11"
                  placeholder={view.mixed ? 'Different for some classes' : 'Blank means the owner'}
                  value={view.sharedName}
                  onChange={event => {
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
              </div>
            )}
            {editing && classIds.length > 1 && (
              <>
                <Button
                  type="button"
                  variant="link"
                  className="h-auto min-h-11 px-0 text-sm"
                  aria-expanded={open}
                  onClick={() => flip(setOpenDogs, dogId)}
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
