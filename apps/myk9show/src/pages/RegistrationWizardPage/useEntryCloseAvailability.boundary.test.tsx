import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

vi.mock('@/hooks/useEntryWindowTimezone', () => ({
  useEntryWindowTimezone: () => ({
    timeZone: 'America/Chicago',
    isReady: true,
    isUnavailable: false,
  }),
}));

import { useEntryCloseAvailability } from './useEntryCloseAvailability';

const show = {
  startDate: '2026-12-20T00:00:00+00:00',
  entryOpenDate: '2026-12-05T00:00:00+00:00',
  entryOpenTime: '08:00',
  entryCloseDate: '2026-12-19T00:00:00+00:00',
  entryCloseTime: '17:00',
};

function renderAt(iso: string, forShow: typeof show | Partial<typeof show> = show) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(iso));
  return renderHook(() =>
    useEntryCloseAvailability({
      showId: 'show-1',
      show: forShow as typeof show,
      isLateEntryMode: false,
      workflowMode: 'exhibitor',
    })
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useEntryCloseAvailability crossing a boundary without remount', () => {
  it('flips from open to closed when 5:00 PM passes', () => {
    const { result } = renderAt('2026-12-19T22:59:00Z');
    expect(result.current.canEnter).toBe(true);
    act(() => {
      vi.advanceTimersByTime(3 * 60 * 1000);
    });
    expect(result.current.canEnter).toBe(false);
    expect(result.current.unavailableReason).toBe('closed');
  });

  it('flips from not yet open to open when 8:00 AM arrives', () => {
    const { result } = renderAt('2026-12-05T13:59:00Z');
    expect(result.current.unavailableReason).toBe('not_yet_open');
    act(() => {
      vi.advanceTimersByTime(3 * 60 * 1000);
    });
    expect(result.current.canEnter).toBe(true);
  });

  it('flips a close-date-only show at the closing moment, not up to a minute late', () => {
    // Refuses from 23:01:00Z (5:00 PM CST close + 1 minute); the minute tick has not fired yet.
    const { result } = renderAt('2026-12-19T23:00:30Z', {
      startDate: show.startDate,
      entryCloseDate: show.entryCloseDate,
      entryCloseTime: show.entryCloseTime,
    });
    expect(result.current.canEnter).toBe(true);
    act(() => {
      vi.advanceTimersByTime(31 * 1000);
    });
    expect(result.current.unavailableReason).toBe('closed');
  });
});
