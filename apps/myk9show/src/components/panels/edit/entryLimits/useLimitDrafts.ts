import { useCallback, useState } from 'react';
import { limitTextToSave } from '../trialEntryLimitText';

/**
 * What has been typed into a set of limit boxes and not yet saved, by row id. A draft exists only
 * for a box that differs from what was stored as it was typed: a box put back to its stored number
 * is not a change, so it never writes over a newer one and never holds Save.
 */
export function useLimitDrafts() {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(() => new Map());
  const type = useCallback((id: string, text: string, stored: number | null) => {
    setDrafts(current => {
      const next = new Map(current);
      if (limitTextToSave(text) === (stored || null)) next.delete(id);
      else next.set(id, text);
      return next;
    });
  }, []);
  const clear = useCallback(() => setDrafts(new Map()), []);
  return { drafts, type, clear };
}
