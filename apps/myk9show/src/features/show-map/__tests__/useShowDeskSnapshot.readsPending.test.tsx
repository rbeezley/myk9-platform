import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Show } from '@/types/show-types';

import { useShowDeskSnapshot } from '../useShowDeskSnapshot';

const harness = vi.hoisted(() => ({ waitingLoading: false, paperworkLoading: false }));

vi.mock('react-router-dom', () => ({ useLocation: () => ({ pathname: '/p', search: '' }) }));
vi.mock('../useShowMapWorkbenchState', () => ({
  useShowMapWorkbenchState: () => ({ tree: {}, effectiveScopeNow: new Date(0) }),
}));
vi.mock('@/features/waiting-for-you/useShowDeskWaiting', () => ({
  useShowDeskWaiting: () => ({ loading: harness.waitingLoading, waitlist: null }),
}));
vi.mock('../cockpit/waitlistSpotAnswerable', () => ({ useWaitlistSpotPending: () => false }));
vi.mock('../showDeskPendingSignals', () => ({ computeShowDeskPendingSignals: () => [] }));
vi.mock('../cockpit/useShowClassPaperwork', () => ({
  useShowClassPaperwork: () => ({
    loading: harness.paperworkLoading,
    byClassId: new Map(),
    available: true,
    hasPrintRecords: false,
  }),
}));
vi.mock('@/features/placements/useLaptopClassLifecycles', () => ({
  useLaptopClassLifecycles: () => new Map(),
}));
vi.mock('../cockpit/buildSecretaryCockpitSnapshot', () => ({
  buildSecretaryCockpitSnapshot: () => ({ administrativeAttention: [] }),
}));

const show = { id: 'show-1', endDate: null } as unknown as Show;

function run(canManageShow = true) {
  return renderHook(() =>
    useShowDeskSnapshot({
      show,
      trials: [],
      classes: [],
      entries: [],
      canManageShow,
    })
  ).result.current.readsPending;
}

describe('useShowDeskSnapshot readsPending (MYK9-3254)', () => {
  beforeEach(() => {
    harness.waitingLoading = false;
    harness.paperworkLoading = false;
  });

  it('is settled when the waiting and paperwork reads answered', () => {
    expect(run()).toBe(false);
  });

  it('is pending while the waiting reads are on their way', () => {
    harness.waitingLoading = true;
    expect(run()).toBe(true);
  });

  it('is pending while the paperwork reads are on their way', () => {
    harness.paperworkLoading = true;
    expect(run()).toBe(true);
  });
});
