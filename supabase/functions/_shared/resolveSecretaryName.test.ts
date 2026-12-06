// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { resolveSecretaryName, type SecretaryNameClient } from './resolveSecretaryName';

function client(tables: Record<string, { data: unknown; error?: unknown }>): SecretaryNameClient {
  return {
    from: (table: string) => ({
      select: () => ({
        eq: () =>
          Promise.resolve({ data: tables[table]?.data ?? [], error: tables[table]?.error ?? null }),
      }),
    }),
  };
}

const official = (
  role: string,
  first: string,
  last: string,
  created_at: string,
  deleted_at: string | null = null
) => ({
  role,
  created_at,
  people: { first_name: first, last_name: last, deleted_at },
});

describe('resolveSecretaryName (MYK9-2801)', () => {
  it('uses the first-named secretary on the show', async () => {
    const supabase = client({
      show_officials: {
        data: [
          official('chairman', 'Chip', 'Chair', '2026-01-01'),
          official('secretary', 'Second', 'Person', '2026-02-02'),
          official('secretary', 'Jordan', 'Ellis', '2026-01-02'),
        ],
      },
    });
    await expect(resolveSecretaryName(supabase, 'show-1', 'user-1')).resolves.toBe('Jordan Ellis');
  });

  it('skips a removed person and falls back to the sender profile', async () => {
    const supabase = client({
      show_officials: {
        data: [official('secretary', 'Gone', 'Person', '2026-01-01', '2026-03-01')],
      },
      people: { data: [{ first_name: 'Sam', last_name: 'Sender' }] },
    });
    await expect(resolveSecretaryName(supabase, 'show-1', 'user-1')).resolves.toBe('Sam Sender');
  });

  it('returns null when nothing is found or the lookup fails', async () => {
    await expect(resolveSecretaryName(client({}), 'show-1', 'user-1')).resolves.toBeNull();
    const failing = client({ show_officials: { data: null, error: new Error('boom') } });
    await expect(resolveSecretaryName(failing, 'show-1', 'user-1')).resolves.toBeNull();
  });
});
