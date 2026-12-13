/**
 * MYK9-3000: a class saved before its visibility lookup finished is unknown, not "self check-in
 * on". Its check-in control stays hidden until the class settles.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/services/replication', () => ({
  replicatedArmbandsTable: { getByShow: vi.fn(), sync: vi.fn(), subscribe: vi.fn() },
  replicatedClassesTable: { getClassById: vi.fn() },
  replicatedEntriesTable: { getEntriesByClass: vi.fn() },
  replicatedTrialsTable: { getTrialById: vi.fn() },
}));

import { buildClassInfo } from './atShowDataAdapter';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';

const cls = (extra: Partial<ReplicatedClass>): ReplicatedClass => ({
  id: 'c1',
  name: 'Novice',
  element: 'Container',
  level: 'Novice',
  ...extra,
});

describe('buildClassInfo self check-in (MYK9-3000)', () => {
  it('hides self check-in while the class is pending, even with a stale default', () => {
    expect(buildClassInfo(cls({ enrichmentPending: true }), null, [], []).selfCheckin).toBe(false);
    expect(
      buildClassInfo(cls({ enrichmentPending: true, selfCheckinEnabled: true }), null, [], [])
        .selfCheckin
    ).toBe(false);
  });

  it('keeps the settled value, and the default for an older replica row', () => {
    expect(buildClassInfo(cls({ selfCheckinEnabled: false }), null, [], []).selfCheckin).toBe(
      false
    );
    expect(buildClassInfo(cls({ selfCheckinEnabled: true }), null, [], []).selfCheckin).toBe(true);
    expect(buildClassInfo(cls({}), null, [], []).selfCheckin).toBe(true);
  });
});
