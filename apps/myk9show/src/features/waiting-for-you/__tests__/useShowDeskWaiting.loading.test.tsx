import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EntryManagementEntry } from '@/types/entry-management-types';

import { useShowDeskWaiting } from '../useShowDeskWaiting';

const harness = vi.hoisted(() => ({
  waitlistLoading: false,
  rosterPending: false,
}));

vi.mock('../useWaitlistWaiting', () => ({
  useWaitlistWaitingState: () => ({ waiting: null, loading: harness.waitlistLoading }),
}));
vi.mock('@/hooks/useRegistrationNeededEntries', () => ({
  useRegistrationNeededEntries: () => ({ count: undefined, isPending: harness.rosterPending }),
}));

const entries = new Map<string, EntryManagementEntry>();

function run(withEntries = true) {
  return renderHook(() =>
    useShowDeskWaiting({
      showId: 'show-1',
      entries: withEntries ? entries : undefined,
      enabled: true,
    })
  ).result.current;
}

describe('useShowDeskWaiting loading (MYK9-3254)', () => {
  beforeEach(() => {
    harness.waitlistLoading = false;
    harness.rosterPending = false;
  });

  it('is settled when no read is on its way', () => {
    expect(run().loading).toBe(false);
  });

  it('is loading while the waitlist read is on its way', () => {
    harness.waitlistLoading = true;
    expect(run().loading).toBe(true);
  });

  it('is loading while the registration roster read is on its way', () => {
    harness.rosterPending = true;
    expect(run().loading).toBe(true);
  });

  it('does not wait for the roster before the entries exist (it is held back until then)', () => {
    harness.rosterPending = true;
    expect(run(false).loading).toBe(false);
  });
});
