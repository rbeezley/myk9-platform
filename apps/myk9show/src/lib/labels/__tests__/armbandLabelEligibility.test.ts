import { describe, expect, it } from 'vitest';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import {
  labelStatusConflicts,
  replicaLabelVerdicts,
  replicaLabelVerdictsKey,
  replicaStatusWins,
  resolveArmbandLabelEntry,
  type LabelStatusContext,
} from '../armbandLabelEligibility';

const OLD = '2026-12-01T10:00:00Z';
const NEW = '2026-12-01T11:00:00Z';

function row(fields: Record<string, unknown> & { id: string }): ReplicatedEntry {
  return { showId: 'show-1', entryStatus: 'entered', ...fields } as ReplicatedEntry;
}

function context(rows: ReplicatedEntry[], extra: Partial<LabelStatusContext> = {}) {
  return {
    verdicts: replicaLabelVerdicts(rows, 'show-1'),
    serverUpdatedAt: new Map<string, string | null>(),
    localWorkIds: new Set<string>(),
    vanishedAt: new Map<string, number>(),
    serverReadAt: 1000,
    serverHeldIds: new Set<string>(),
    ...extra,
  };
}

describe('armband label eligibility (MYK9-2691)', () => {
  it('lets a change this device has not sent win, in both directions', () => {
    const ctx = context(
      [
        row({ id: 'back', checkInStatus: 'no-status' }),
        row({ id: 'pull', checkInStatus: 'pulled' }),
      ],
      { localWorkIds: new Set(['back', 'pull']) }
    );
    expect(resolveArmbandLabelEntry({ id: 'back', checkInStatus: 'pulled' }, ctx)).toEqual({
      id: 'back',
      entryStatus: 'entered',
      checkInStatus: 'no-status',
    });
    expect(resolveArmbandLabelEntry({ id: 'pull', checkInStatus: null }, ctx)).toBeNull();
  });

  it('otherwise lets the newer row win', () => {
    const verdict = replicaLabelVerdicts([row({ id: 'a', updated_at: OLD })], 'show-1').get('a')!;
    expect(replicaStatusWins(verdict, NEW, false)).toBe(false);
    expect(replicaStatusWins({ ...verdict, updatedAt: NEW }, OLD, false)).toBe(true);
    expect(replicaStatusWins({ ...verdict, updatedAt: null }, OLD, false)).toBe(false);
  });

  it('uses the server status for an entry the replica does not hold', () => {
    const ctx = context([]);
    expect(resolveArmbandLabelEntry({ id: 'x', entryStatus: 'withdrawn' }, ctx)).toBeNull();
    expect(resolveArmbandLabelEntry({ id: 'y', entryStatus: 'entered' }, ctx)).not.toBeNull();
  });

  it('lists only the entries the two sources disagree on', () => {
    const verdicts = replicaLabelVerdicts(
      [row({ id: 'same' }), row({ id: 'diff', checkInStatus: 'pulled' })],
      'show-1'
    );
    expect(
      labelStatusConflicts([{ id: 'same' }, { id: 'diff' }, { id: 'none' }], verdicts)
    ).toEqual(['diff']);
  });

  it('refuses a held entry from either source and a vanished one until a newer server read', () => {
    const ctx = context([row({ id: 'held', awaitingRegistrationNumber: true })], {
      serverHeldIds: new Set(['srv']),
      vanishedAt: new Map([['gone', 1500]]),
    });
    expect(resolveArmbandLabelEntry({ id: 'held' }, ctx)).toBeNull();
    expect(resolveArmbandLabelEntry({ id: 'srv' }, ctx)).toBeNull();
    expect(resolveArmbandLabelEntry({ id: 'gone' }, ctx)).toBeNull();
    expect(resolveArmbandLabelEntry({ id: 'gone' }, { ...ctx, serverReadAt: 2000 })).not.toBeNull();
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
