import { useEffect, useMemo } from 'react';
import { create } from 'zustand';

import type { PrimaryTabDef } from '@/components/common/PrimaryTabs';

/**
 * MYK9-3254: the Needs Attention count on the tab strip. Only the two pages that already build the
 * attention snapshot (Show Desk and Needs Attention) publish it, so every other tab pays nothing
 * (measured: building it in the shell blocked Entry Forms for about 1.6 s on a 517-entry show).
 */
interface ShowAttentionLabelState {
  showId: string | null;
  label: string | null;
  publish: (showId: string, label: string) => void;
  clear: (showId: string) => void;
}

export const useShowAttentionLabelStore = create<ShowAttentionLabelState>(set => ({
  showId: null,
  label: null,
  publish: (showId, label) => set({ showId, label }),
  clear: showId => set(state => (state.showId === showId ? { showId: null, label: null } : state)),
}));

/** The label to show on the tab for this show, or undefined until a page has published it. */
export function useShowAttentionTabLabel(showId: string): string | undefined {
  return useShowAttentionLabelStore(state =>
    state.showId === showId ? (state.label ?? undefined) : undefined
  );
}

export function usePublishShowAttentionLabel(showId: string, label: string): void {
  const publish = useShowAttentionLabelStore(state => state.publish);
  const clear = useShowAttentionLabelStore(state => state.clear);
  useEffect(() => {
    publish(showId, label);
  }, [label, publish, showId]);
  useEffect(() => () => clear(showId), [clear, showId]);
}

/** The tab strip with the published count on the Needs Attention tab (no count until published). */
export function useTabsWithAttentionCount(showId: string, tabs: PrimaryTabDef[]): PrimaryTabDef[] {
  const label = useShowAttentionTabLabel(showId);
  return useMemo(
    () => tabs.map(tab => (tab.id === 'attention' && label ? { ...tab, count: label } : tab)),
    [label, tabs]
  );
}
