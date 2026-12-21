import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';

import { AttentionCountPublisher, ATTENTION_COUNT_DEFER_MS } from '../AttentionCountPublisher';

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

  it.each(['entries', 'results', 'reports', 'about'])(
    'builds the count on %s, but only after the page has had its first moment',
    section => {
      render(<AttentionCountPublisher show={show} section={section} />);
      expect(useShowAttentionMock).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(ATTENTION_COUNT_DEFER_MS + 1);
      });
      expect(useShowAttentionMock).toHaveBeenCalledWith(show);
    }
  );

  it.each([undefined, 'attention'])(
    'builds nothing on %s, which already publishes its own count',
    section => {
      render(<AttentionCountPublisher show={show} section={section} />);
      act(() => {
        vi.advanceTimersByTime(ATTENTION_COUNT_DEFER_MS * 3);
      });
      expect(useShowAttentionMock).not.toHaveBeenCalled();
    }
  );

  it('starts over for another show', () => {
    const { rerender } = render(<AttentionCountPublisher show={show} section="entries" />);
    act(() => {
      vi.advanceTimersByTime(ATTENTION_COUNT_DEFER_MS + 1);
    });
    useShowAttentionMock.mockClear();
    rerender(<AttentionCountPublisher show={{ id: 'show-2' } as Show} section="entries" />);
    expect(useShowAttentionMock).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(ATTENTION_COUNT_DEFER_MS + 1);
    });
    expect(useShowAttentionMock).toHaveBeenCalledWith({ id: 'show-2' });
  });
});
