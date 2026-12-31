import { useMemo, useState } from 'react';
import type { ScoringEntry } from '../types';

/**
 * MYK9-3833: a dog with something typed stays listed when another device takes it out of the
 * class, so the screen never moves off an unsaved score. Save then says why it is refused.
 */
export function useHeldDraft(entries: ScoringEntry[]) {
  const [draft, setDraft] = useState<ScoringEntry | null>(null);
  const held = draft && !entries.some(entry => entry.entryId === draft.entryId) ? draft : null;
  const listed = useMemo(() => (held ? [...entries, held] : entries), [entries, held]);
  return { listed, draft, setDraft, heldEntryId: held?.entryId };
}
