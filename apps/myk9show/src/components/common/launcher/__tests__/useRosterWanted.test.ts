import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { LAUNCHER_ROSTER_PREFETCH_MS, useRosterWanted } from '../useRosterWanted';

describe('useRosterWanted (MYK9-2975)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not want the roster while the launcher is closed and young', () => {
    const { result } = renderHook(() => useRosterWanted(false));
    expect(result.current).toBe(false);
  });

  it('wants it at once when the launcher is open', () => {
    const { result } = renderHook(() => useRosterWanted(true));
    expect(result.current).toBe(true);
  });

  it('keeps wanting it after the launcher closes again', () => {
    const { result, rerender } = renderHook(({ open }) => useRosterWanted(open), {
      initialProps: { open: false },
    });
    rerender({ open: true });
    expect(result.current).toBe(true);
    rerender({ open: false });
    expect(result.current).toBe(true);
  });

  it('wants it once the first minute has passed, opened or not', () => {
    const { result } = renderHook(() => useRosterWanted(false));
    act(() => {
      vi.advanceTimersByTime(LAUNCHER_ROSTER_PREFETCH_MS - 1);
    });
    expect(result.current).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(true);
  });
});
