import { describe, expect, it, vi } from 'vitest';

import {
  assertSendResultsAuthorization,
  deriveResultsAddresses,
  type SendResultsSupabaseClient,
} from './authz';
import { SHOW_RULE_CASES, showRuleClient } from '../_shared/testing/showStaffRule';

function chain<T>(data: T, error: unknown = null) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    maybeSingle: vi.fn(async () => ({ data, error })),
    then: undefined as never,
  };
  query.then = ((resolve: (value: { data: T; error: unknown }) => unknown) =>
    Promise.resolve({ data, error }).then(resolve)) as never;
  return query;
}

// A `from` mock that answers shows / people. Any user_roles read is a failure: the show rule
// is the database's (MYK9-2633).
function makeFrom(opts: {
  show: { id: string; club_id: string | null; secretary_email: string | null; clubs?: unknown };
  callerEmail?: string | null;
}) {
  return vi.fn((table: string) => {
    if (table === 'shows') return chain(opts.show);
    if (table === 'people') return chain({ email: opts.callerEmail ?? null });
    throw new Error(`unexpected table ${table}`);
  });
}

describe('send-results address derivation', () => {
  it('derives cc/reply-to from the show record, ignoring body-supplied values', () => {
    // The helper only accepts the show record + the caller's own email — a
    // body-supplied secretaryEmail has no path into the result.
    expect(deriveResultsAddresses({ secretary_email: 'secretary@bckc.org' }, null)).toEqual({
      secretaryEmail: 'secretary@bckc.org',
    });
  });

  it('falls back to the caller email when the show has no secretary email', () => {
    // Most app-created shows have a null secretary_email; the caller's own
    // (server-resolved) email preserves the reply-to-submitter behavior.
    expect(deriveResultsAddresses({ secretary_email: null }, 'caller@club.org')).toEqual({
      secretaryEmail: 'caller@club.org',
    });
    expect(deriveResultsAddresses({ secretary_email: '   ' }, 'caller@club.org')).toEqual({
      secretaryEmail: 'caller@club.org',
    });
  });

  it('prefers the show secretary email over the caller email', () => {
    expect(deriveResultsAddresses({ secretary_email: 'sec@club.org' }, 'caller@club.org')).toEqual({
      secretaryEmail: 'sec@club.org',
    });
  });

  it('returns null when neither the show nor the caller has an email', () => {
    expect(deriveResultsAddresses({ secretary_email: null }, null)).toEqual({
      secretaryEmail: null,
    });
    expect(deriveResultsAddresses({ secretary_email: '  ' }, '  ')).toEqual({
      secretaryEmail: null,
    });
  });
});

describe('assertSendResultsAuthorization', () => {
  const approvedClub = { is_demo: false, authorized_at: '2026-01-01T00:00:00Z' };
  const show = {
    id: 'show-1',
    club_id: 'club-1',
    secretary_email: 'sec@club.org',
    clubs: approvedClub,
  };

  it.each(SHOW_RULE_CASES)(
    "obeys the server's show rule for $who (allowed: $allowed)",
    async ({ allowed }) => {
      const callerClient = showRuleClient(allowed);
      const result = assertSendResultsAuthorization({
        supabase: {
          from: makeFrom({ show, callerEmail: 'caller@club.org' }),
        } as unknown as SendResultsSupabaseClient,
        callerClient,
        user: { id: 'caller' },
        showId: 'show-1',
      });

      if (allowed) {
        await expect(result).resolves.toEqual({ show, callerEmail: 'caller@club.org' });
      } else {
        await expect(result).rejects.toThrow('Forbidden: secretary or admin role required');
      }
      expect(callerClient.calls).toEqual([
        { fn: 'can_manage_show', args: { check_show_id: 'show-1' } },
      ]);
    }
  );

  it('fails closed when the show rule cannot be checked', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      assertSendResultsAuthorization({
        supabase: { from: makeFrom({ show }) } as unknown as SendResultsSupabaseClient,
        callerClient: showRuleClient({ error: { message: 'down' } }),
        user: { id: 'caller' },
        showId: 'show-1',
      })
    ).rejects.toThrow('Failed to verify results authorization');
    spy.mockRestore();
  });

  it.each([
    ['not approved', { is_demo: false, authorized_at: null }],
    ['missing', null],
  ])('refuses a show whose club is %s (MYK9-3435)', async (_label, clubs) => {
    await expect(
      assertSendResultsAuthorization({
        supabase: {
          from: makeFrom({ show: { ...show, clubs } }),
        } as unknown as SendResultsSupabaseClient,
        callerClient: showRuleClient(true),
        user: { id: 'caller' },
        showId: 'show-1',
      })
    ).rejects.toThrow("myK9Show hasn't approved this club yet");
  });

  it('reads and returns the show club is_demo flag for the test-club refusal', async () => {
    const showQuery = chain({
      id: 'show-1',
      club_id: 'club-1',
      secretary_email: null,
      clubs: { ...approvedClub, is_demo: true },
    });
    const from = vi.fn((table: string) => (table === 'shows' ? showQuery : chain({ email: null })));

    const result = await assertSendResultsAuthorization({
      supabase: { from } as unknown as SendResultsSupabaseClient,
      callerClient: showRuleClient(true),
      user: { id: 'sec-user' },
      showId: 'show-1',
    });

    expect(showQuery.select).toHaveBeenCalledWith(
      expect.stringContaining('clubs(is_demo, authorized_at)')
    );
    expect(result.show.clubs).toEqual({ ...approvedClub, is_demo: true });
  });

  it('returns 404 for an unknown show without asking the rule', async () => {
    const callerClient = showRuleClient(true);
    await expect(
      assertSendResultsAuthorization({
        supabase: {
          from: vi.fn(() => chain(null)),
        } as unknown as SendResultsSupabaseClient,
        callerClient,
        user: { id: 'caller' },
        showId: 'missing',
      })
    ).rejects.toThrow('Show not found');
    expect(callerClient.calls).toEqual([]);
  });

  it('rejects an unauthenticated caller (fail closed)', async () => {
    await expect(
      assertSendResultsAuthorization({
        supabase: { from: vi.fn() } as unknown as SendResultsSupabaseClient,
        callerClient: showRuleClient(true),
        user: undefined,
        showId: 'show-1',
      })
    ).rejects.toThrow('Unauthorized');
  });
});
