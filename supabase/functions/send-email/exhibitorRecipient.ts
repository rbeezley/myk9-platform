// MYK9-2506 (owner decision 2026-11-28): every exhibitor email goes to the dog's OWNER, as the
// lifecycle emails already do (`fetchDogOwner` in ../send-lifecycle-email), never the handler.
//
// Client twin: `exhibitorEmailRecipient` in
// apps/myk9show/src/features/lifecycle-emails/exhibitorEmailRecipient.ts. The two cannot share a
// module (Deno vs. the app bundle); change one, change the other.

interface OwnerRow {
  email: string | null;
}

interface DogRow {
  owner?: OwnerRow | OwnerRow[] | null;
}

export interface RegistrationEntryRow {
  id: string;
  created_at?: string | null;
  deleted_at?: string | null;
  dog?: DogRow | DogRow[] | null;
}

function first<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

/**
 * The owner's email for an entry form. An entry form can carry dogs with different owners; the
 * decision email is addressed from the form's first entry (oldest live entry, then id), the same entry the
 * secretary's card names. Returns null when there is no entry, no owner or no address, so the
 * caller fails closed instead of falling back to the handler.
 */
export function resolveRegistrationOwnerEmail(
  entries: RegistrationEntryRow[] | null | undefined
): string | null {
  const [firstEntry] = [...(entries ?? [])]
    .filter(entry => !entry.deleted_at)
    .sort(
      (a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id)
    );
  if (!firstEntry) return null;
  const email = first(first(firstEntry.dog)?.owner)?.email?.trim();
  return email || null;
}
