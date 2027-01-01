import { useCallback, useMemo, useRef, useState } from 'react';
import type { PaperResult } from '../paper-scoring-types';
import type { ScoringEntry } from '../types';

/** What a dog's form holds. */
export interface PaperFormValues {
  result: PaperResult | null;
  timeDigits: string;
  faults: number;
  reason: string;
}

export interface PaperDraftStore {
  get: (entryId: string) => PaperFormValues | undefined;
  set: (entry: ScoringEntry, values: PaperFormValues) => void;
  discard: (entryId: string) => void;
}

interface Draft {
  entry: ScoringEntry;
  values: PaperFormValues;
}

/**
 * What the secretary has entered and not saved, per dog. It outlives the form, so switching
 * dogs or views keeps it (MYK9-3901). A dog with a draft also stays listed when another device
 * takes it out of the class (MYK9-3833); Save then says why it is refused.
 */
export function usePaperDrafts(classId: string | undefined, entries: ScoringEntry[]) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(() => new Map());
  // Read by a save that resolves after its form is gone, so it cannot wait for a render.
  const latest = useRef(drafts);
  const commit = useCallback((change: (next: Map<string, Draft>) => void) => {
    const next = new Map(latest.current);
    change(next);
    latest.current = next;
    setDrafts(next);
  }, []);

  const store = useMemo<PaperDraftStore>(
    () => ({
      get: entryId => latest.current.get(entryId)?.values,
      set: (entry, values) => commit(next => next.set(entry.entryId, { entry, values })),
      discard: entryId => {
        if (latest.current.has(entryId)) commit(next => next.delete(entryId));
      },
    }),
    [commit]
  );

  const held = useMemo(() => {
    const inClass = new Set(entries.map(entry => entry.entryId));
    return [...drafts.values()]
      .map(draft => draft.entry)
      .filter(entry => entry.classId === classId && !inClass.has(entry.entryId));
  }, [classId, drafts, entries]);
  const listed = useMemo(
    () => (held.length > 0 ? [...entries, ...held] : entries),
    [entries, held]
  );
  const heldIds = useMemo(() => new Set(held.map(entry => entry.entryId)), [held]);
  const draftIds = useMemo(() => new Set(drafts.keys()), [drafts]);

  return { store, listed, heldIds, draftIds };
}
