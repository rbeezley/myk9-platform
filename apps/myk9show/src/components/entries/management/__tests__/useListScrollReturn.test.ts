import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useListScrollReturn } from '../useListScrollReturn';

describe('useListScrollReturn', () => {
  const scrollTo = vi.fn();

  beforeEach(() => {
    scrollTo.mockReset();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true, writable: true });
  });

  afterEach(() => {
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true, writable: true });
  });

  it('puts the page back where the list was when it returns after a form', () => {
    const { result, rerender } = renderHook(({ shown }) => useListScrollReturn(shown), {
      initialProps: { shown: true },
    });
    (window as unknown as { scrollY: number }).scrollY = 640;
    window.dispatchEvent(new Event('scroll'));

    rerender({ shown: false });
    // The swap clamps the page; the saved spot must not be overwritten by that.
    (window as unknown as { scrollY: number }).scrollY = 0;
    window.dispatchEvent(new Event('scroll'));
    expect(scrollTo).not.toHaveBeenCalled();

    rerender({ shown: true });
    expect(scrollTo).toHaveBeenCalledWith({ top: 640, left: 0, behavior: 'instant' });
    expect(result.current()).toBe(true);
    expect(result.current()).toBe(false);
  });

  it('saves nothing, restores nothing and reports it when the list was never scrolled (deep link)', () => {
    const { result, rerender } = renderHook(({ shown }) => useListScrollReturn(shown), {
      initialProps: { shown: false },
    });
    rerender({ shown: true });
    expect(scrollTo).not.toHaveBeenCalled();
    expect(result.current()).toBe(false);
  });

  it('does nothing when the list never left', () => {
    const { rerender } = renderHook(({ shown }) => useListScrollReturn(shown), {
      initialProps: { shown: true },
    });
    rerender({ shown: true });
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
