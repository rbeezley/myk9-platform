/**
 * Wiring for the wizard's entries panel.
 *
 * Both hooks read stores the wizard already subscribes to — the replicated
 * dog / class / trial stores and the cart store. Nothing here opens a new data
 * path, and the panel itself performs no mutation beyond the cart-store removal
 * the payment step already owned.
 */

import { useCallback, useMemo, useState } from 'react';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import { useTrialStore } from '@/store/trialStore';
import { useCartItems, useCartStore } from '@/store/cartStore';
import { toast } from 'sonner';
import type { ClassSelectionData } from '@/types/show-registration-types';
import type { FeeCalculationResult } from '../PaymentStep/types';
import { REMOVE_FROM_ENTRY_FAILED, removeClassFromSelections } from '../ClassSelectionStep.helpers';
import {
  cartItemsFromFeeBreakdown,
  groupCartByDogAndDay,
  type PanelClass,
  type PanelDog,
  type PanelDogGroup,
  type PanelTrial,
} from './EntriesPanel.helpers';

interface EntriesPanelGroupsInput {
  selectedDogIds: string[];
  feeCalculation: FeeCalculationResult;
}

/** The panel's itemised rows, grouped per dog and trial day. */
export function useEntriesPanelGroups({
  selectedDogIds,
  feeCalculation,
}: EntriesPanelGroupsInput): PanelDogGroup[] {
  const { dogs } = useDogStoreCompat();
  const { classes: queryClasses = [] } = useClassStoreCompat();
  const trials = useTrialStore(s => s.trials);
  const trialClasses = useTrialStore(s => s.trialClasses);

  const dogsById = useMemo(() => new Map<string, PanelDog>(dogs.map(dog => [dog.id, dog])), [dogs]);
  // Replicated classes first, the same order `ClassSelectionStep` uses: the
  // class query is a PostgREST read, so in a cold or offline secretary
  // late-entry flow it is empty while `trialClasses` already holds the row. The
  // query only fills ids replication does not have.
  const classesById = useMemo(() => {
    const byId = new Map<string, PanelClass>();
    for (const [trialId, replicated] of Object.entries(trialClasses)) {
      for (const cls of replicated) {
        byId.set(cls.id, {
          id: cls.id,
          trialId,
          element: cls.element,
          level: cls.level,
          section: cls.section,
          className: cls.name,
        });
      }
    }
    for (const klass of queryClasses) {
      if (!byId.has(klass.id)) byId.set(klass.id, klass);
    }
    return byId;
  }, [trialClasses, queryClasses]);
  const trialsById = useMemo(
    () => new Map<string, PanelTrial>((trials || []).map(trial => [trial.id, trial])),
    [trials]
  );

  return useMemo(() => {
    const waitlisted = new Set(
      feeCalculation.breakdown.flatMap(dog =>
        dog.classes
          .filter(cls => cls.waitlistChosen || cls.queuedBehindOwnEntry)
          .map(cls => `${dog.dogId}:${cls.classId}`)
      )
    );
    return groupCartByDogAndDay(
      cartItemsFromFeeBreakdown(feeCalculation.breakdown),
      dogsById,
      classesById,
      trialsById,
      selectedDogIds
    ).map(group => ({
      ...group,
      lines: group.lines.map(line =>
        waitlisted.has(line.lineKey) ? { ...line, isWaitlist: true } : line
      ),
    }));
  }, [feeCalculation.breakdown, dogsById, classesById, trialsById, selectedDogIds]);
}

interface RemoveEntryLine {
  removeLine: (dogId: string, classId: string) => Promise<void>;
  removingLineKey: string | null;
}

/**
 * Remove one fee line on the payment step: the cart row first, then the
 * wizard's own selection. Lifted out of `PaymentStep` unchanged when the
 * fee-line list moved into the panel; the panel asks for confirmation before
 * calling this (see `EntriesPanel.removeConfirm`).
 */
export function useRemoveEntryLine(
  classSelections: ClassSelectionData[],
  onClassSelectionChange?: ((selections: ClassSelectionData[]) => void | Promise<void>) | undefined,
  // MYK9-3010: false in staff desk workflows, where the loaded cart is the staff member's own.
  ownsCart = true
): RemoveEntryLine {
  const cartItems = useCartItems();
  const removeItem = useCartStore(state => state.removeItem);
  const [removingLineKey, setRemovingLineKey] = useState<string | null>(null);

  const removeLine = useCallback(
    async (dogId: string, classId: string) => {
      if (!onClassSelectionChange) return;
      setRemovingLineKey(`${dogId}:${classId}`);
      try {
        const cartItem = !ownsCart
          ? undefined
          : cartItems.find(item => item.dog_id === dogId && item.class_id === classId);
        if (cartItem) {
          const success = await removeItem(cartItem.id);
          if (!success) {
            toast.error(REMOVE_FROM_ENTRY_FAILED);
            return;
          }
        }
        await onClassSelectionChange(removeClassFromSelections(classSelections, dogId, classId));
      } finally {
        setRemovingLineKey(null);
      }
    },
    [cartItems, classSelections, onClassSelectionChange, ownsCart, removeItem]
  );

  return { removeLine, removingLineKey };
}
