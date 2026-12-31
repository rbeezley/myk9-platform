import { useEffect } from 'react';
import type { ScoringEntry } from '../types';

/** Tells the page which dog's form holds something not saved, or that none does (MYK9-3833). */
export function useReportDraft(
  entry: ScoringEntry,
  hasDraft: boolean,
  onDraftChange: ((entry: ScoringEntry | null) => void) | undefined
): void {
  useEffect(() => {
    onDraftChange?.(hasDraft ? entry : null);
  }, [onDraftChange, hasDraft, entry]);
  useEffect(() => () => onDraftChange?.(null), [onDraftChange]);
}
