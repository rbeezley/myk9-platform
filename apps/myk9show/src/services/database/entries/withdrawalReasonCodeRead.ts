import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

/**
 * MYK9-2712: the replica's own code wins while the row has unsynced local work (a Withdraw made
 * on this device, possibly offline); otherwise the online side-read, then whatever the replica holds.
 */
export function resolveWithdrawalReasonCode(
  entry: ReplicatedEntry,
  sideReadCode: string | null | undefined
): string | null {
  const local =
    entry.withdrawalReasonCode !== undefined
      ? entry.withdrawalReasonCode
      : entry.withdrawal_reason_code;
  const unsynced = entry._syncStatus !== undefined && entry._syncStatus !== 'synced';
  if (unsynced && local !== undefined) return local;
  return sideReadCode ?? local ?? null;
}
