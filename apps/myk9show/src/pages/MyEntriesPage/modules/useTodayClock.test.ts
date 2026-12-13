import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { TODAY_CLOCK_TICK_MS, useTodayClock } from './useTodayClock';

describe('useTodayClock (MYK9-2988)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('moves on across a day boundary on its slow tick', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-24T23:58:00'));
    const { result } = renderHook(() => useTodayClock());
    expect(result.current.getDate()).toBe(24);
    act(() => {
      vi.setSystemTime(new Date('2026-10-25T00:02:00'));
      vi.advanceTimersByTime(TODAY_CLOCK_TICK_MS);
    });
    expect(result.current.getDate()).toBe(25);
  });

  it('re-reads the time when the tab returns to view', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-24T20:00:00'));
    const { result } = renderHook(() => useTodayClock());
    act(() => {
      vi.setSystemTime(new Date('2026-10-25T08:00:00'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current.getDate()).toBe(25);
  });
});
