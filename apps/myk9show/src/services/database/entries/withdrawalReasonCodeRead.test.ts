import { describe, expect, it } from 'vitest';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import { resolveWithdrawalReasonCode } from './withdrawalReasonCodeRead';

function row(overrides: Partial<ReplicatedEntry>): ReplicatedEntry {
  return overrides as ReplicatedEntry;
}

describe('resolveWithdrawalReasonCode', () => {
  it('uses the local code when the side-read is unavailable', () => {
    const entry = row({ withdrawalReasonCode: 'judge_change', _syncStatus: 'pending' });
    expect(resolveWithdrawalReasonCode(entry, undefined)).toBe('judge_change');
  });

  it('returns null when the side-read is unavailable and the row holds no code', () => {
    expect(resolveWithdrawalReasonCode(row({}), undefined)).toBeNull();
  });

  it('a successful side-read of null wins over a stale local code', () => {
    const entry = row({ withdrawalReasonCode: 'in_season' });
    expect(resolveWithdrawalReasonCode(entry, null)).toBeNull();
  });

  it('a successful side-read code wins over the local code', () => {
    const entry = row({ withdrawalReasonCode: 'in_season' });
    expect(resolveWithdrawalReasonCode(entry, 'judge_change')).toBe('judge_change');
  });
});
