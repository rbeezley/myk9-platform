import { describe, expect, it } from 'vitest';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import {
  isArmbandLabelEligible,
  replicaLabelVerdicts,
  replicaLabelVerdictsKey,
  withReplicaStatus,
} from '../armbandLabelEligibility';

function row(fields: Partial<ReplicatedEntry> & { id: string }): ReplicatedEntry {
  return { showId: 'show-1', entryStatus: 'entered', ...fields } as ReplicatedEntry;
}

const NONE = new Set<string>();

describe('armband label eligibility (MYK9-2691)', () => {
  it('takes the status from the replica when it holds the entry', () => {
    const verdicts = replicaLabelVerdicts(
      [row({ id: 'a', checkInStatus: 'no-status' }), row({ id: 'b', checkInStatus: 'pulled' })],
      'show-1'
    );
    const putBack = withReplicaStatus({ id: 'a', checkInStatus: 'pulled' }, verdicts);
    const pulled = withReplicaStatus({ id: 'b', checkInStatus: null }, verdicts);
    expect(isArmbandLabelEligible(putBack, verdicts, NONE)).toBe(true);
    expect(isArmbandLabelEligible(pulled, verdicts, NONE)).toBe(false);
  });

  it('falls back to the server status for an entry the replica does not hold', () => {
    const verdicts = replicaLabelVerdicts([], 'show-1');
    const entry = withReplicaStatus({ id: 'x', entryStatus: 'withdrawn' }, verdicts);
    expect(isArmbandLabelEligible(entry, verdicts, NONE)).toBe(false);
    expect(isArmbandLabelEligible({ id: 'y', entryStatus: 'entered' }, verdicts, NONE)).toBe(true);
  });

  it('refuses a deleted entry and a held one from either source', () => {
    const verdicts = replicaLabelVerdicts(
      [
        row({ id: 'gone', deletedAt: '2026-12-01T00:00:00Z' }),
        row({ id: 'held', awaitingRegistrationNumber: true } as Partial<ReplicatedEntry> & {
          id: string;
        }),
      ],
      'show-1'
    );
    expect(isArmbandLabelEligible({ id: 'gone' }, verdicts, NONE)).toBe(false);
    expect(isArmbandLabelEligible({ id: 'held' }, verdicts, NONE)).toBe(false);
    expect(isArmbandLabelEligible({ id: 'srv' }, verdicts, new Set(['srv']))).toBe(false);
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
