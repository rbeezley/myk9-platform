import { useMemo } from 'react';
import type { AttentionItem } from '@/hooks/useMyShows';
import type { Show } from '@/types/show-types';
import { AttentionNeededStrip } from './AttentionNeededStrip';
import { useEntryCloseAttention } from './useEntryCloseAttention';

interface DashboardAttentionStripProps {
  items: AttentionItem[];
  upcoming: readonly Show[];
  countFailed?: boolean;
}

/**
 * The strip plus the entry-close rows (MYK9-3315). The minute tick lives here, so the clock
 * re-renders this strip rather than the whole dashboard. Urgent rows sort first, as `useMyShows`
 * ordered them before the close rows were merged in.
 */
export function DashboardAttentionStrip({
  items,
  upcoming,
  countFailed,
}: DashboardAttentionStripProps) {
  const entryCloseItems = useEntryCloseAttention(upcoming);
  const merged = useMemo(
    () =>
      [...items, ...entryCloseItems].sort((a, b) =>
        a.kind === b.kind ? 0 : a.kind === 'urgent' ? -1 : 1
      ),
    [items, entryCloseItems]
  );
  return <AttentionNeededStrip items={merged} countFailed={countFailed ?? false} />;
}
