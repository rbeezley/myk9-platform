import { useMemo } from 'react';
import { useNow } from '@/hooks/useNow';
import { useTrialStore } from '@/store/trialStore';
import type { AttentionItem } from '@/hooks/useMyShows';
import type { Show } from '@/types/show-types';
import { buildEntryCloseItems } from './entryCloseAttention';

/** Ticks each minute so the strip follows the window while the dashboard stays open. */
export function useEntryCloseAttention(upcoming: readonly Show[]): AttentionItem[] {
  const now = useNow(60_000);
  const trials = useTrialStore(state => state.trials);
  return useMemo(
    () => buildEntryCloseItems(upcoming, trials, new Date(now)),
    [upcoming, trials, now]
  );
}
