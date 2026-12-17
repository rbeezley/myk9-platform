/**
 * MYK9-3092: runs "Apply to all trials" / "Same as previous trial" for the class step and
 * undoes it again. The plan (what may be copied, what is skipped and why) is pure and lives in
 * `ClassSelectionStep.copyPlan`; this hook only carries it out through the same cart and
 * selection writes a single chip tap uses, so a copy can never do more than a tap could.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { CartItemWithDetails, NewCartItem } from '@/store/cartStore';
import { useCartStore } from '@/store/cartStore';
import type { ClassSelectionData } from '@/types/show-registration-types';
import type { Dog } from '@/types/dog-types';
import type { ElementGroup } from './ClassSelectionStep.types';
import {
  planCopy,
  type CopyAddition,
  type CopyPlan,
  type CopySkip,
} from './ClassSelectionStep.copyPlan';
import {
  addClassToSelections,
  findCartItem,
  getSelectionForDog,
  removeClassFromSelections,
} from './ClassSelectionStep.helpers';
import { enrichElementGroups, type EnrichContext } from './ClassSelectionStep.enrich';

export interface ClassCopyResult {
  dogId: string;
  /** The trial whose button was pressed; the result is shown there. */
  originTrialId: string;
  mode: 'all' | 'previous';
  added: CopyAddition[];
  skipped: CopySkip[];
  alreadySelected: number;
}

interface TrialLike {
  id: string;
  registryId?: string | null | undefined;
  trialType?: string | undefined;
}

interface UseClassCopyParams {
  showTrials: readonly TrialLike[];
  groupsByTrial: ReadonlyMap<string, ElementGroup[]>;
  dogs: readonly Dog[];
  /** Builds the enrichment context for the current render (read at click time). */
  getContext: () => EnrichContext;
  useCartFlow: boolean;
  isCartReady: boolean;
  onBlockedByCart: () => void;
  classSelections: ClassSelectionData[];
  onSelectionChange: (selections: ClassSelectionData[]) => void;
  addItem: (item: NewCartItem) => Promise<boolean>;
  removeItem: (itemId: string) => Promise<boolean>;
  /** The step's shared in-flight flag, so a copy and a chip tap never overlap. */
  addingItemRef: { current: string | null };
  expandTrials: (trialIds: string[]) => void;
}

const COPY_IN_FLIGHT = 'class-copy';

const currentCartItems = (): CartItemWithDetails[] => useCartStore.getState().cart?.items ?? [];

export function useClassCopy(params: UseClassCopyParams) {
  const [result, setResult] = useState<ClassCopyResult | null>(null);
  const [busy, setBusy] = useState(false);
  /** The trial whose button started the work in flight, so only it shows the progress line. */
  const [busyTrialId, setBusyTrialId] = useState<string | null>(null);
  const [busyDogId, setBusyDogId] = useState<string | null>(null);
  const busyRef = useRef(false);
  // The selections prop moves while the awaits below run; always write against the latest.
  const selectionsRef = useRef(params.classSelections);
  selectionsRef.current = params.classSelections;
  const paramsRef = useRef(params);
  paramsRef.current = params;
  // Leaving the step mid-copy must stop the loop: the dog may be removed on Step 1 next.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(
    async (dogId: string, sourceTrialId: string, mode: 'all' | 'previous', targetIds: string[]) => {
      const p = paramsRef.current;
      if (busyRef.current || p.addingItemRef.current !== null) return;
      if (p.useCartFlow && !p.isCartReady) {
        p.onBlockedByCart();
        return;
      }
      busyRef.current = true;
      // Held for the whole copy so a chip tap cannot interleave with its cart writes.
      p.addingItemRef.current = COPY_IN_FLIGHT;
      setBusy(true);
      setBusyTrialId(mode === 'previous' ? (targetIds[0] ?? sourceTrialId) : sourceTrialId);
      setBusyDogId(dogId);
      try {
        const ctx = p.getContext();
        const dog = p.dogs.find(d => d.id === dogId);
        const groups = new Map(
          p.showTrials.map(trial => [
            trial.id,
            enrichElementGroups(ctx, dogId, dog, trial, p.groupsByTrial.get(trial.id) ?? []),
          ])
        );
        const plan: CopyPlan = planCopy({
          sourceTrialId,
          targetTrialIds: targetIds,
          groupsByTrial: groups,
          sourceScope: mode === 'all' ? 'current' : 'held',
        });

        const added: CopyAddition[] = [];
        const skipped = [...plan.skipped];
        // Selections are written after EVERY row, never at the end, so the cart and the wizard
        // agree at each instant even if the exhibitor leaves the step mid-copy.
        let selections = selectionsRef.current;
        const record = (addition: CopyAddition) => {
          const already = getSelectionForDog(selections, dogId).selectedClasses.some(
            c => c.classId === addition.classId
          );
          if (!already) {
            selections = addClassToSelections(
              selections,
              dogId,
              addition.trialId,
              addition.classId
            );
            p.onSelectionChange(selections);
          }
          added.push(addition);
        };
        for (const addition of plan.additions) {
          if (!p.useCartFlow) {
            record(addition);
            continue;
          }
          if (!mountedRef.current) break;
          const ok = await p.addItem({
            dogId,
            classId: addition.classId,
            entryFeeCents: Math.round(addition.fee * 100),
          });
          if (ok && !mountedRef.current) {
            // The step closed while this row was being written; take it straight back off.
            const row = findCartItem(currentCartItems(), dogId, addition.classId);
            if (row) await p.removeItem(row.id);
            break;
          }
          if (ok) record(addition);
          else
            skipped.push({
              trialId: addition.trialId,
              label: addition.label,
              kind: 'failed',
              reason: "We couldn't add this one. Try it from the class list.",
            });
        }

        if (!mountedRef.current) return;
        if (added.length > 0) p.expandTrials([...new Set(added.map(a => a.trialId))]);
        setResult({
          dogId,
          // The result belongs where the button was pressed: the target for "previous".
          originTrialId: mode === 'previous' ? (targetIds[0] ?? sourceTrialId) : sourceTrialId,
          mode,
          added,
          skipped,
          alreadySelected: plan.alreadySelected,
        });
      } finally {
        busyRef.current = false;
        p.addingItemRef.current = null;
        if (mountedRef.current) {
          setBusy(false);
          setBusyTrialId(null);
          setBusyDogId(null);
        }
      }
    },
    []
  );

  const undo = useCallback(async () => {
    const p = paramsRef.current;
    const current = result;
    if (!current || busyRef.current || p.addingItemRef.current !== null) return;
    if (p.useCartFlow && !p.isCartReady) {
      p.onBlockedByCart();
      return;
    }
    busyRef.current = true;
    p.addingItemRef.current = COPY_IN_FLIGHT;
    setBusy(true);
    setBusyTrialId(current.originTrialId);
    setBusyDogId(current.dogId);
    try {
      let selections = selectionsRef.current;
      let failures = 0;
      for (const addition of current.added) {
        if (!mountedRef.current) return;
        if (p.useCartFlow) {
          const item = findCartItem(currentCartItems(), current.dogId, addition.classId);
          if (item && !(await p.removeItem(item.id))) {
            failures += 1;
            continue;
          }
        }
        // Written as each row goes, so the cart and the wizard never disagree.
        selections = removeClassFromSelections(selections, current.dogId, addition.classId);
        p.onSelectionChange(selections);
      }
      if (!mountedRef.current) return;
      if (failures > 0) {
        toast.error(
          `We couldn't take ${failures} class${failures === 1 ? '' : 'es'} back off. Uncheck them in the list.`
        );
      }
      setResult(null);
    } finally {
      busyRef.current = false;
      p.addingItemRef.current = null;
      if (mountedRef.current) {
        setBusy(false);
        setBusyTrialId(null);
        setBusyDogId(null);
      }
    }
  }, [result]);

  const dismiss = useCallback(() => setResult(null), []);

  return { result, busy, busyTrialId, busyDogId, run, undo, dismiss };
}
