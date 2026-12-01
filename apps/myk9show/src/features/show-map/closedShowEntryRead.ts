import { replicatedShowsTable } from '@/services/replication';
import { getClosedShowStatusBlock, isShowClosedForEntries } from './closedShowEntryBlock';
import { ShowDayRefusal } from './showDayErrorCopy';

/**
 * Refuses (as a worded `ShowDayRefusal`) a write that puts a dog back to an expected status on a
 * CLOSED show (MYK9-2622). The show is read from the replicated show row, so it works offline.
 * Callers that have no React context (an undo, a put-back) share this one check. An unknown show
 * reads as open, as everywhere else.
 */
export async function assertShowOpenForRestore(
  showId: string | null | undefined,
  targetStatus: string | null | undefined,
  /** Appended to the reason, e.g. ' Not undone.' */
  suffix = ''
): Promise<void> {
  if (!showId || !targetStatus) return;
  const status = (await replicatedShowsTable.get(showId))?.status;
  const block = getClosedShowStatusBlock(isShowClosedForEntries(status), targetStatus);
  if (block) throw new ShowDayRefusal(`${block}${suffix}`);
}
