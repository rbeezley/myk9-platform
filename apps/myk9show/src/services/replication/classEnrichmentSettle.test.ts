/** MYK9-3000: the settle write applies only to the row the lookups read. */
import { describe, expect, it } from 'vitest';
import type { ReplicatedRow } from '@myk9/replication';
import { isClassEnrichmentReady, rowWithSettledEnrichment } from './classEnrichmentSettle';
import type { ClassRow, EnrichedClassRow, ReplicatedClass } from './replicatedClassRow';

const pendingRow = (
  data: Partial<ReplicatedClass> = {},
  extra: Partial<ReplicatedRow<ReplicatedClass>> = {}
): ReplicatedRow<ReplicatedClass> =>
  ({
    data: {
      id: 'c1',
      trialId: 't1',
      name: 'Novice',
      element: 'Interior',
      level: 'Novice',
      enrichmentPending: true,
      ...data,
    },
    isDirty: false,
    ...extra,
  }) as ReplicatedRow<ReplicatedClass>;

const enriched = (overrides: Partial<EnrichedClassRow> = {}): EnrichedClassRow =>
  ({
    id: 'c1',
    trial_id: 't1',
    name: 'Novice',
    element: 'Interior',
    level: 'Novice',
    num_hides: 3,
    _judge: { firstName: 'Ann', lastName: 'Lee', personId: 'p1' },
    _judgeResolved: true,
    _selfCheckinEnabled: false,
    _visibilityPreset: 'open',
    ...overrides,
  }) as unknown as EnrichedClassRow & ClassRow;

describe('rowWithSettledEnrichment', () => {
  it('fills the lookups in and clears the marker, on the row and its base', () => {
    const next = rowWithSettledEnrichment(
      pendingRow({}, { baseData: pendingRow().data }),
      enriched()
    );

    expect(next?.data.enrichmentPending).toBeUndefined();
    expect(next?.data).toMatchObject({
      hideCount: 3,
      selfCheckinEnabled: false,
      visibilityPreset: 'open',
      judgeResolved: true,
    });
    expect(next?.baseData?.enrichmentPending).toBeUndefined();
    expect(next?.baseData?.selfCheckinEnabled).toBe(false);
  });

  it('writes nothing when there is no saved row', () => {
    expect(rowWithSettledEnrichment(undefined, enriched())).toBeNull();
  });

  it('writes nothing for a row that is no longer pending', () => {
    expect(
      rowWithSettledEnrichment(pendingRow({ enrichmentPending: undefined }), enriched())
    ).toBeNull();
  });

  it('writes nothing when a lookup input changed since the lookups read it', () => {
    expect(rowWithSettledEnrichment(pendingRow({ level: 'Advanced' }), enriched())).toBeNull();
    expect(rowWithSettledEnrichment(pendingRow({ timeLimitSeconds: 120 }), enriched())).toBeNull();
  });

  it('settles a row holding an unsent edit without touching the edit', () => {
    const next = rowWithSettledEnrichment(
      pendingRow({ hideCount: 5 }, { isDirty: true }),
      enriched()
    );

    expect(next?.isDirty).toBe(true);
    expect(next?.data.enrichmentPending).toBeUndefined();
    expect(next?.data.hideCount).toBe(5);
  });
});

describe('isClassEnrichmentReady', () => {
  it('reads pending as not ready and everything else as ready', () => {
    expect(isClassEnrichmentReady({ enrichmentPending: true })).toBe(false);
    expect(isClassEnrichmentReady({})).toBe(true);
  });
});
