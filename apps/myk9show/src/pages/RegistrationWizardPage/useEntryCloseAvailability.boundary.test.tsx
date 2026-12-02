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

function renderAt(iso: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(iso));
  return renderHook(() =>
    useEntryCloseAvailability({
      showId: 'show-1',
      show,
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
});
