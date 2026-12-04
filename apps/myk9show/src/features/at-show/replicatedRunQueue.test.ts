/**
 * Tests for the ReplicatedEntry → run-queue normalizer.
 *
 * Replicated rows store the armband as a string, order by `runOrder` (not
 * `exhibitorOrder`), and carry isScored/isInRing/status under both camelCase and
 * snake_case aliases. These pin that every alias resolves to the same queue.
 */

import { describe, expect, it } from 'vitest';
import { isInQueue } from '@myk9/ringside/run-queue';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import {
  inRingReplicated,
  nextPendingReplicated,
  pendingReplicatedByRunOrder,
  toRunQueueEntry,
} from './replicatedRunQueue';

function row(overrides: Partial<ReplicatedEntry> & { id: string }): ReplicatedEntry {
  return { classId: 'class-1', ...overrides } as ReplicatedEntry;
}

describe('toRunQueueEntry', () => {
  it('parses the string armband into a number', () => {
    expect(toRunQueueEntry(row({ id: 'e1', armband: '412' })).armband).toBe(412);
  });

  it('falls back to armbandNumber, and has no armband for unusable values (MYK9-2630)', () => {
    expect(toRunQueueEntry(row({ id: 'e1', armbandNumber: '7' })).armband).toBe(7);
    expect(toRunQueueEntry(row({ id: 'e2', armband: 'n/a' })).armband).toBeNull();
    expect(toRunQueueEntry(row({ id: 'e3' })).armband).toBeNull();
  });

  it('maps runOrder onto the exhibitorOrder sort key', () => {
    expect(toRunQueueEntry(row({ id: 'e1', armband: '9', runOrder: 2 })).exhibitorOrder).toBe(2);
  });

  it('resolves snake_case aliases for isScored and isInRing', () => {
    expect(toRunQueueEntry(row({ id: 'e1', is_scored: true })).isScored).toBe(true);
    expect(toRunQueueEntry(row({ id: 'e2', is_in_ring: true })).inRing).toBe(true);
  });

  // `pulled` is NOT a legal `entry_status` (`entries_entry_status_check`), so
  // the fallback is exercised with a lifecycle value the database can actually
  // store (MYK9-645). The `pulled` axis is pinned by the check-in cases below.
  it('falls back to entryStatus when status is absent', () => {
    expect(toRunQueueEntry(row({ id: 'e1', entryStatus: 'confirmed' })).status).toBe('confirmed');
  });

  // Replicated rows carry two status axes. `pulled` and `in-ring` only ever
  // appear on check_in_status — entry_status (migration 003) has neither — so
  // reading the lifecycle axis alone left gate-pulled dogs looking pending.
  it('takes pulled from the check-in axis, not the lifecycle axis', () => {
    expect(toRunQueueEntry(row({ id: 'e1', check_in_status: 'pulled' })).status).toBe('pulled');
    expect(toRunQueueEntry(row({ id: 'e2', checkInStatus: 'pulled' })).status).toBe('pulled');
  });

  it('treats a check-in status of in-ring as in the ring', () => {
    const normalized = toRunQueueEntry(row({ id: 'e1', check_in_status: 'in-ring' }));
    expect(normalized.inRing).toBe(true);
    expect(normalized.status).toBe('in-ring');
  });

  // The shared builder names the reason (MYK9-2630); none of the words is on the waiting list.
  it('takes non-running lifecycle states out of the line under their own word', () => {
    const expected = { withdrawn: 'withdrawn', scratched: 'pulled', absent: 'absent' };
    for (const [lifecycle, word] of Object.entries(expected)) {
      const entry = toRunQueueEntry(row({ id: `e-${lifecycle}`, entryStatus: lifecycle }));
      expect(entry.status).toBe(word);
      expect(isInQueue(entry)).toBe(false);
    }
  });

  it('does not let a benign lifecycle state mask an active check-in status', () => {
    const normalized = toRunQueueEntry(
      row({ id: 'e1', entryStatus: 'confirmed', check_in_status: 'at-gate' })
    );
    expect(normalized.status).toBe('at-gate');
  });

  it('carries the original row through for display fields', () => {
    const original = row({ id: 'e1', armband: '412', dogCallName: 'Bella', dogBreed: 'Golden' });
    expect(toRunQueueEntry(original).entry).toBe(original);
  });
});

describe('pendingReplicatedByRunOrder / nextPendingReplicated', () => {
  const entries = [
    row({ id: 'e1', armband: '1', is_in_ring: true }),
    row({ id: 'e2', armband: '2' }),
    row({ id: 'e3', armband: '3', is_scored: true }),
    // Pulled lives on the CHECK-IN axis; the lifecycle stays a legal value.
    row({ id: 'e4', armband: '4', entryStatus: 'confirmed', checkInStatus: 'pulled' }),
    row({ id: 'e5', armband: '5' }),
    row({ id: 'e6', armband: '6' }),
  ];

  it('excludes in-ring, scored, and pulled rows', () => {
    expect(pendingReplicatedByRunOrder(entries).map(e => e.id)).toEqual(['e2', 'e5', 'e6']);
  });

  it('excludes a dog pulled at the gate on show day', () => {
    const withGatePull = [
      row({ id: 'e1', armband: '1' }),
      row({ id: 'e2', armband: '2', entryStatus: 'confirmed', check_in_status: 'pulled' }),
      row({ id: 'e3', armband: '3' }),
    ];
    expect(pendingReplicatedByRunOrder(withGatePull).map(e => e.id)).toEqual(['e1', 'e3']);
  });

  it('excludes the in-ring dog when only the check-in status marks it', () => {
    const inRingViaCheckIn = [
      row({ id: 'e1', armband: '1', entryStatus: 'competing', check_in_status: 'in-ring' }),
      row({ id: 'e2', armband: '2' }),
    ];
    expect(pendingReplicatedByRunOrder(inRingViaCheckIn).map(e => e.id)).toEqual(['e2']);
    expect(inRingReplicated(inRingViaCheckIn)?.id).toBe('e1');
  });

  it('orders by runOrder ahead of armband', () => {
    const scrambled = [
      row({ id: 'late', armband: '1', runOrder: 9 }),
      row({ id: 'early', armband: '99', runOrder: 1 }),
    ];
    expect(pendingReplicatedByRunOrder(scrambled).map(e => e.id)).toEqual(['early', 'late']);
  });

  it('returns the next N and preserves display fields', () => {
    const next = nextPendingReplicated(entries, 2);
    expect(next.map(e => e.id)).toEqual(['e2', 'e5']);
    expect(next[0]?.armband).toBe('2');
  });
});

describe('inRingReplicated', () => {
  it('finds the in-ring row via either alias', () => {
    expect(inRingReplicated([row({ id: 'e1', is_in_ring: true })])?.id).toBe('e1');
    expect(inRingReplicated([row({ id: 'e2', status: 'in-ring' })])?.id).toBe('e2');
  });

  it('returns null when no dog is in the ring', () => {
    expect(inRingReplicated([row({ id: 'e1', armband: '1' })])).toBeNull();
  });
});

describe('check-in completed without a score (MYK9-996)', () => {
  it('leaves the queue and the next-up candidates; later dogs move up', () => {
    const rows = [
      row({ id: 'ran', armband: '1', runOrder: 2, checkInStatus: 'completed', isScored: false }),
      row({ id: 'a', armband: '2', runOrder: 9 }),
      row({ id: 'b', armband: '3', runOrder: 31 }),
    ];
    expect(pendingReplicatedByRunOrder(rows).map(e => e.id)).toEqual(['a', 'b']);
    expect(nextPendingReplicated(rows, 1).map(e => e.id)).toEqual(['a']);
  });
});
