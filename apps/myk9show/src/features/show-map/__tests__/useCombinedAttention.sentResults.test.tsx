import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { PublishAttention } from '@/features/publishing/usePublishAttention';
import type { SyncableTrial } from '@/store/trial-store-types';
import type { Show } from '@/types/show-types';

import { buildSecretaryCockpitSnapshot } from '../cockpit/buildSecretaryCockpitSnapshot';
import { computeShowDeskPendingSignals } from '../showDeskPendingSignals';
import { buildShowMapTree } from '../showMapTree';
import type { ShowMapClassInput } from '../showMapTypes';
import { useCombinedAttention } from '../useCombinedAttention';

// The draw read is its own online query (showDrawDue.test.ts covers what it adds).
vi.mock('../useShowDraw', () => ({
  useShowDraw: () => ({ draw: undefined, due: null, pending: false, unread: false }),
}));

// MYK9-3346 (Codex round 9/10 on PR 5564): when the sent-results history is unread, a class the
// judge signed reads as still to close out. Those items must not be counted or listed as work;
// the count is a floor instead, and independent items stay.
const show = { id: 'show-1', name: 'Fall Trial', organization: 'AKC' } as Show;
const trial = {
  id: 'trial-1',
  showId: 'show-1',
  trialDate: '2026-10-10',
  trialNumber: '1',
  status: 'In Progress',
  registryId: 'AKC',
  _version: 1,
  _lastModified: new Date(),
  _lastModifiedBy: 'test',
  _syncStatus: 'synced',
} as SyncableTrial;
const signed: ShowMapClassInput = {
  id: 'c1',
  trialId: 'trial-1',
  name: 'Class c1',
  status: 'Completed',
  judgeId: 'judge-jane',
  judgeName: 'Jane Smith',
  judgeSignedOffAt: '2026-10-10T20:00:00Z',
};

function snapshotWithSignedClass() {
  const tree = buildShowMapTree({
    show,
    trials: [trial],
    classes: [signed],
    entries: [{ id: 'e-c1', class_id: 'c1', is_scored: true }],
  });
  const pendingSignals = computeShowDeskPendingSignals({ showId: 'show-1', tree, entries: [] });
  return buildSecretaryCockpitSnapshot({
    showId: 'show-1',
    trials: [trial],
    classes: [signed],
    tree,
    pendingSignals,
    returnTo: '/shows/show-1',
    now: new Date('2026-10-11T22:00:00Z'),
  });
}

const publish = {
  count: 0,
  unread: false,
  registryChecking: false,
  required: { state: 'ready', blockers: [] },
} as unknown as PublishAttention;

function run(resultsHistoryUnread: boolean, stale: boolean) {
  const snapshot = snapshotWithSignedClass();
  return renderHook(() =>
    useCombinedAttention({
      show,
      snapshot,
      waiting: { heldEntries: [], waitlist: null, refundsToDecide: [] } as never,
      publish,
      reads: {
        cockpitUnread: false,
        stale,
        incidentReportableCount: 0,
        tasksOpenCount: 0,
        pending: false,
        resultsHistoryUnread,
      },
    })
  ).result.current;
}

describe('useCombinedAttention with an unread sent-results history (MYK9-3346)', () => {
  it('lists closeout work for a signed class once the history says nothing was sent', () => {
    const attention = run(false, false);
    expect(attention.items.some(item => item.id === 'results-pending-closeout')).toBe(true);
  });

  it('neither lists nor counts that closeout while the history is unread', () => {
    const attention = run(true, true);
    expect(attention.items.map(item => item.id)).not.toContain('results-pending-closeout');
    expect(attention.items.some(item => item.id.startsWith('review-results:'))).toBe(false);
    expect(attention.countLabel).not.toBe('1+');
  });
});
