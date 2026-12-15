/**
 * MYK9-3092: runs "Apply to all trials" / "Same as previous trial" for the class step and
 * undoes it again. The plan (what may be copied, what is skipped and why) is pure and lives in
 * `ClassSelectionStep.copyPlan`; this hook only carries it out through the same cart and
 * selection writes a single chip tap uses, so a copy can never do more than a tap could.
 */
import { useCallback, useRef, useState } from 'react';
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

const currentCartItems = (): CartItemWithDetails[] => useCartStore.getState().cart?.items ?? [];

export function useClassCopy(params: UseClassCopyParams) {
  const [result, setResult] = useState<ClassCopyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // The selections prop moves while the awaits below run; always write against the latest.
  const selectionsRef = useRef(params.classSelections);
  selectionsRef.current = params.classSelections;
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const run = useCallback(
    async (dogId: string, sourceTrialId: string, mode: 'all' | 'previous', targetIds: string[]) => {
      const p = paramsRef.current;
      if (busyRef.current || p.addingItemRef.current !== null) return;
      if (p.useCartFlow && !p.isCartReady) {
        p.onBlockedByCart();
        return;
      }
      busyRef.current = true;
      setBusy(true);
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
        });

        const added: CopyAddition[] = [];
        const skipped = [...plan.skipped];
        for (const addition of plan.additions) {
          if (!p.useCartFlow) {
            added.push(addition);
            continue;
          }
          p.addingItemRef.current = `${dogId}-${addition.classId}`;
          let ok = false;
          try {
            ok = await p.addItem({
              dogId,
              classId: addition.classId,
              entryFeeCents: addition.fee * 100,
            });
          } finally {
            p.addingItemRef.current = null;
          }
          if (ok) added.push(addition);
          else
            skipped.push({
              trialId: addition.trialId,
              label: addition.label,
              kind: 'failed',
              reason: "We couldn't add this one. Try it from the class list.",
            });
        }

        let next = selectionsRef.current;
        for (const addition of added) {
          const already = getSelectionForDog(next, dogId).selectedClasses.some(
            c => c.classId === addition.classId
          );
          if (!already)
            next = addClassToSelections(next, dogId, addition.trialId, addition.classId);
        }
        if (added.length > 0) {
          p.onSelectionChange(next);
          p.expandTrials([...new Set(added.map(a => a.trialId))]);
        }
        setResult({
          dogId,
          originTrialId: sourceTrialId,
          mode,
          added,
          skipped,
          alreadySelected: plan.alreadySelected,
        });
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    []
  );

  const undo = useCallback(async () => {
    const p = paramsRef.current;
    const current = result;
    if (!current || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      let next = selectionsRef.current;
      let failures = 0;
      for (const addition of current.added) {
        if (p.useCartFlow) {
          const item = findCartItem(currentCartItems(), current.dogId, addition.classId);
          if (item && !(await p.removeItem(item.id))) {
            failures += 1;
            continue;
          }
        }
        next = removeClassFromSelections(next, current.dogId, addition.classId);
      }
      p.onSelectionChange(next);
      if (failures > 0) {
        toast.error(
          `We couldn't take ${failures} class${failures === 1 ? '' : 'es'} back off. Uncheck them in the list.`
        );
      }
      setResult(null);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [result]);

  const dismiss = useCallback(() => setResult(null), []);

  return { result, busy, run, undo, dismiss };
}
