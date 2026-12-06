// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  resolveSecretaryEmail,
  resolveSecretaryEmails,
  type SecretaryLookupClient,
} from './resolveSecretaryEmail.ts';

function client(result: { data?: unknown; error?: unknown }) {
  const calls: string[] = [];
  const supabase = {
    from(table: string) {
      calls.push(table);
      return {
        select: () => ({
          in: () => ({ eq: async () => ({ data: null, error: null, ...result }) }),
        }),
      };
    },
  } as SecretaryLookupClient;
  return { supabase, calls };
}

const official = (showId: string, email: string | null, createdAt: string, deleted = false) => ({
  show_id: showId,
  created_at: createdAt,
  people: { email, deleted_at: deleted ? '2026-01-01' : null },
});

describe('resolveSecretaryEmail (MYK9-2802)', () => {
  it('uses the show column without a lookup when it holds an address', async () => {
    const { supabase, calls } = client({});
    expect(await resolveSecretaryEmail(supabase, 's1', ' sec@club.org ')).toBe('sec@club.org');
    expect(calls).toEqual([]);
  });

  it('falls back to the first-named secretary with a usable address, skipping deleted people', async () => {
    const { supabase } = client({
      data: [
        official('s1', 'late@club.org', '2026-03-01'),
        official('s1', 'gone@club.org', '2026-01-01', true),
        official('s1', 'not-an-address', '2026-01-02'),
        official('s1', 'first@club.org', '2026-02-01'),
      ],
    });
    expect(await resolveSecretaryEmail(supabase, 's1', null)).toBe('first@club.org');
  });

  it('is null when no secretary is named or none has an address', async () => {
    expect(await resolveSecretaryEmail(client({ data: [] }).supabase, 's1', null)).toBeNull();
    expect(
      await resolveSecretaryEmail(
        client({ data: [official('s1', null, '2026-01-01')] }).supabase,
        's1',
        ''
      )
    ).toBeNull();
  });

  it('resolves several shows in one lookup', async () => {
    const { supabase, calls } = client({ data: [official('s2', 'b@club.org', '2026-01-01')] });
    const found = await resolveSecretaryEmails(supabase, [
      { id: 's1', secretary_email: 'a@club.org' },
      { id: 's2', secretary_email: null },
      { id: 's3' },
    ]);
    expect([...found]).toEqual([
      ['s1', 'a@club.org'],
      ['s2', 'b@club.org'],
      ['s3', null],
    ]);
    expect(calls).toEqual(['show_officials']);
  });

  it('never fails the send when the lookup fails: no reply-to, and the column still wins', async () => {
    const failing = client({ error: { message: 'boom' } }).supabase;
    expect(await resolveSecretaryEmail(failing, 's1', null)).toBeNull();
    expect(await resolveSecretaryEmail(failing, 's1', 'sec@club.org')).toBe('sec@club.org');
  });
});
