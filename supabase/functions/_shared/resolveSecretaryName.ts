// MYK9-2801: the name an exhibitor email is signed with. The show's first-named trial secretary
// (show_officials, role 'secretary': the Personnel tab, and the name the entry blank prints), then
// the signed-in sender's profile name, then none. Read on the server; a failed lookup is never
// fatal: the email just goes out unsigned by name.

export interface SecretaryNameClient {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): PromiseLike<{ data: unknown; error: unknown }>;
    };
  };
}

interface NamedPerson {
  first_name?: string | null;
  last_name?: string | null;
}

interface OfficialNameRow {
  created_at?: string | null;
  people: (NamedPerson & { deleted_at?: string | null }) | null;
}

function fullName(person: NamedPerson | null | undefined): string | null {
  const name = `${person?.first_name ?? ''} ${person?.last_name ?? ''}`.trim();
  return name || null;
}

export async function resolveSecretaryName(
  supabase: SecretaryNameClient,
  showId: string,
  senderAuthUserId: string
): Promise<string | null> {
  try {
    const official = await supabase
      .from('show_officials')
      .select('created_at, role, people:person_id(first_name, last_name, deleted_at)')
      .eq('show_id', showId);
    if (official.error) throw official.error;
    const rows = ((official.data ?? []) as Array<OfficialNameRow & { role?: string | null }>)
      .filter(row => row.role === 'secretary' && !row.people?.deleted_at)
      .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
    for (const row of rows) {
      const name = fullName(row.people);
      if (name) return name;
    }

    const sender = await supabase
      .from('people')
      .select('first_name, last_name')
      .eq('auth_user_id', senderAuthUserId);
    if (sender.error) throw sender.error;
    const [person] = (sender.data ?? []) as NamedPerson[];
    return fullName(person);
  } catch {
    console.error('secretary_name_lookup_failed: sending without a name');
    return null;
  }
}
