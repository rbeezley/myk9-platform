import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';

import {
  AttentionCountPublisher,
  ShellCountPublisher,
  ATTENTION_COUNT_DEFER_MS,
} from '../AttentionCountPublisher';

const useShowAttentionMock = vi.hoisted(() => vi.fn());
vi.mock('../useShowAttention', () => ({ useShowAttention: useShowAttentionMock }));

const show = { id: 'show-1' } as Show;

describe('AttentionCountPublisher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useShowAttentionMock.mockReset();
    // jsdom has no idle callback: the publisher falls back to the timer.
    vi.stubGlobal('requestIdleCallback', undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is the one publisher: it builds the count and publishes it, only after the page has had its first moment', () => {
    render(<AttentionCountPublisher show={show} />);
    expect(useShowAttentionMock).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(ATTENTION_COUNT_DEFER_MS + 1);
    });
    expect(useShowAttentionMock).toHaveBeenCalledWith(show);
  });

  it('starts over for another show', () => {
    const { rerender } = render(<AttentionCountPublisher show={show} />);
    act(() => {
      vi.advanceTimersByTime(ATTENTION_COUNT_DEFER_MS + 1);
    });
    useShowAttentionMock.mockClear();
    rerender(<AttentionCountPublisher show={{ id: 'show-2' } as Show} />);
    expect(useShowAttentionMock).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(ATTENTION_COUNT_DEFER_MS + 1);
    });
    expect(useShowAttentionMock).toHaveBeenCalledWith({ id: 'show-2' });
  });
});

describe('ShellCountPublisher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useShowAttentionMock.mockReset();
    vi.stubGlobal('requestIdleCallback', undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([undefined, 'attention'])(
    'mounts nothing on %s, which publish from their own body',
    section => {
      render(<ShellCountPublisher show={show} section={section} />);
      act(() => {
        vi.advanceTimersByTime(ATTENTION_COUNT_DEFER_MS + 1);
      });
      expect(useShowAttentionMock).not.toHaveBeenCalled();
    }
  );

  it('publishes on every other tab', () => {
    render(<ShellCountPublisher show={show} section="entries" />);
    act(() => {
      vi.advanceTimersByTime(ATTENTION_COUNT_DEFER_MS + 1);
    });
    expect(useShowAttentionMock).toHaveBeenCalledWith(show);
  });
});
