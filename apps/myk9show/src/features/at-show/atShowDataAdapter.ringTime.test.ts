import { describe, it, expect } from 'vitest';
import { isInRingEntry } from '@myk9/ringside/run-queue';
import { transformEntry } from './atShowDataAdapter';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

function makeEntry(overrides: Partial<ReplicatedEntry>): ReplicatedEntry {
  return { id: 'entry-1', ...overrides } as ReplicatedEntry;
}

describe('transformEntry in-ring versus ring_entry_time (MYK9-1892)', () => {
  it('a leftover ring_entry_time on a checked-in, not-in-ring dog is not in the ring', () => {
    const entry = transformEntry(
      makeEntry({
        check_in_status: 'checked-in',
        is_in_ring: false,
        ring_entry_time: '2026-09-18T12:00:00Z',
      }),
      null
    );
    expect(isInRingEntry(entry)).toBe(false);
    expect(entry.inRing).toBe(false);
    // The stamp still travels as a timestamp for the class start time.
    expect(entry.ringEntryTime).toBe('2026-09-18T12:00:00Z');
  });

  // One verdict for the list and notifications (MYK9-2630, Codex round 3): a stale in-ring check-in
  // on a dog the shared row puts out of line never brings it back into the ring.
  it('a stale in-ring check-in on a scored or held dog is not in the ring', () => {
    const scored = transformEntry(makeEntry({ check_in_status: 'in-ring', is_scored: true }), null);
    expect(isInRingEntry(scored)).toBe(false);
    expect(scored.status).toBe('completed');
    const held = transformEntry(
      makeEntry({ check_in_status: 'in-ring', awaiting_registration_number: true }),
      null
    );
    expect(isInRingEntry(held)).toBe(false);
  });

  it('a genuine in-ring dog is still in the ring', () => {
    const entry = transformEntry(
      makeEntry({ check_in_status: 'in-ring', ring_entry_time: '2026-09-18T12:00:00Z' }),
      null
    );
    expect(isInRingEntry(entry)).toBe(true);
  });

  it('the is_in_ring flag counts as in the ring even when check-in says checked-in', () => {
    const entry = transformEntry(
      makeEntry({ check_in_status: 'checked-in', is_in_ring: true }),
      null
    );
    expect(entry.inRing).toBe(true);
    expect(isInRingEntry(entry)).toBe(true);
  });

  it('a withdrawn row with a stale is_in_ring flag is not in the ring', () => {
    const entry = transformEntry(
      makeEntry({ entry_status: 'withdrawn', check_in_status: 'in-ring', is_in_ring: true }),
      null
    );
    expect(entry.inRing).toBe(false);
    expect(isInRingEntry(entry)).toBe(false);
  });
});
