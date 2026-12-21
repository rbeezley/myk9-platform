import { describe, expect, it } from 'vitest';
import { persistenceIntegrityFailures } from './loadEvaluation';
import type { PersistenceVerification } from './loadPersistence';
import { describePersistenceVerifications } from './loadPersistenceReport';

function verification(overrides: Partial<PersistenceVerification>): PersistenceVerification {
  return {
    status: 'verified',
    expected: 8,
    observed: 8,
    missingEntryIds: [],
    attempts: [{ startedAfterMs: 0, durationMs: 120, outcome: 'ok', status: 200 }],
    ...overrides,
  };
}

const incomplete = verification({
  status: 'incomplete',
  observed: null,
  attempts: [
    { startedAfterMs: 0, durationMs: 15_000, outcome: 'timeout', status: 0 },
    { startedAfterMs: 20_000, durationMs: 15_000, outcome: 'transport', status: 0 },
  ],
  shardIndex: 0,
});
const mismatch = verification({
  status: 'mismatch',
  observed: 6,
  missingEntryIds: ['entry-25', 'entry-26'],
  shardIndex: 2,
});
const totals = { expectedPersistedScores: 8, persistedScores: 8, persistenceFailures: [] };

describe('persisted-score integrity (MYK9-3259)', () => {
  it('passes when every scoring shard verified', () => {
    expect(
      persistenceIntegrityFailures({
        ...totals,
        persistenceVerifications: [verification({ shardIndex: 1 })],
      })
    ).toEqual([]);
  });

  it('names an unfinished check as unknown, not as lost', () => {
    expect(
      persistenceIntegrityFailures({
        expectedPersistedScores: 8,
        persistedScores: null,
        persistenceFailures: [{ kind: 'timeout', status: 0, entryCount: 8, shardIndex: 0 }],
        persistenceVerifications: [incomplete],
      })
    ).toEqual([
      'Persisted-score verification was incomplete on shard 0: persistence is unknown, not confirmed lost.',
    ]);
  });

  it('names a confirmed gap separately from an unfinished shard in the same run', () => {
    expect(
      persistenceIntegrityFailures({
        expectedPersistedScores: 16,
        persistedScores: null,
        persistenceVerifications: [incomplete, mismatch],
      })
    ).toEqual([
      'Persisted-score verification was incomplete on shard 0: persistence is unknown, not confirmed lost.',
      'Persisted scores were missing on the server: 2 expected score(s) not found on shard 2.',
    ]);
  });

  it('keeps failing an artifact with no per-shard records whose totals disagree', () => {
    expect(
      persistenceIntegrityFailures({ expectedPersistedScores: 8, persistedScores: 7 })
    ).toEqual(['Persisted scoring results did not reconcile.']);
  });

  it('keeps failing when totals disagree with verified per-shard records', () => {
    expect(
      persistenceIntegrityFailures({
        expectedPersistedScores: 9,
        persistedScores: 8,
        persistenceVerifications: [verification({ shardIndex: 0 })],
      })
    ).toEqual(['Persisted scoring results did not reconcile.']);
  });
});

describe('persisted-score report lines', () => {
  it('prints each scoring shard with its reads and missing entries', () => {
    const text = describePersistenceVerifications([
      incomplete,
      mismatch,
      verification({ expected: 0, observed: 0, attempts: [], shardIndex: 9 }),
    ]);
    expect(text).toBe(
      '  - Persisted scores shard 0: INCOMPLETE unknown / 8; reads +0s timeout in 15s, +20s transport in 15s\n' +
        '  - Persisted scores shard 2: MISMATCH 6 / 8; reads +0s ok 200 in 0.1s; missing entry-25, entry-26\n'
    );
  });

  it('prints nothing for a run with no scoring shards', () => {
    expect(describePersistenceVerifications(undefined)).toBe('');
  });
});
