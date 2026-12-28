import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

import { resetHonouredAnchorForTests } from './cockpitAnchorHonoured';
import { SETTLE_MS, useScrollToClassSelection } from './useScrollToClassSelection';

// MYK9-3698: "Assign judges to classes" left the page at its top, with the judge list off screen.
describe('useScrollToClassSelection', () => {
  const element = document.createElement('div');
  const scrollIntoView = vi.fn();
  element.scrollIntoView = scrollIntoView;
  const ref = { current: element };
  let grow: () => void = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    resetHonouredAnchorForTests();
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
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const mount = (arrived: boolean) =>
    renderHook(props => useScrollToClassSelection({ ...props, ref }), {
      initialProps: { arrived, historyKey: 'a' },
    });

  it('scrolls once the judge list is there, and again while it grows', () => {
    const { rerender } = mount(false);
    expect(scrollIntoView).not.toHaveBeenCalled();

    rerender({ arrived: true, historyKey: 'a' });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    grow();
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it.each(['pointerdown', 'wheel', 'touchmove', 'keydown'])(
    'leaves the page alone after %s, also on a remount',
    input => {
      const first = mount(true);
      window.dispatchEvent(new Event(input));
      grow();
      first.unmount();
      mount(true);

      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    }
  );

  it('stops following the page once it has settled', () => {
    mount(true);
    vi.advanceTimersByTime(SETTLE_MS);
    grow();

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
