/**
 * Which account's download is the device's copy of dog_registrations (MYK9-3762)?
 *
 * The rows are not account-owned and survive sign-out, so another account's
 * copy and server count look complete. An unscoped sync records the account
 * that finished a whole download; "Save for show day" asks for its own.
 */
import { logger } from '@myk9/core';
import type { SyncResult } from '@myk9/replication';
import type { ReplicatedDogRegistrationsTable } from './ReplicatedDogRegistrationsTable';

export interface RegistrationsDownloadAccount {
  userId: string | null;
  /** This account has no whole download here yet: the pass must fetch every row. */
  needsFullDownload: boolean;
}

export async function registrationsDownloadAccount(
  table: ReplicatedDogRegistrationsTable
): Promise<RegistrationsDownloadAccount> {
  const userId = await table.getCurrentAuthUserId();
  if (userId === null) return { userId, needsFullDownload: false };
  const metadata = await table.getSyncMetadata();
  return { userId, needsFullDownload: metadata?.syncedByAuthUserId !== userId };
}

/** Stamp a successful pass, unless the account changed while it ran. */
export async function stampRegistrationsDownload(
  table: ReplicatedDogRegistrationsTable,
  { userId }: RegistrationsDownloadAccount,
  result: SyncResult
): Promise<void> {
  if (!result.success || userId === null) return;
  try {
    if ((await table.getCurrentAuthUserId()) !== userId) return;
    await table.updateSyncMetadata({}, { scopeSyncedBy: userId });
  } catch (error) {
    logger.warn(`[${table.getTableName()}] Account stamp failed`, error);
  }
}
