import type { EntryManagementEntry } from '@/types/entry-management-types';

export interface ExhibitorEmailRecipient {
  name: string | null;
  email: string | null;
}

/**
 * MYK9-2506 (owner decision 2026-11-28): every exhibitor email goes to the dog's OWNER, never
 * the handler. This is the one place the client reads that rule: the entry card's no-address
 * check, the Email Exhibitor dialog's greeting, the delivery-history filter and the send paths
 * all call it. `ownerName`/`ownerEmail` come from the entry's dog owner.
 *
 * Server twin: `resolveRegistrationOwnerEmail` in
 * supabase/functions/send-email/exhibitorRecipient.ts. Change one, change the other.
 */
export function exhibitorEmailRecipient(
  entry: Pick<EntryManagementEntry, 'ownerName' | 'ownerEmail'> | null | undefined
): ExhibitorEmailRecipient {
  return {
    name: entry?.ownerName?.trim() || null,
    email: entry?.ownerEmail?.trim() || null,
  };
}
