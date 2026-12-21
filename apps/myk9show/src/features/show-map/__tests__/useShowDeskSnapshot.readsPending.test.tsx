import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Show } from '@/types/show-types';

import { useShowDeskSnapshot } from '../useShowDeskSnapshot';

const harness = vi.hoisted(() => ({
  waitingLoading: false,
  paperworkLoading: false,
  paperworkFailed: false,
}));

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
    failed: harness.paperworkFailed,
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

function snapshot(canManageShow = true) {
  return renderHook(() =>
    useShowDeskSnapshot({
      show,
      trials: [],
      classes: [],
      entries: [],
      canManageShow,
    })
  ).result.current;
}

function run(canManageShow = true) {
  return snapshot(canManageShow).readsPending;
}

describe('useShowDeskSnapshot readsPending (MYK9-3254)', () => {
  beforeEach(() => {
    harness.waitingLoading = false;
    harness.paperworkLoading = false;
    harness.paperworkFailed = false;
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

  it('reports readsFailed when a paperwork read failed, for a viewer who manages the show', () => {
    harness.paperworkFailed = true;
    expect(snapshot().readsFailed).toBe(true);
    expect(snapshot(false).readsFailed).toBe(false);
  });

  it('is not failed when the paperwork reads answered', () => {
    expect(snapshot().readsFailed).toBe(false);
  });
});
