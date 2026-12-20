import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  useShowAttentionLabelStore,
  usePublishShowAttentionLabel,
  useShowAttentionTabLabel,
  useTabsWithAttentionCount,
} from '../showAttentionLabelStore';

afterEach(() => {
  useShowAttentionLabelStore.setState({ showId: null, label: null });
});

describe('show attention tab label', () => {
  it('shows nothing until a page publishes it', () => {
    const { result } = renderHook(() => useShowAttentionTabLabel('show-1'));
    expect(result.current).toBeUndefined();
  });

  it('shows the published label for that show only, and keeps it after the page unmounts', () => {
    const tab = renderHook(() => useShowAttentionTabLabel('show-1'));
    const other = renderHook(() => useShowAttentionTabLabel('show-2'));
    const page = renderHook(() => usePublishShowAttentionLabel('show-1', '3+'));
    expect(tab.result.current).toBe('3+');
    expect(other.result.current).toBeUndefined();
    act(() => page.unmount());
    expect(tab.result.current).toBe('3+');
    expect(other.result.current).toBeUndefined();
  });

  it('puts the count on the Needs Attention tab only, and none when it is zero', () => {
    const tabs = [
      { id: 'show-desk', label: 'Show Desk' },
      { id: 'attention', label: 'Needs Attention' },
    ] as unknown as Parameters<typeof useTabsWithAttentionCount>[1];
    const strip = renderHook(() => useTabsWithAttentionCount('show-1', tabs));
    act(() => useShowAttentionLabelStore.getState().publish('show-1', '4'));
    expect(strip.result.current.map(tab => tab.count)).toEqual([undefined, '4']);
    act(() => useShowAttentionLabelStore.getState().publish('show-1', '0'));
    expect(strip.result.current.map(tab => tab.count)).toEqual([undefined, undefined]);
    act(() => useShowAttentionLabelStore.getState().publish('show-1', '?'));
    expect(strip.result.current[1]?.count).toBe('?');
  });
});
