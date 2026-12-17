import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';

/** The signed-in account, as the replicated rows know it; null when it cannot be read. */
export async function currentAuthUserId(): Promise<string | null> {
  try {
    return (await replicatedEntriesTable.getCurrentAuthUserId()) ?? null;
  } catch {
    return null;
  }
}
