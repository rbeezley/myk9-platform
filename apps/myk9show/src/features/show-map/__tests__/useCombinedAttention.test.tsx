import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PublishAttention } from '@/features/publishing/usePublishAttention';
import type { Show } from '@/types/show-types';

import type { SecretaryCockpitSnapshot } from '../cockpit/secretaryCockpitTypes';
import { useShowAttentionLabelStore } from '../showAttentionLabelStore';
import { useCombinedAttention, type AttentionReads } from '../useCombinedAttention';

vi.mock('../cockpit/secretaryCockpitModel', () => ({
  buildSecretaryCockpitModel: () => ({ attention: { all: [] } }),
}));

const show = { id: 'show-1' } as Show;
const snapshot = { administrativeAttention: [] } as unknown as SecretaryCockpitSnapshot;
const waiting = {
  heldEntries: 0,
  waitlist: { count: 0 },
  refundsToDecide: { count: 0, payoutDate: null },
} as unknown as Parameters<typeof useCombinedAttention>[0]['waiting'];
const publish = {
  count: 0,
  unread: false,
  registryChecking: false,
  required: { state: 'ready', blockers: [] },
} as unknown as PublishAttention;
const knownReads: AttentionReads = {
  cockpitUnread: false,
  stale: false,
  incidentReportableCount: 2,
  tasksOpenCount: 1,
  pending: false,
};

function mount(
  reads: AttentionReads,
  publishState: PublishAttention = publish,
  publishLabel = true
) {
  return renderHook(() =>
    useCombinedAttention({ show, snapshot, waiting, publish: publishState, reads, publishLabel })
  );
}

afterEach(() => {
  useShowAttentionLabelStore.setState({ showId: null, label: null });
});

describe('useCombinedAttention', () => {
  it('publishes the count for this show once every read has answered', () => {
    mount(knownReads);
    expect(useShowAttentionLabelStore.getState()).toMatchObject({ showId: 'show-1', label: '2' });
  });

  it('publishes nothing for a caller that does not own the tab count', () => {
    mount(knownReads, publish, false);
    expect(useShowAttentionLabelStore.getState().label).toBeNull();
  });

  it('publishes nothing while a read is on its way, so an unknown count is not a zero or a floor', () => {
    mount({ ...knownReads, pending: true });
    expect(useShowAttentionLabelStore.getState().label).toBeNull();
  });

  it('publishes nothing while the publish checks are still running', () => {
    mount(knownReads, { ...publish, registryChecking: true } as PublishAttention);
    expect(useShowAttentionLabelStore.getState().label).toBeNull();
    mount(knownReads, {
      ...publish,
      required: { state: 'checking', blockers: [] },
    } as unknown as PublishAttention);
    expect(useShowAttentionLabelStore.getState().label).toBeNull();
  });

  it('publishes "?" when the schedule read failed for good, not nothing and not 0 (MYK9-3254)', () => {
    mount(
      {
        ...knownReads,
        cockpitUnread: true,
        incidentReportableCount: null,
        tasksOpenCount: null,
      },
      { ...publish, unread: true, registryChecking: false } as PublishAttention
    );
    expect(useShowAttentionLabelStore.getState().label).toBe('?');
  });

  it('publishes a floor, not nothing, when the schedule read failed but something is known', () => {
    mount({ ...knownReads, cockpitUnread: true }, {
      ...publish,
      unread: true,
      registryChecking: false,
    } as PublishAttention);
    expect(useShowAttentionLabelStore.getState().label).toBe('2+');
  });

  it('publishes "?" when nothing reliable is known and no read is still coming', () => {
    mount({
      ...knownReads,
      cockpitUnread: true,
      incidentReportableCount: null,
      tasksOpenCount: null,
    });
    expect(useShowAttentionLabelStore.getState().label).toBe('?');
  });

  it('publishes a floor when a read failed but something is known', () => {
    mount({ ...knownReads, tasksOpenCount: null });
    expect(useShowAttentionLabelStore.getState().label).toBe('1+');
  });
});
