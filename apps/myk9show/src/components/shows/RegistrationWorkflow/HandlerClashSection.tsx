import React, { useCallback, useEffect, useMemo } from 'react';
import { UserRound } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useHandlerClassInfo } from './useHandlerClassInfo';
import { makeHandlerKey, OWNER_HANDLER_FALLBACK_LABEL } from '@/types/show-registration-types';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';
import { getDogDisplayName } from '@/types/dog-types';
import {
  clashHandlerName,
  clashQuestion,
  findHandlerClashes,
  isClashAnswered,
  type ClashExistingEntry,
  type HandlerClash,
} from './handlerClashes';

/** The section's DOM id; the wizard footer's "Go to the question" button scrolls here. */
export const HANDLER_CLASHES_ID = 'handler-clashes';
/** Marks a clash card still waiting for an answer, so the footer jumps to the right one. */
export const UNANSWERED_ATTR = 'data-unanswered';

export interface HandlerClashSectionProps {
  selectedDogs: string[];
  classSelections: ClassSelectionData[];
  existingEntries: readonly ClashExistingEntry[];
  handlerAssignments: Record<string, HandlerInfo>;
  onHandlerAssignmentChange: (assignments: Record<string, HandlerInfo>) => void;
  /** Dog pairs the exhibitor chose "Decide at the show" for. */
  deferredPairKeys: string[];
  onDeferredChange: (pairKeys: string[]) => void;
  /** How many questions still have no answer, and the first one's text; the wizard blocks Continue on it. */
  onPendingChange: (count: number, firstQuestion?: string | null) => void;
}

/**
 * MYK9-2021: asks who will handle a dog only when one owner has two dogs in the
 * same class (she cannot run both). Renders nothing otherwise. A typed handler
 * stays a name: no account, no email. "Decide at the show" leaves the
 * handler as the owner and stores nothing new but the choice itself.
 */
export const HandlerClashSection: React.FC<HandlerClashSectionProps> = ({
  selectedDogs,
  classSelections,
  existingEntries,
  handlerAssignments,
  onHandlerAssignmentChange,
  deferredPairKeys,
  onDeferredChange,
  onPendingChange,
}) => {
  const { dogs } = useDogStoreCompat();
  const classInfo = useHandlerClassInfo();

  const clashes = useMemo(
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

  const unanswered = clashes.filter(
    clash => !isClashAnswered(clash, handlerAssignments, deferredPairKeys)
  );
  const pending = unanswered.length;
  const firstQuestion = unanswered[0] ? clashQuestion(unanswered[0]) : null;
  useEffect(() => {
    onPendingChange(pending, firstQuestion);
  }, [pending, firstQuestion, onPendingChange]);
  // Leaving the Classes step must not leave a stale question holding Next.
  useEffect(() => () => onPendingChange(0, null), [onPendingChange]);

  // A deferral is stale once a handler is typed for the dog asked about (for example in
  // the per-dog field), so clearing that name later cannot leave it silently bypassing.
  useEffect(() => {
    const stale = clashes.filter(
      clash =>
        deferredPairKeys.includes(clash.pairKey) && isClashAnswered(clash, handlerAssignments, [])
    );
    if (stale.length === 0) return;
    const staleKeys = new Set(stale.map(clash => clash.pairKey));
    onDeferredChange(deferredPairKeys.filter(key => !staleKeys.has(key)));
  }, [clashes, handlerAssignments, deferredPairKeys, onDeferredChange]);

  const writeHandler = useCallback(
    (clash: HandlerClash, handler: HandlerInfo) => {
      const next = { ...handlerAssignments };
      for (const classId of clash.subjectClassIds) {
        next[makeHandlerKey(clash.subjectDogId, classId)] = handler;
      }
      onHandlerAssignmentChange(next);
    },
    [handlerAssignments, onHandlerAssignmentChange]
  );

  const ownerHandler = (clash: HandlerClash): HandlerInfo => {
    const dog = dogs.find(d => d.id === clash.subjectDogId);
    return {
      handlerId: dog?.ownerId ?? '',
      handlerName: dog?.ownerName || OWNER_HANDLER_FALLBACK_LABEL,
      isOwner: true,
    };
  };

  if (clashes.length === 0) return null;

  return (
    <div
      id={HANDLER_CLASHES_ID}
      className="mt-4 scroll-mt-24 space-y-3"
      data-testid="handler-clashes"
    >
      {clashes.map(clash => {
        const deferred = deferredPairKeys.includes(clash.pairKey);
        const inputId = `handler-clash-${clash.pairKey}`;
        return (
          <div
            key={clash.pairKey}
            className="rounded-lg border p-4 space-y-3"
            {...(isClashAnswered(clash, handlerAssignments, deferredPairKeys)
              ? {}
              : { [UNANSWERED_ATTR]: 'true' })}
          >
            <div className="flex items-start gap-2">
              <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <label htmlFor={inputId} className="text-sm font-medium">
                {clashQuestion(clash)}
              </label>
            </div>
            <Input
              id={inputId}
              className="h-11"
              placeholder="Handler's name"
              value={clashHandlerName(clash, handlerAssignments)}
              onChange={event => {
                const value = event.target.value;
                if (deferred) {
                  onDeferredChange(deferredPairKeys.filter(key => key !== clash.pairKey));
                }
                writeHandler(
                  clash,
                  value.trim()
                    ? { handlerId: '', handlerName: value, isOwner: false }
                    : ownerHandler(clash)
                );
              }}
            />
            <label
              htmlFor={`${inputId}-later`}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-1"
            >
              <Checkbox
                id={`${inputId}-later`}
                checked={deferred}
                onCheckedChange={value => {
                  if (value !== true) {
                    onDeferredChange(deferredPairKeys.filter(key => key !== clash.pairKey));
                    return;
                  }
                  writeHandler(clash, ownerHandler(clash));
                  onDeferredChange([...deferredPairKeys, clash.pairKey]);
                }}
              />
              <span className="text-sm">Decide at the show</span>
            </label>
          </div>
        );
      })}
    </div>
  );
};
