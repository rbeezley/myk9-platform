/**
 * Whose evidence is the device's copy of dog_registrations (MYK9-3762)?
 *
 * The rows are not account-owned and survive sign-out. "Save for show day"
 * reads the account stamp and the server count together, so both must come from
 * one account: a new account forgets them before its pass, and is stamped only
 * after a pass it finished. A count it could not read stays unknown, never
 * inherited.
 */
import { logger } from '@myk9/core';
import type { SyncMetadata, SyncResult } from '@myk9/replication';
import type { ReplicatedDogRegistrationsTable } from './ReplicatedDogRegistrationsTable';

export interface RegistrationsDownloadAccount {
  /** Null when the pass cannot be attributed to an account: it is never stamped. */
  userId: string | null;
  /** This account has no whole download here yet: the pass must fetch every row. */
  needsFullDownload: boolean;
}

async function forgetCoverage(table: ReplicatedDogRegistrationsTable): Promise<boolean> {
  try {
    await table.updateSyncMetadata(
      { expectedRemoteRows: undefined } as unknown as Partial<SyncMetadata>,
      { scopeSyncedBy: null }
    );
    return true;
  } catch (error) {
    logger.warn(`[${table.getTableName()}] Could not forget the last account's coverage`, error);
    return false;
  }
}

export async function beginRegistrationsDownload(
  table: ReplicatedDogRegistrationsTable
): Promise<RegistrationsDownloadAccount> {
  const userId = await table.getCurrentAuthUserId();
  if (userId === null) return { userId, needsFullDownload: false };
  const metadata = await table.getSyncMetadata();
  if (metadata?.syncedByAuthUserId === userId) return { userId, needsFullDownload: false };
  const forgotten = await forgetCoverage(table);
  return { userId: forgotten ? userId : null, needsFullDownload: true };
}

export async function finishRegistrationsDownload(
  table: ReplicatedDogRegistrationsTable,
  { userId }: RegistrationsDownloadAccount,
  result: SyncResult
): Promise<void> {
  if (userId === null) return;
  // The account changed while the pass ran: its count is nobody's evidence.
  if ((await table.getCurrentAuthUserId()) !== userId) {
    await forgetCoverage(table);
    return;
  }
  if (!result.success) return;
  try {
    await table.updateSyncMetadata({}, { scopeSyncedBy: userId });
  } catch (error) {
    logger.warn(`[${table.getTableName()}] Account stamp failed`, error);
  }
}
