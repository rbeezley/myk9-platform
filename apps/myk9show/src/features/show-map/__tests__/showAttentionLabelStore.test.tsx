import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  attentionTabName,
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

  it('publishes nothing for an unknown count (null), so it never overwrites a known one or reads as zero', () => {
    const tab = renderHook(() => useShowAttentionTabLabel('show-1'));
    const page = renderHook(() => usePublishShowAttentionLabel('show-1', null));
    expect(tab.result.current).toBeUndefined();
    act(() => useShowAttentionLabelStore.getState().publish('show-1', '5'));
    page.rerender();
    expect(tab.result.current).toBe('5');
  });

  it('shows "?" until a count is published for the show, never a bare label that reads as zero', () => {
    const tabs = [
      { id: 'show-desk', label: 'Show Desk' },
      { id: 'attention', label: 'Needs Attention' },
    ] as unknown as Parameters<typeof useTabsWithAttentionCount>[1];
    const strip = renderHook(() => useTabsWithAttentionCount('show-1', tabs));
    expect(strip.result.current.map(tab => tab.count)).toEqual([undefined, '?']);
    expect(strip.result.current[1]?.ariaLabel).toBe('Needs Attention, task count unavailable');
    renderHook(() => usePublishShowAttentionLabel('show-1', null));
    expect(strip.result.current[1]?.count).toBe('?');
    act(() => useShowAttentionLabelStore.getState().publish('show-1', '6'));
    expect(strip.result.current[1]?.count).toBe('6');
  });

  it('never carries one show count to another, and drops it when the show pages unmount', () => {
    const tabs = [{ id: 'attention', label: 'Needs Attention' }] as unknown as Parameters<
      typeof useTabsWithAttentionCount
    >[1];
    act(() => useShowAttentionLabelStore.getState().publish('show-1', '4'));
    const strip = renderHook(({ id }) => useTabsWithAttentionCount(id, tabs), {
      initialProps: { id: 'show-1' },
    });
    expect(strip.result.current[0]?.count).toBe('4');
    strip.rerender({ id: 'show-2' });
    expect(strip.result.current[0]?.count).toBe('?');
    act(() => useShowAttentionLabelStore.getState().publish('show-2', '2'));
    strip.unmount();
    expect(useShowAttentionLabelStore.getState().label).toBeNull();
  });

  it('names the tab for a screen reader, starting with the visible label', () => {
    expect(attentionTabName('3', 'Needs Attention')).toBe('Needs Attention, 3 tasks');
    expect(attentionTabName('1', 'Needs Attention')).toBe('Needs Attention, 1 task');
    expect(attentionTabName('3+', 'Needs Attention')).toBe(
      'Needs Attention, at least 3 tasks, some checks unavailable'
    );
    expect(attentionTabName('?', 'Needs Attention')).toBe(
      'Needs Attention, task count unavailable'
    );
  });

  it('gives the Needs Attention tab its accessible name, and no other tab one', () => {
    const tabs = [
      { id: 'show-desk', label: 'Show Desk' },
      { id: 'attention', label: 'Needs Attention' },
    ] as unknown as Parameters<typeof useTabsWithAttentionCount>[1];
    act(() => useShowAttentionLabelStore.getState().publish('show-1', '?'));
    const strip = renderHook(() => useTabsWithAttentionCount('show-1', tabs));
    expect(strip.result.current.map(tab => tab.ariaLabel)).toEqual([
      undefined,
      'Needs Attention, task count unavailable',
    ]);
  });
});
