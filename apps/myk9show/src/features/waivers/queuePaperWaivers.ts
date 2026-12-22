/**
 * MYK9-3109: paper waivers keyed at an offline desk wait in the same upload queue as the entry.
 * One saved write per waiver, so a waiver the club has since removed is refused alone and the
 * others still file. The entries depend on these writes: they are not sent until every one is,
 * and the server's entries check stays the guard.
 */
import { mutationManager } from '@/services/replication/sharedMutationManager';
import { RECORD_WAIVER_ACCEPTANCES_RPC } from '@/services/replication/paperWaiverRpc';
import { generateUUID } from '@/utils/idUtils';
import { paperWaiverRpcArgs } from './clubWaivers';

/** What staff ticked, for a submit that could not record it on the server yet. */
export interface PaperWaiverFiling {
  waiverVersionIds: readonly string[];
  signerPersonId: string;
}

/** @returns the queued write ids the entries must wait for. */
export async function queuePaperWaivers(input: {
  showId: string;
  dogIds: readonly string[];
  filing: PaperWaiverFiling;
  /** Saved work the record needs first: a dog added on this device. */
  dependsOn: readonly string[];
}): Promise<string[]> {
  const mutationIds: string[] = [];
  for (const versionId of input.filing.waiverVersionIds) {
    const args = paperWaiverRpcArgs({
      showId: input.showId,
      dogIds: input.dogIds,
      waiverVersionIds: [versionId],
      signerPersonId: input.filing.signerPersonId,
    });
    mutationIds.push(
      await mutationManager.queueMutation(
        'waiver_acceptances',
        'INSERT',
        generateUUID(),
        args,
        input.dependsOn.length > 0 ? [...input.dependsOn] : undefined,
        undefined,
        // No rpc.args: the upload sends `data`, which a reconciled dog's new id is written into.
        { name: RECORD_WAIVER_ACCEPTANCES_RPC },
        true,
        undefined,
        input.showId
      )
    );
  }
  return mutationIds;
}
