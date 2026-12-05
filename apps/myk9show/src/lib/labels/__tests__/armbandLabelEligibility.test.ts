import { describe, expect, it } from 'vitest';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import {
  replicaLabelVerdicts,
  replicaLabelVerdictsKey,
  resolveArmbandLabelEntry,
} from '../armbandLabelEligibility';

function row(fields: Record<string, unknown> & { id: string }): ReplicatedEntry {
  return { showId: 'show-1', entryStatus: 'entered', ...fields } as ReplicatedEntry;
}

const NONE = new Set<string>();

describe('armband label eligibility (MYK9-2691)', () => {
  it("takes the status from this device's copy when it holds the entry, both ways", () => {
    const verdicts = replicaLabelVerdicts(
      [
        row({ id: 'back', checkInStatus: 'no-status' }),
        row({ id: 'pull', checkInStatus: 'pulled' }),
      ],
      'show-1'
    );
    expect(
      resolveArmbandLabelEntry({ id: 'back', checkInStatus: 'pulled' }, verdicts, NONE)
    ).toEqual({ id: 'back', entryStatus: 'entered', checkInStatus: 'no-status' });
    expect(
      resolveArmbandLabelEntry({ id: 'pull', checkInStatus: null }, verdicts, NONE)
    ).toBeNull();
  });

  it('uses the server status for an entry the replica does not hold', () => {
    const verdicts = replicaLabelVerdicts([], 'show-1');
    expect(
      resolveArmbandLabelEntry({ id: 'x', entryStatus: 'withdrawn' }, verdicts, NONE)
    ).toBeNull();
    expect(
      resolveArmbandLabelEntry({ id: 'y', entryStatus: 'entered' }, verdicts, NONE)
    ).not.toBeNull();
  });

  it('refuses a deleted entry and a held one from either source', () => {
    const verdicts = replicaLabelVerdicts(
      [
        row({ id: 'gone', deletedAt: '2026-12-01T00:00:00Z' }),
        row({ id: 'held', awaitingRegistrationNumber: true }),
      ],
      'show-1'
    );
    expect(resolveArmbandLabelEntry({ id: 'gone' }, verdicts, NONE)).toBeNull();
    expect(resolveArmbandLabelEntry({ id: 'held' }, verdicts, NONE)).toBeNull();
    expect(resolveArmbandLabelEntry({ id: 'srv' }, verdicts, new Set(['srv']))).toBeNull();
  });

  it('keys only this show and only the fields the rule reads', () => {
    const a = replicaLabelVerdicts(
      [row({ id: 'a' }), row({ id: 'z', showId: 'show-2', checkInStatus: 'pulled' })],
      'show-1'
    );
    const b = replicaLabelVerdicts([row({ id: 'a', handler: 'Someone else' })], 'show-1');
    expect([...a.keys()]).toEqual(['a']);
    expect(replicaLabelVerdictsKey(a)).toBe(replicaLabelVerdictsKey(b));
  });
});
