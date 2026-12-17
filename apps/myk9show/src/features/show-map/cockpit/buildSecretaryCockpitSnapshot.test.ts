import { describe, expect, it } from 'vitest';

import { buildSecretaryCockpitSnapshot } from './buildSecretaryCockpitSnapshot';
import { SHOW_MAP_WRAP_UP_STATUS, type ShowMapTree } from '../showMapTypes';
import type { SecretaryCockpitPaperwork } from './secretaryCockpitTypes';

const tree: ShowMapTree = {
  root: { id: 'show:show-1', type: 'show', label: 'Show', childrenCount: 1 },
  nodesById: {
    'show:show-1': { id: 'show:show-1', type: 'show', label: 'Show', childrenCount: 1 },
    'trial:trial-1': {
      id: 'trial:trial-1',
      type: 'trial',
      label: 'Trial 1',
      parentId: 'show:show-1',
      childrenCount: 1,
    },
    'class:class-1': {
      id: 'class:class-1',
      type: 'class',
      label: 'Container Novice',
      status: { value: 'in_progress', label: 'In progress', kind: 'active' },
      scoreHref: '/scoring/class-1',
      parentId: 'trial:trial-1',
      childrenCount: 0,
    },
  },
  childIdsByParentId: {
    'show:show-1': ['trial:trial-1'],
    'trial:trial-1': ['class:class-1'],
    'class:class-1': [],
  },
};

describe('buildSecretaryCockpitSnapshot', () => {
  /**
   * Audit H1/H3. This builder used to run `entryCount ?? 0`, which made
   * `secretaryCockpitModel`'s `{ evidence: 'unknown' }` progress branch
   * unreachable -- a paused entries read then rendered "0 of 0 scored" on a
   * class with 40 entries, and disabled the mark-complete guard, which is
   * driven by the same numbers.
   */
  it('carries an unknown entry count through as null, not zero', () => {
    const snapshot = buildSecretaryCockpitSnapshot({
      showId: 'show-1',
      trials: [
        {
          id: 'trial-1',
          showId: 'show-1',
          showName: 'Show',
          name: 'Sunday AM',
          trialDate: '2026-07-20',
          trialNumber: '2',
          status: 'In Progress',
          order: '2',
          _version: 1,
          _lastModified: new Date(),
          _lastModifiedBy: 'user-1',
          _syncStatus: 'synced',
        },
      ],
      classes: [
        {
          id: 'class-1',
          trialId: 'trial-1',
          name: 'Container Novice',
          time: '10:00',
          status: 'In Progress',
          entryCount: null,
          scoredCount: null,
        },
      ],
      tree,
      pendingSignals: [],
      returnTo: '/shows/show-1/show-day',
      now: new Date('2026-07-20T15:10:00.000Z'),
    });

    const cls = snapshot.classes[0];
    expect(cls?.entryCount).toBeNull();
    expect(cls?.scoredCount).toBeNull();
  });

  it('lets the status this laptop gives a class override the server status (MYK9-3162)', () => {
    const build = (overrides?: ReadonlyMap<string, 'complete' | 'in-progress'>) =>
      buildSecretaryCockpitSnapshot({
        showId: 'show-1',
        trials: [
          {
            id: 'trial-1',
            showId: 'show-1',
            showName: 'Show',
            name: 'Sunday AM',
            trialDate: '2026-07-20',
            trialNumber: '2',
            status: 'In Progress',
            order: '2',
            _version: 1,
            _lastModified: new Date(),
            _lastModifiedBy: 'user-1',
            _syncStatus: 'synced',
          },
        ],
        classes: [
          { id: 'class-1', trialId: 'trial-1', name: 'Container Novice', status: 'In Progress' },
          { id: 'class-2', trialId: 'trial-1', name: 'Container Open', status: 'Completed' },
          { id: 'class-3', trialId: 'trial-1', name: 'Container Elite', status: 'Cancelled' },
        ],
        tree,
        pendingSignals: [],
        returnTo: '/shows/show-1/show-day',
        now: new Date('2026-07-20T15:10:00.000Z'),
        ...(overrides ? { lifecycleOverrides: overrides } : {}),
      });
    expect(build().classes.map(c => c.lifecycle)).toEqual(['in-progress', 'complete', 'cancelled']);
    const overridden = build(
      new Map<string, 'complete' | 'in-progress'>([
        ['class-1', 'complete'],
        ['class-2', 'in-progress'],
        ['class-3', 'complete'],
      ])
    );
    // A cancelled class stays cancelled: that was the secretary's own decision.
    expect(overridden.classes.map(c => c.lifecycle)).toEqual([
      'complete',
      'in-progress',
      'cancelled',
    ]);
  });

  it('still carries a real zero through as zero', () => {
    const snapshot = buildSecretaryCockpitSnapshot({
      showId: 'show-1',
      trials: [
        {
          id: 'trial-1',
          showId: 'show-1',
          showName: 'Show',
          name: 'Sunday AM',
          trialDate: '2026-07-20',
          trialNumber: '2',
          status: 'In Progress',
          order: '2',
          _version: 1,
          _lastModified: new Date(),
          _lastModifiedBy: 'user-1',
          _syncStatus: 'synced',
        },
      ],
      classes: [
        {
          id: 'class-1',
          trialId: 'trial-1',
          name: 'Container Novice',
          time: '10:00',
          status: 'In Progress',
          entryCount: 0,
          scoredCount: 0,
          runListCount: 3,
          judgeId: 'judge-1',
          judgeName: 'Jane Judge',
        },
      ],
      tree,
      pendingSignals: [],
      returnTo: '/shows/show-1/show-day',
      now: new Date('2026-07-20T15:10:00.000Z'),
    });

    const cls = snapshot.classes[0];
    expect(cls?.entryCount).toBe(0);
    expect(cls?.scoredCount).toBe(0);
    // Run order sorts pending dogs too, so its count travels separately
    // (#2712); dropping it here would hide the menu on a pending-heavy class.
    expect(cls?.runListCount).toBe(3);
    // The class panel's judge picker selects by id (MYK9-1323); the name alone cannot.
    expect(cls?.judgeId).toBe('judge-1');
    expect(cls?.judgeName).toBe('Jane Judge');
  });

  it('groups by Trial, preserves scheduled time, and adds canonical class work links', () => {
    const snapshot = buildSecretaryCockpitSnapshot({
      showId: 'show-1',
      trials: [
        {
          id: 'trial-1',
          showId: 'show-1',
          showName: 'Show',
          name: 'Sunday AM',
          trialDate: '2026-07-20',
          trialNumber: '2',
          status: 'In Progress',
          order: '2',
          _version: 1,
          _lastModified: new Date(),
          _lastModifiedBy: 'user-1',
          _syncStatus: 'synced',
        },
      ],
      classes: [
        {
          id: 'class-1',
          trialId: 'trial-1',
          name: 'Container Novice',
          time: '10:00',
          revisedExpectedStart: '2026-07-20T15:15:00.000Z',
          status: 'In Progress',
          entryCount: 12,
          scoredCount: 10,
        },
      ],
      tree,
      pendingSignals: [],
      returnTo: '/shows/show-1/show-day?focus=class-1',
      now: new Date('2026-07-20T15:10:00.000Z'),
    });

    expect(snapshot.trials[0]).toMatchObject({ number: '2', date: '2026-07-20', order: 2 });
    expect(snapshot.classes[0]).toMatchObject({
      lifecycle: 'in-progress',
      scheduledStart: '10:00',
      revisedExpectedStart: '2026-07-20T15:15:00.000Z',
    });
    // MYK9-2119: a class is run on Show Desk, so its menu offers no door to the class page.
    expect(snapshot.classes[0]?.actions).toEqual([]);
  });
  describe('usage flags (MYK9-1620)', () => {
    const build = (input: {
      paperwork?: Map<string, SecretaryCockpitPaperwork[]>;
      paperworkAvailable?: boolean;
      hasPrintRecords?: boolean;
      judgeSignedOffAt?: string;
      wrapUpStatus?: string;
    }) =>
      buildSecretaryCockpitSnapshot({
        showId: 'show-1',
        trials: [],
        classes: [
          {
            id: 'class-1',
            trialId: 'trial-1',
            name: 'Container Novice',
            ...(input.judgeSignedOffAt ? { judgeSignedOffAt: input.judgeSignedOffAt } : {}),
          },
        ],
        tree: input.wrapUpStatus
          ? {
              ...tree,
              nodesById: {
                ...tree.nodesById,
                'class:class-1': {
                  ...tree.nodesById['class:class-1']!,
                  wrapUpStatus: { value: input.wrapUpStatus, label: 'x', kind: 'complete' },
                },
              },
            }
          : tree,
        pendingSignals: [],
        returnTo: '/shows/show-1',
        now: new Date('2026-07-20T15:10:00.000Z'),
        ...(input.paperwork ? { paperworkByClassId: input.paperwork } : {}),
        ...(input.hasPrintRecords === undefined ? {} : { hasPrintRecords: input.hasPrintRecords }),
        ...(input.paperworkAvailable === undefined
          ? {}
          : { paperworkAvailable: input.paperworkAvailable }),
      });
    const row = (extra: Partial<SecretaryCockpitPaperwork>): SecretaryCockpitPaperwork => ({
      reportId: 'check-in-sheet',
      label: 'Check-in sheet',
      state: 'unconfirmed',
      ...extra,
    });

    it('marks both unused when no sheet was printed and nothing was signed', () => {
      const snapshot = build({ paperwork: new Map([['class-1', [row({})]]]) });
      expect(snapshot).toMatchObject({ printTrackingInUse: false, checklistInUse: false });
    });

    it('marks both in use once any sheet has a print record', () => {
      const snapshot = build({
        paperwork: new Map([
          ['class-1', [row({})]],
          ['class-2', [row({ state: 'current', printedAt: '2026-07-20T14:00:00Z' })]],
        ]),
      });
      expect(snapshot).toMatchObject({ printTrackingInUse: true, checklistInUse: true });
    });

    it('treats unreadable print records as in use', () => {
      const snapshot = build({ paperwork: new Map(), paperworkAvailable: false });
      expect(snapshot).toMatchObject({ printTrackingInUse: true, checklistInUse: true });
    });

    it('counts a raw print record the per-class map leaves out (emergency packet, entryless class)', () => {
      const snapshot = build({ paperwork: new Map([['class-1', []]]), hasPrintRecords: true });
      expect(snapshot).toMatchObject({ printTrackingInUse: true, checklistInUse: true });
    });

    it('counts a stored judge sign-off even when the derived wrap-up status is absent', () => {
      const snapshot = build({ judgeSignedOffAt: '2026-07-20T20:00:00Z' });
      expect(snapshot).toMatchObject({ printTrackingInUse: false, checklistInUse: true });
    });

    it('counts a recorded judge sign-off for the checklist only', () => {
      const snapshot = build({ wrapUpStatus: SHOW_MAP_WRAP_UP_STATUS.SIGNED_BY_JUDGE });
      expect(snapshot).toMatchObject({ printTrackingInUse: false, checklistInUse: true });
    });

    it('does not count an auto-derived scoring-complete state', () => {
      const snapshot = build({ wrapUpStatus: SHOW_MAP_WRAP_UP_STATUS.CLASS_READY_FOR_WRAP_UP });
      expect(snapshot).toMatchObject({ printTrackingInUse: false, checklistInUse: false });
    });
  });
});
