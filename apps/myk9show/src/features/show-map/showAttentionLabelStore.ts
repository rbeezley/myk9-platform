import { useEffect, useMemo } from 'react';
import { create } from 'zustand';

import type { PrimaryTabDef } from '@/components/common/PrimaryTabs';

/**
 * MYK9-3254: the Needs Attention count on the tab strip. Exactly one component publishes it at any
 * time: Show Desk's panel (and the Needs Attention page) from the snapshot it already builds, and
 * `AttentionCountPublisher` everywhere else, deferred so Entry Forms is not blocked on arrival
 * (building it beside that page cost about 1.6 s on a 517-entry show). Nothing is published while a
 * read behind the count is pending, so the last count stays (and "?" shows before the first one);
 * a failed read publishes a floor or "?", never nothing. A zero is not shown.
 */
interface ShowAttentionLabelState {
  showId: string | null;
  label: string | null;
  publish: (showId: string, label: string) => void;
}

export const useShowAttentionLabelStore = create<ShowAttentionLabelState>(set => ({
  showId: null,
  label: null,
  publish: (showId, label) => set({ showId, label }),
}));

/** What the tab shows while nothing reliable is known, loading included. */
export const ATTENTION_LABEL_UNKNOWN = '?';

/** The label to show on the tab for this show, or undefined until a page has published it. */
export function useShowAttentionTabLabel(showId: string): string | undefined {
  return useShowAttentionLabelStore(state =>
    state.showId === showId ? (state.label ?? undefined) : undefined
  );
}

/** `null` publishes nothing: the count is not known yet, and the tab keeps what it had. */
export function usePublishShowAttentionLabel(showId: string, label: string | null): void {
  const publish = useShowAttentionLabelStore(state => state.publish);
  useEffect(() => {
    if (label === null) return;
    publish(showId, label);
  }, [label, publish, showId]);
}

/**
 * What a screen reader says for the tab. The visible text is the label with a bare "3", "3+" or
 * "?" after it; these are the approved wordings, each starting with the visible label.
 */
export function attentionTabName(label: string, tabLabel: string): string {
  if (label === '?') return `${tabLabel}, task count unavailable`;
  if (label.endsWith('+')) {
    return `${tabLabel}, at least ${label.slice(0, -1)} ${label === '1+' ? 'task' : 'tasks'}, some checks unavailable`;
  }
  return `${tabLabel}, ${label} ${label === '1' ? 'task' : 'tasks'}`;
}

/**
 * The tab strip with the last published count on the Needs Attention tab; none when zero. Until a
 * page has published a count for this show the tab says "?" (owner, 2026-12-21): a bare label
 * would read as zero while the reads behind the count are still loading.
 */
export function useTabsWithAttentionCount(showId: string, tabs: PrimaryTabDef[]): PrimaryTabDef[] {
  const label = useShowAttentionTabLabel(showId) ?? ATTENTION_LABEL_UNKNOWN;
  // Leaving the show's pages drops its count, so coming back never shows an hours-old number
  // before the first fresh one.
  useEffect(
    () => () => {
      if (useShowAttentionLabelStore.getState().showId === showId) {
        useShowAttentionLabelStore.setState({ showId: null, label: null });
      }
    },
    [showId]
  );
  return useMemo(
    () =>
      tabs.map(tab =>
        tab.id === 'attention' && label !== '0'
          ? { ...tab, count: label, ariaLabel: attentionTabName(label, tab.label) }
          : tab
      ),
    [label, tabs]
  );
}
