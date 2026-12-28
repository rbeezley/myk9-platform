import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  dropJudgeListScroll,
  requestJudgeListScroll,
  SETTLE_MS,
  useScrollToClassSelection,
} from './useScrollToClassSelection';

describe('useScrollToClassSelection', () => {
  const scrollIntoView = vi.fn();
  const element = document.createElement('div');
  element.scrollIntoView = scrollIntoView;
  const ref = { current: element };
  let grow = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    scrollIntoView.mockClear();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          grow = callback;
        }
        observe() {}
        disconnect() {
          grow = () => {};
        }
      }
    );
  });

  afterEach(() => {
    dropJudgeListScroll();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const mount = (ready = true) =>
    renderHook(props => useScrollToClassSelection({ ...props, ref }), {
      initialProps: { ready },
    });

  it('scrolls once the asked-for list arrives, and again while it grows', () => {
    requestJudgeListScroll();
    const { rerender } = mount(false);
    expect(scrollIntoView).not.toHaveBeenCalled();

    rerender({ ready: true });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    act(() => grow());
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('scrolls a list that is already on screen when asked', () => {
    mount();
    requestJudgeListScroll();

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('leaves the page alone when nothing asked', () => {
    mount();

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it.each(['pointerdown', 'wheel', 'touchmove', 'keydown'])(
    'leaves the page alone after %s, also on a remount',
    input => {
      requestJudgeListScroll();
      const first = mount();
      act(() => void window.dispatchEvent(new Event(input)));
      act(() => grow());
      first.unmount();
      mount();

      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    }
  );

  it('does not pull back someone who scrolled while the list was still loading', () => {
    requestJudgeListScroll();
    const { rerender } = mount(false);
    act(() => void window.dispatchEvent(new Event('wheel')));
    rerender({ ready: true });

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('stops following the page once it has settled', () => {
    requestJudgeListScroll();
    mount();
    vi.advanceTimersByTime(SETTLE_MS);
    act(() => grow());

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
