// MYK9-2506 (owner decision 2026-11-28): every exhibitor email goes to the dog's OWNER, as the
// lifecycle emails already do (`fetchDogOwner` in ../send-lifecycle-email), never the handler or
// the person who filled in the entry form. Who may ASK for an email (authorization) is decided
// by each function; this module decides only who RECEIVES it.
//
// An entry form can carry dogs of different owners (a secretary's Add entry), so a send groups
// its entries by owner and sends each owner one email about only their own dogs.
//
// Client twin: `groupEntriesByEmailRecipient` in
// apps/myk9show/src/features/lifecycle-emails/exhibitorEmailRecipient.ts. The two cannot share a
// module (Deno vs. the app bundle); change one, change the other.

export interface OwnerPerson {
  id?: string | null;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
}

interface OwnedDog {
  owner_id?: string | null;
  owner?: OwnerPerson | OwnerPerson[] | null;
}

export interface OwnedEntry {
  id: string;
  deleted_at?: string | null;
  dog?: OwnedDog | OwnedDog[] | null;
}

export interface OwnerGroup<T> {
  /** null: the dog has no owner on file, so nobody can be emailed about these entries. */
  ownerId: string | null;
  owner: OwnerPerson | null;
  entries: T[];
}

function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

/** The dog owner's person id: the dog's owner_id, else the joined owner's id. */
export function entryOwnerId(entry: OwnedEntry): string | null {
  const dog = one(entry.dog);
  return dog?.owner_id ?? one(dog?.owner)?.id ?? null;
}

/** The owner's address, trimmed; null when there is none (never the handler's instead). */
export function ownerEmail(owner: OwnerPerson | null | undefined): string | null {
  return owner?.email?.trim() || null;
}

/** One group per dog owner, in the order the entries come. */
export function groupEntriesByOwner<T extends OwnedEntry>(entries: readonly T[]): OwnerGroup<T>[] {
  const groups = new Map<string, OwnerGroup<T>>();
  for (const entry of entries) {
    const ownerId = entryOwnerId(entry);
    const key = ownerId ?? '';
    const group = groups.get(key);
    if (group) group.entries.push(entry);
    else groups.set(key, { ownerId, owner: one(one(entry.dog)?.owner), entries: [entry] });
  }
  return [...groups.values()];
}

export type NamedEntriesOwner =
  { kind: 'owner'; email: string | null } | { kind: 'not_on_form' } | { kind: 'several_owners' };

/**
 * The recipient of an email about `entryIds`, read from the form's live entries: their one
 * owner's address (null when that owner has none). 'not_on_form' when an id is not a live entry
 * of the form or none is named; 'several_owners' when the ids span owners, since one email may
 * never tell an owner about another owner's dog.
 */
export function resolveNamedEntriesOwner(
  formEntries: readonly OwnedEntry[] | null | undefined,
  entryIds: readonly string[]
): NamedEntriesOwner {
  const live = new Map(
    (formEntries ?? []).filter(entry => !entry.deleted_at).map(entry => [entry.id, entry])
  );
  const named = [...new Set(entryIds)].map(id => live.get(id));
  if (named.length === 0 || named.some(entry => !entry)) return { kind: 'not_on_form' };
  const groups = groupEntriesByOwner(named as OwnedEntry[]);
  if (groups.length > 1) return { kind: 'several_owners' };
  const [group] = groups;
  return { kind: 'owner', email: group?.ownerId ? ownerEmail(group.owner) : null };
}

/**
 * A batch run's recipient for one owner, from the people it read by id. null: no owner on file,
 * or an owner not found. 'unknown': the read failed, so the run leaves the email for later
 * rather than treat a failed read as "nobody".
 */
export function resolveOwnerRecipient<R>(
  ownerId: string | null,
  read: { byOwner: ReadonlyMap<string, R>; ownersRead: boolean }
): R | null | 'unknown' {
  if (!ownerId) return null;
  if (!read.ownersRead) return 'unknown';
  return read.byOwner.get(ownerId) ?? null;
}
