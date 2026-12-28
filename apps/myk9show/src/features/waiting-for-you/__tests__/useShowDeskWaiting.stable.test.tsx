import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { EntryManagementEntry } from '@/types/entry-management-types';

import { useShowDeskWaiting } from '../useShowDeskWaiting';

vi.mock('../useWaitlistWaiting', () => ({
  useWaitlistWaitingState: () => ({ waiting: null, loading: false }),
}));
vi.mock('@/hooks/useRegistrationNeededEntries', () => ({
  useRegistrationNeededEntries: () => ({ count: 0, isPending: false }),
}));

const entries = new Map<string, EntryManagementEntry>();

describe('useShowDeskWaiting identity (MYK9-3678)', () => {
  // The Show Desk rebuilds its whole class summary whenever this object changes.
  it('returns the same object when a redraw changes nothing', () => {
    const { result, rerender } = renderHook(() =>
      useShowDeskWaiting({
        showId: 'show-1',
        entries,
        showEndDate: '2026-12-31',
        timeZone: 'America/Chicago',
        enabled: true,
      })
    );
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});
