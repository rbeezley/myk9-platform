import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { isOrderEntryClosePast } from './dayCheckIn';
import { useEntryCloseNow } from './useEntryCloseNow';

// A 5:00 PM close in Chicago (CDT) on 2026-09-01 is 22:00Z; the window closes at 22:01Z.
const order = {
  entryCloseDate: new Date(2026, 8, 1),
  entryCloseTime: '17:00',
  entryWindowTimezone: 'America/Chicago',
};

describe('useEntryCloseNow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-01T21:59:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('moves the clock past the close without a remount', () => {
    const orders = [order];
    const { result } = renderHook(() => useEntryCloseNow(orders, true));
    expect(isOrderEntryClosePast(order, result.current)).toBe(false);

    act(() => {
      vi.advanceTimersByTime(121 * 1000);
    });

    expect(isOrderEntryClosePast(order, result.current)).toBe(true);
  });

  it('wakes at once when the show zone arrives after the close has passed', () => {
    // No zone yet: the fallback (the last zone to roll over) puts the close hours away.
    const { result, rerender } = renderHook(({ orders }) => useEntryCloseNow(orders, true), {
      initialProps: { orders: [{ ...order, entryWindowTimezone: '' }] },
    });
    act(() => {
      vi.setSystemTime(new Date('2026-09-01T22:10:00Z')); // 5:10 PM Chicago, past the close
    });
    rerender({ orders: [order] });
    expect(isOrderEntryClosePast(order, result.current)).toBe(false);

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(isOrderEntryClosePast(order, result.current)).toBe(true);
  });

  it('schedules nothing when the caller supplies its own clock', () => {
    const orders = [order];
    renderHook(() => useEntryCloseNow(orders, false));
    expect(vi.getTimerCount()).toBe(0);
  });
});
