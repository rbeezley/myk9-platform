import type { EntryManagementEntry } from '@/types/entry-management-types';

export interface ExhibitorEmailRecipient {
  name: string | null;
  email: string | null;
}

type RecipientFields = Pick<EntryManagementEntry, 'ownerName' | 'ownerEmail'> &
  Partial<Pick<EntryManagementEntry, 'ownerId'>>;

export interface ExhibitorEmailGroup<T> extends ExhibitorEmailRecipient {
  /** The entries this owner's email covers: only their own dogs. */
  entries: T[];
}

/**
 * MYK9-2506 (owner decision 2026-11-28): every exhibitor email goes to the dog's OWNER, never
 * the handler. This is the one place the client reads that rule: the entry card's no-address
 * check, the Email Exhibitor dialog's greeting, the delivery-history filter and the send paths
 * all call it. `ownerName`/`ownerEmail` come from the entry's dog owner.
 *
 * Server twin: `_shared/exhibitorRecipient.ts` under supabase/functions. Change one, change the
 * other.
 */
export function exhibitorEmailRecipient(
  entry: RecipientFields | null | undefined
): ExhibitorEmailRecipient {
  return {
    name: entry?.ownerName?.trim() || null,
    email: entry?.ownerEmail?.trim() || null,
  };
}

/**
 * One group per dog owner, in the order the entries come. An entry form can carry dogs of
 * different owners (a secretary's Add entry); each owner gets their own email listing only
 * their own dogs, so no owner sees another's entries. Keyed by the owner's person id, else
 * their address, so two owners never share one email.
 */
export function groupEntriesByEmailRecipient<T extends RecipientFields>(
  entries: readonly T[]
): ExhibitorEmailGroup<T>[] {
  const groups = new Map<string, ExhibitorEmailGroup<T>>();
  for (const entry of entries) {
    const recipient = exhibitorEmailRecipient(entry);
    const key = entry.ownerId
      ? `id:${entry.ownerId}`
      : `email:${(recipient.email ?? '').toLowerCase()}`;
    const group = groups.get(key);
    if (group) group.entries.push(entry);
    else groups.set(key, { ...recipient, entries: [entry] });
  }
  return [...groups.values()];
}
