import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

/**
 * MYK9-2712: a successful side-read wins, including `null` (another operator cleared the code).
 * Pass `undefined` when the side-read is unavailable (it errored, or the device is offline); the
 * replica's own locally stored code is used then.
 */
export function resolveWithdrawalReasonCode(
  entry: ReplicatedEntry,
  sideReadCode: string | null | undefined
): string | null {
  if (sideReadCode !== undefined) return sideReadCode;
  return entry.withdrawalReasonCode ?? entry.withdrawal_reason_code ?? null;
}
