import { describe, expect, it } from 'vitest';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import { resolveWithdrawalReasonCode } from './withdrawalReasonCodeRead';

function row(overrides: Partial<ReplicatedEntry>): ReplicatedEntry {
  return overrides as ReplicatedEntry;
}

describe('resolveWithdrawalReasonCode', () => {
  it('uses the local code while the row has unsynced work, even offline with no side-read', () => {
    const entry = row({ withdrawalReasonCode: 'judge_change', _syncStatus: 'pending' });
    expect(resolveWithdrawalReasonCode(entry, undefined)).toBe('judge_change');
  });

  it('prefers a local null (a Pull cleared it) over a stale side-read while unsynced', () => {
    const entry = row({ withdrawalReasonCode: null, _syncStatus: 'pending' });
    expect(resolveWithdrawalReasonCode(entry, 'in_season')).toBeNull();
  });

  it('uses the side-read for a synced row, and null when nothing knows', () => {
    expect(resolveWithdrawalReasonCode(row({ _syncStatus: 'synced' }), 'in_season')).toBe(
      'in_season'
    );
    expect(resolveWithdrawalReasonCode(row({}), undefined)).toBeNull();
  });
});
