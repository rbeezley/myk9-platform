import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { ReplicatedRow } from '@myk9/replication';
import { planShowEviction } from './evictionPlanner';

const row = (tableName: string, id: string, data: object): ReplicatedRow<unknown> => ({
  tableName,
  id,
  data: { id, ...data },
  version: 1,
  lastSyncedAt: 0,
  lastAccessedAt: 0,
  isDirty: false,
  syncStatus: 'synced',
});

const rows = [
  row('shows', 'old', { endDate: '2026-11-01' }),
  row('shows', 'today', { endDate: '2027-03-06' }),
  row('shows', 'yesterday', { endDate: '2027-03-05' }),
  row('trials', 't-old', { showId: 'old' }),
  row('trials', 't-today', { showId: 'today' }),
  row('classes', 'c-old', { trialId: 't-old' }),
  row('classes', 'c-today', { trialId: 't-today' }),
  row('entries', 'e-old', { classId: 'c-old', dogId: 'dog-old' }),
  row('entries', 'e-today', { classId: 'c-today', dogId: 'dog-today' }),
  row('entries', 'e-unknown', { classId: 'missing', dogId: 'dog-unknown' }),
  row('waitlist_entries', 'w-today', { classId: 'c-today', dogId: 'dog-waiting' }),
  row('armbands', 'a-old', { showId: 'old' }),
  row('dogs', 'dog-old', {}),
  row('dogs', 'dog-today', {}),
  row('dogs', 'dog-unknown', {}),
  row('dogs', 'dog-waiting', {}),
  row('dog_registrations', 'r-old', { dogId: 'dog-old' }),
  row('dog_registrations', 'r-today', { dogId: 'dog-today' }),
  row('people', 'p', {}),
  row('clubs', 'club', {}),
];

describe('planShowEviction', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 2, 6, 9, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const ranks = () => {
    const rank = planShowEviction(rows);
    return Object.fromEntries(rows.map(r => [r.id, rank(r)]));
  };

  it('keeps everything a show still being run needs', () => {
    const result = ranks();
    for (const id of [
      'today',
      'yesterday',
      't-today',
      'c-today',
      'e-today',
      'w-today',
      'dog-today',
      'dog-waiting',
      'r-today',
      'p',
      'club',
    ]) {
      expect(result[id], id).toBeNull();
    }
  });

  it('keeps a row whose show cannot be worked out, and its dog', () => {
    expect(ranks()['e-unknown']).toBeNull();
    expect(ranks()['dog-unknown']).toBeNull();
  });

  it('gives up ended shows first, then dogs no current show uses', () => {
    const result = ranks();
    expect(['e-old', 'a-old', 'c-old', 't-old', 'old'].map(id => result[id])).toEqual([
      0, 0, 1, 2, 3,
    ]);
    expect(result['dog-old']).toBe(4);
    expect(result['r-old']).toBe(4);
  });

  it('can still place every ended row after any number of earlier passes', () => {
    let left = rows;
    for (;;) {
      const rank = planShowEviction(left);
      const next = left
        .filter(r => rank(r) !== null)
        .sort((a, b) => (rank(a) as number) - (rank(b) as number))[0];
      if (!next) break;
      left = left.filter(r => r !== next);
    }
    const gone = rows.filter(r => !left.includes(r)).map(r => r.id);
    expect(gone.sort()).toEqual(['a-old', 'c-old', 'dog-old', 'e-old', 'old', 'r-old', 't-old']);
  });
});
