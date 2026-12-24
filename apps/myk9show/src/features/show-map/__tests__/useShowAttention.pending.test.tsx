import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PublishAttention } from '@/features/publishing/usePublishAttention';
import type { Show } from '@/types/show-types';

import { useShowAttentionLabelStore } from '../showAttentionLabelStore';
import { useShowAttention } from '../useShowAttention';

// The draw read is its own online query (showDrawDue.test.ts covers what it adds).
vi.mock('../useShowDraw', () => ({
  useShowDraw: () => ({ draw: undefined, due: null, pending: false, unread: false }),
}));

const harness = vi.hoisted(() => ({
  dataPending: false,
  snapshotPending: false,
  snapshotFailed: false,
}));

vi.mock('../cockpit/secretaryCockpitModel', () => ({
  buildSecretaryCockpitModel: () => ({ attention: { all: [] } }),
}));
vi.mock('@/pages/secretary/useShowDeskData', () => ({
  useShowDeskData: () => ({
    showMapTrials: [],
    showClasses: [],
    showMapEntries: [],
    putBackEntries: new Map(),
    judgesForChecks: [],
    scheduleHasConfirmedSnapshot: true,
    scheduleReadPending: false,
    showEntriesLoading: false,
    entriesKnown: true,
    readsStale: false,
    readsPending: harness.dataPending,
    incidentsKnown: true,
    incidentSummary: { reportableCount: 2 },
    tasksOpenCount: 1,
  }),
}));
vi.mock('../useShowDeskSnapshot', () => ({
  useShowDeskSnapshot: () => ({
    snapshot: { administrativeAttention: [], classes: [] },
    waiting: {
      heldEntries: 0,
      waitlist: { count: 0 },
      refundsToDecide: { count: 0, payoutDate: null },
    },
    waitlistPending: false,
    trialLabelById: new Map(),
    readsPending: harness.snapshotPending,
    readsFailed: harness.snapshotFailed,
  }),
}));
vi.mock('@/features/publishing/usePublishAttention', () => ({
  usePublishAttention: () =>
    ({
      count: 0,
      unread: false,
      registryChecking: false,
      required: { state: 'ready', blockers: [] },
    }) as unknown as PublishAttention,
}));

const show = { id: 'show-1' } as Show;

function label() {
  return useShowAttentionLabelStore.getState().label;
}

describe('useShowAttention publishes only after every count-producing read settled (MYK9-3254)', () => {
  beforeEach(() => {
    harness.dataPending = false;
    harness.snapshotPending = false;
    harness.snapshotFailed = false;
    useShowAttentionLabelStore.setState({ showId: 'show-1', label: '9' });
  });
  afterEach(() => {
    useShowAttentionLabelStore.setState({ showId: null, label: null });
  });

  it('keeps the previous count while the waitlist, roster or paperwork reads are on their way', () => {
    harness.snapshotPending = true;
    const { rerender } = renderHook(() => useShowAttention(show));
    expect(label()).toBe('9');

    harness.snapshotPending = false;
    rerender();
    expect(label()).toBe('2');
  });

  it('keeps the previous count while the judge roster read is on its way', () => {
    harness.dataPending = true;
    const { rerender } = renderHook(() => useShowAttention(show));
    expect(label()).toBe('9');

    harness.dataPending = false;
    rerender();
    expect(label()).toBe('2');
  });

  // Round 3: a failed paperwork read is terminal, so the count publishes as a floor, never exact.
  it('publishes a floor, not an exact count, when a paperwork read failed', () => {
    harness.snapshotFailed = true;
    renderHook(() => useShowAttention(show));
    expect(label()).toBe('2+');
  });
});
