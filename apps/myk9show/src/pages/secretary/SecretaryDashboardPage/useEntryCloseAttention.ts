import { useMemo } from 'react';
import { useEntryWindowTimezone } from '@/hooks/useEntryWindowTimezone';
import { useNow } from '@/hooks/useNow';
import { useTrialStore } from '@/store/trialStore';
import type { AttentionItem } from '@/hooks/useMyShows';
import type { Show } from '@/types/show-types';
import { buildEntryCloseItems } from './entryCloseAttention';

/**
 * Ticks each minute so the strip follows the window while the dashboard stays open. Called from
 * the strip's own wrapper, so the tick re-renders the strip, not the whole page.
 */
export function useEntryCloseAttention(upcoming: readonly Show[]): AttentionItem[] {
  const now = useNow(60_000);
  const trials = useTrialStore(state => state.trials);
  // The same readiness the Upcoming card uses once a show has no trial of its own.
  const { isReady } = useEntryWindowTimezone(undefined);
  return useMemo(
    () => buildEntryCloseItems(upcoming, trials, new Date(now), isReady),
    [upcoming, trials, now, isReady]
  );
}
