/** MYK9-3832: the secretary's read of the entry agreement records for one entry form's dogs. */
import { supabase } from '@/lib/supabase';
import type { EntryDog } from '@/features/waivers/acceptancesOnFile';

export interface EntryAgreementRow {
  acceptanceId: string;
  dogId: string;
  organization: string;
  agreementText: string;
  method: 'online' | 'paper';
  signerName: string | null;
  recordedByName: string | null;
  acceptedAt: string;
}

export const showEntryAgreementsKey = (showId: string, dogIds: readonly string[]) =>
  ['shows', showId, 'entry-agreements', [...dogIds].sort().join(',')] as const;

export async function fetchShowEntryAgreements(
  showId: string,
  dogIds: readonly string[]
): Promise<EntryAgreementRow[]> {
  const { data, error } = await supabase.rpc('get_show_entry_agreements', {
    p_show_id: showId,
    p_dog_ids: [...dogIds],
  });
  if (error) throw error;
  return (data ?? []).map(row => ({
    acceptanceId: row.acceptance_id,
    dogId: row.dog_id,
    organization: row.organization,
    agreementText: row.agreement_text,
    method: row.method === 'paper' ? 'paper' : 'online',
    signerName: row.signer_name ?? null,
    recordedByName: row.recorded_by_name ?? null,
    acceptedAt: row.accepted_at,
  }));
}

/** A paper record never reads as if the exhibitor ticked online. */
export function agreementLine(row: EntryAgreementRow): string {
  const when = new Date(row.acceptedAt).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  if (row.method === 'online') {
    return `Agreed online by ${row.signerName ?? 'the exhibitor'}, ${when}.`;
  }
  const by = row.recordedByName ? ` by ${row.recordedByName}` : '';
  const signer = row.signerName ? ` Exhibitor: ${row.signerName}.` : '';
  return `Signed paper form confirmed${by}, ${when}.${signer}`;
}

export function dogsWithoutRecord(
  dogs: readonly EntryDog[],
  rows: readonly EntryAgreementRow[]
): string[] {
  const covered = new Set(rows.map(row => row.dogId));
  return dogs.filter(dog => !covered.has(dog.dogId)).map(dog => dog.dogName);
}

/** Not the secretary (42501), or the read is not live yet (PGRST202): show nothing. */
export function refusedHere(error: unknown): boolean {
  const code = !!error && typeof error === 'object' ? (error as { code?: unknown }).code : null;
  return code === '42501' || code === 'PGRST202';
}
