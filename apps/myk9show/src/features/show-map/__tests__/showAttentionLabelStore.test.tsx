import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  useShowAttentionLabelStore,
  usePublishShowAttentionLabel,
  useShowAttentionTabLabel,
} from '../showAttentionLabelStore';

afterEach(() => useShowAttentionLabelStore.setState({ showId: null, label: null }));

describe('show attention tab label', () => {
  it('shows nothing until a page publishes it', () => {
    const { result } = renderHook(() => useShowAttentionTabLabel('show-1'));
    expect(result.current).toBeUndefined();
  });

  it('shows the published label for that show only, and clears on unmount', () => {
    const tab = renderHook(() => useShowAttentionTabLabel('show-1'));
    const other = renderHook(() => useShowAttentionTabLabel('show-2'));
    const page = renderHook(() => usePublishShowAttentionLabel('show-1', '3+'));
    expect(tab.result.current).toBe('3+');
    expect(other.result.current).toBeUndefined();
    act(() => page.unmount());
    expect(tab.result.current).toBeUndefined();
  });
});
