import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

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

  const arrive = { linked: true, ready: true, namesClass: false, historyKey: 'a' };
  const mount = (props: Partial<typeof arrive> = {}) =>
    renderHook(next => useScrollToClassSelection({ ...next, ref }), {
      initialProps: { ...arrive, ...props },
    });

  it('scrolls once the judge list is there, and again while it grows', () => {
    const { rerender } = mount({ ready: false });
    expect(scrollIntoView).not.toHaveBeenCalled();

    rerender(arrive);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    act(() => grow());
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it.each(['pointerdown', 'wheel', 'touchmove', 'keydown'])(
    'leaves the page alone after %s, also on a remount',
    input => {
      const first = mount();
      act(() => void window.dispatchEvent(new Event(input)));
      act(() => grow());
      first.unmount();
      mount();

      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    }
  );

  it('does not pull back someone who scrolled while the list was still loading', () => {
    const { rerender } = mount({ ready: false });
    act(() => void window.dispatchEvent(new Event('wheel')));
    rerender(arrive);

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  // The cockpit scrolls to the named row itself, on a return link or a refresh.
  it('leaves an address that names a class to the row scroll', () => {
    const { rerender } = mount({ namesClass: true, ready: false });
    rerender({ ...arrive, namesClass: true });

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('still scrolls when the cockpit adds its focused class before the rows arrive', () => {
    const { rerender } = mount({ ready: false });
    rerender({ ...arrive, namesClass: true });

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('stops following the page once it has settled', () => {
    mount();
    vi.advanceTimersByTime(SETTLE_MS);
    act(() => grow());

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
