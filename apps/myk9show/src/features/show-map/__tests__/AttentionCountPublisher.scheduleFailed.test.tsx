import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PublishAttention } from '@/features/publishing/usePublishAttention';
import { render } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';

import { AttentionCountPublisher, ATTENTION_COUNT_DEFER_MS } from '../AttentionCountPublisher';
import { useShowAttentionLabelStore } from '../showAttentionLabelStore';

// Show Desk's schedule read failed: the desk body (ShowDeskPanel) is never mounted. Only the
// shell's publisher runs, with the real useShowAttention and useCombinedAttention.
const harness = vi.hoisted(() => ({ incidents: true }));

vi.mock('../cockpit/secretaryCockpitModel', () => ({
  buildSecretaryCockpitModel: () => ({ attention: { all: [] } }),
}));
vi.mock('@/pages/secretary/useShowDeskData', () => ({
  useShowDeskData: () => ({
    showMapTrials: [],
    showClasses: [],
    showMapEntries: [],
    putBackEntries: new Map(),
    judgesForChecks: undefined,
    scheduleHasConfirmedSnapshot: false,
    scheduleReadPending: false,
    showEntriesLoading: false,
    entriesKnown: false,
    readsStale: false,
    readsPending: false,
    incidentsKnown: harness.incidents,
    incidentSummary: { reportableCount: 0 },
    tasksOpenCount: null,
  }),
}));
vi.mock('../useShowDeskSnapshot', () => ({
  useShowDeskSnapshot: () => ({
    snapshot: { administrativeAttention: [], classes: [] },
    waiting: {
      heldEntries: undefined,
      waitlist: null,
      refundsToDecide: undefined,
    },
    waitlistPending: false,
    trialLabelById: new Map(),
    readsPending: false,
  }),
}));
vi.mock('@/features/publishing/usePublishAttention', () => ({
  usePublishAttention: () =>
    ({
      count: 0,
      unread: true,
      registryChecking: false,
      required: { state: 'ready', blockers: [] },
    }) as unknown as PublishAttention,
}));

const show = { id: 'show-1' } as Show;

describe('AttentionCountPublisher with a failed schedule read (MYK9-3254)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    useShowAttentionLabelStore.setState({ showId: null, label: null });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    useShowAttentionLabelStore.setState({ showId: null, label: null });
  });

  it('publishes "?" with no page body mounted, never nothing and never 0', () => {
    harness.incidents = false;
    render(<AttentionCountPublisher show={show} />);
    act(() => {
      vi.advanceTimersByTime(ATTENTION_COUNT_DEFER_MS + 1);
    });
    expect(useShowAttentionLabelStore.getState()).toMatchObject({ showId: 'show-1', label: '?' });
  });

  it('publishes a floor when something else is known', () => {
    harness.incidents = true;
    render(<AttentionCountPublisher show={show} />);
    act(() => {
      vi.advanceTimersByTime(ATTENTION_COUNT_DEFER_MS + 1);
    });
    expect(useShowAttentionLabelStore.getState().label).toMatch(/^\?$|^\d+\+$/);
  });
});
