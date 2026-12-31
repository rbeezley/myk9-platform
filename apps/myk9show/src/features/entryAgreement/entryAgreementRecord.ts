/**
 * MYK9-3832: keep who accepted the registry's entry agreement, when, and which wording. The server
 * keeps one row per dog and acceptance (`record_entry_agreement`). The app records it before it
 * files or pays; a desk with no connection queues it beside the entry.
 */
import { supabase } from '@/lib/supabase';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import { isTransportFailure } from '@/lib/serverReachability';
import { RECORD_ENTRY_AGREEMENT_RPC } from '@/services/replication/paperWaiverRpc';
import { timeoutSignal } from '@/lib/abortSignals';

export const AGREEMENT_RECORD_FAILED_MESSAGE =
  'We could not record your agreement to the entry terms, so nothing was entered or charged. Check your connection and try again.';

export const PAPER_AGREEMENT_RECORD_FAILED_MESSAGE =
  'We could not record the signed entry form, so this entry was not saved. Check your connection and try again.';

export const AGREEMENT_CHANGED_MESSAGE =
  'The entry agreement changed while you were entering. Restart the app, read it and agree again.';

export const RECORD_DEADLINE_MS = 8_000;

/** online: she ticked it herself. paper: staff confirmed a signed paper form. */
export type AcceptanceMethod = 'online' | 'paper';

/** The paper record got no answer at all, so a desk that can file offline may queue it instead. */
export class AgreementUnreachableError extends PlainEntryError {}

/** One tick of the box. The id is reused by every retry and upload, so the server keeps it once. */
export interface AgreementAcceptance {
  acceptanceId: string;
  /** The wording that was on screen when it was ticked. */
  agreementText: string;
  acceptedAt: string;
  /** Paper only: each dog's owner as staff had it when they confirmed the form. */
  signers?: Readonly<Record<string, string>> | undefined;
}

export interface EntryAgreementRecord extends AgreementAcceptance {
  showId: string;
  dogIds: readonly string[];
  method: AcceptanceMethod;
}

export function entryAgreementRpcArgs(input: EntryAgreementRecord) {
  const { signers } = input;
  return {
    p_acceptance_id: input.acceptanceId,
    p_show_id: input.showId,
    p_dog_ids: [...input.dogIds],
    p_method: input.method,
    p_agreement_text: input.agreementText,
    // In the order of the dogs: a reconciled dog's new id keeps its place.
    ...(signers ? { p_signer_person_ids: input.dogIds.map(id => signers[id] ?? null) } : {}),
    p_accepted_at: input.acceptedAt,
  };
}

export async function recordEntryAgreement(input: EntryAgreementRecord): Promise<void> {
  if (input.dogIds.length === 0) return;
  const { error, status } = await supabase
    .rpc(RECORD_ENTRY_AGREEMENT_RPC, entryAgreementRpcArgs(input))
    .abortSignal(timeoutSignal(RECORD_DEADLINE_MS));
  if (!error) return;
  const failed =
    input.method === 'paper'
      ? PAPER_AGREEMENT_RECORD_FAILED_MESSAGE
      : AGREEMENT_RECORD_FAILED_MESSAGE;
  if (isTransportFailure({ status })) throw new AgreementUnreachableError(failed);
  if (error.hint === 'entry_agreement_changed') {
    throw new PlainEntryError(AGREEMENT_CHANGED_MESSAGE);
  }
  console.error('Recording the entry agreement failed:', error);
  throw new PlainEntryError(failed);
}
