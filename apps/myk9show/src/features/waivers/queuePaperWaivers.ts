/**
 * MYK9-3109: paper waivers keyed at an offline desk wait in the same upload queue as the entry.
 * One saved write per waiver, so a waiver the club has since removed is refused alone and the
 * others still file. The entries depend on these writes: they are not sent until every one is,
 * and the server's entries check stays the guard.
 */
import { mutationManager } from '@/services/replication/sharedMutationManager';
import {
  RECORD_ENTRY_AGREEMENT_RPC,
  RECORD_WAIVER_ACCEPTANCES_RPC,
} from '@/services/replication/paperWaiverRpc';
import {
  entryAgreementRpcArgs,
  type EntryAgreementRecord,
} from '@/features/entryAgreement/entryAgreementRecord';
import { generateUUID } from '@/utils/idUtils';
import { paperWaiverRpcArgs } from './clubWaivers';

/** What staff ticked, for a submit that could not record it on the server yet. */
export interface PaperWaiverFiling {
  waiverVersionIds: readonly string[];
  /** Who signed the paper waivers; set whenever there are versions. */
  signerPersonId?: string | undefined;
  /** MYK9-3832: the entry agreement as confirmed, when its record also has to wait. */
  entryAgreement?:
    | Pick<EntryAgreementRecord, 'acceptanceId' | 'agreementText' | 'acceptedAt' | 'signers'>
    | undefined;
}

/**
 * Queues the waivers and, when given, the signed entry form record (MYK9-3832).
 * @returns the queued write ids the entries must wait for: the waivers only. Nothing on the server
 * refuses an entry without an agreement record, so a refused one must never hold entries back.
 */
export async function queuePaperWaivers(input: {
  showId: string;
  dogIds: readonly string[];
  filing: PaperWaiverFiling;
  /** Saved work the record needs first: a dog added on this device. */
  dependsOn: readonly string[];
}): Promise<string[]> {
  const mutationIds: string[] = [];
  const { signerPersonId, entryAgreement } = input.filing;
  const dependsOn = input.dependsOn.length > 0 ? [...input.dependsOn] : undefined;
  if (entryAgreement) {
    await mutationManager.queueMutation(
      'entry_agreement_acceptances',
      'INSERT',
      generateUUID(),
      entryAgreementRpcArgs({
        ...entryAgreement,
        showId: input.showId,
        dogIds: input.dogIds,
        method: 'paper',
      }),
      dependsOn,
      undefined,
      { name: RECORD_ENTRY_AGREEMENT_RPC },
      true,
      undefined,
      input.showId
    );
  }
  for (const versionId of signerPersonId ? input.filing.waiverVersionIds : []) {
    const args = paperWaiverRpcArgs({
      showId: input.showId,
      dogIds: input.dogIds,
      waiverVersionIds: [versionId],
      signerPersonId: signerPersonId!,
    });
    mutationIds.push(
      await mutationManager.queueMutation(
        'waiver_acceptances',
        'INSERT',
        generateUUID(),
        args,
        dependsOn,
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
