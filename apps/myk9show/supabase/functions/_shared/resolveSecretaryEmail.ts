// MYK9-2802: the address a reply to an exhibitor email goes to. The show's `secretary_email` column
// wins when it holds an address; many app-created shows leave it null, because naming a secretary on
// the Personnel tab writes `show_officials` (role 'secretary') and not the column. Then the show's
// first-named secretary with a usable address is used, the same pick the premium makes. Nothing
// found means no reply-to: no guess at a club or admin address.
//
// A failed lookup never blocks or fails a send: it is logged, and the email goes out with no
// reply-to (a send that throws part-way would be retried and could repeat what already went out).

import { PLAIN_ADDRESS } from './secretaryReplyTo.ts';

interface OfficialRow {
  show_id: string;
  created_at?: string | null;
  people: { email?: string | null; deleted_at?: string | null } | null;
}

/** The slice of the Supabase client this module reads through. */
export interface SecretaryLookupClient {
  from(table: string): {
    select(columns: string): {
      in(
        column: string,
        values: string[]
      ): {
        eq(column: string, value: string): PromiseLike<{ data: unknown; error: unknown }>;
      };
    };
  };
}

function usable(email: string | null | undefined): string | null {
  const trimmed = email?.trim();
  return trimmed && PLAIN_ADDRESS.test(trimmed) ? trimmed : null;
}

/** One query for every show whose column is empty. Returns showId -> address or null. */
export async function resolveSecretaryEmails(
  supabase: SecretaryLookupClient,
  shows: ReadonlyArray<{ id: string; secretary_email?: string | null }>
): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  const missing: string[] = [];
  for (const show of shows) {
    const own = usable(show.secretary_email);
    result.set(show.id, own);
    if (!own) missing.push(show.id);
  }
  if (missing.length === 0) return result;

  let data: unknown;
  try {
    const found = await supabase
      .from('show_officials')
      .select('show_id, created_at, people:people!person_id(email, deleted_at)')
      .in('show_id', missing)
      .eq('role', 'secretary');
    if (found.error) throw found.error;
    data = found.data;
  } catch {
    console.error('secretary_lookup_failed: sending without a reply-to');
    return result;
  }

  const rows = ((data ?? []) as OfficialRow[])
    .slice()
    .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
  for (const row of rows) {
    if (result.get(row.show_id)) continue;
    // A soft-deleted person keeps their show_officials row; the premium skips them too.
    if (row.people?.deleted_at) continue;
    const address = usable(row.people?.email);
    if (address) result.set(row.show_id, address);
  }
  return result;
}

export async function resolveSecretaryEmail(
  supabase: SecretaryLookupClient,
  showId: string,
  columnEmail: string | null | undefined
): Promise<string | null> {
  const found = await resolveSecretaryEmails(supabase, [
    { id: showId, secretary_email: columnEmail },
  ]);
  return found.get(showId) ?? null;
}
