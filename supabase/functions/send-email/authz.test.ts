// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import {
  assertSendEmailAuthorization,
  assertSendEmailRateLimit,
  type SendEmailSupabaseClient,
} from './authz';
import { SHOW_RULE_CASES, showRuleClient } from '../_shared/testing/showStaffRule';

function chain<T>(data: T, error: unknown = null) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    maybeSingle: vi.fn(async () => ({ data, error })),
    then: undefined as never,
  };
  query.then = ((resolve: (value: { data: T; error: unknown }) => unknown) =>
    Promise.resolve({ data, error }).then(resolve)) as never;
  return query;
}

describe('send-email authorization helpers', () => {
  it.each(['entry_confirmation', 'payment_receipt', 'welcome', 'waitlist_offer', 'unknown'])(
    'rejects unsupported %s before recipient queries',
    async type => {
      const from = vi.fn();
      await expect(
        assertSendEmailAuthorization({
          supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
          callerClient: showRuleClient(true),
          user: { id: 'caller-user' },
          data: { type },
        })
      ).rejects.toMatchObject({ status: 400, message: 'Unsupported email type' });
      expect(from).not.toHaveBeenCalled();
    }
  );

  const oneOwnerRegistration = {
    id: 'registration-1',
    show: { id: 'show-1', club_id: 'club-1', clubs: { authorized_at: '2026-01-01T00:00:00Z' } },
    entries: [
      { id: 'entry-1', dog: { owner_id: 'p-1', owner: { id: 'p-1', email: 'ex@example.com' } } },
    ],
  };

  // MYK9-2633: the server's show rule decides, so the club admin (R3-a) may send too.
  it.each(SHOW_RULE_CASES)(
    "obeys the server's show rule for $who (allowed: $allowed)",
    async ({ allowed }) => {
      const callerClient = showRuleClient(allowed);
      const result = assertSendEmailAuthorization({
        supabase: {
          from: vi.fn((table: string) => {
            if (table === 'enrollments') return chain(oneOwnerRegistration);
            throw new Error(`unexpected table ${table}`);
          }),
          rpc: vi.fn(),
        } as unknown as SendEmailSupabaseClient,
        callerClient,
        user: { id: 'caller' },
        data: {
          type: 'entry_decision',
          registrationId: 'registration-1',
          to: 'ex@example.com',
          entries: [{ entryId: 'entry-1' }],
        },
      });
      if (allowed) {
        await expect(result).resolves.toMatchObject({
          registration: { exhibitorEmail: 'ex@example.com' },
        });
      } else {
        await expect(result).rejects.toMatchObject({
          status: 403,
          message: 'Forbidden: show official role required',
        });
      }
      expect(callerClient.calls).toEqual([
        { fn: 'can_manage_show', args: { check_show_id: 'show-1' } },
      ]);
    }
  );

  it('fails closed when the show rule cannot be checked', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      assertSendEmailAuthorization({
        supabase: {
          from: vi.fn(() => chain(oneOwnerRegistration)),
          rpc: vi.fn(),
        } as unknown as SendEmailSupabaseClient,
        callerClient: showRuleClient({ error: { message: 'down' } }),
        user: { id: 'caller' },
        data: { type: 'entry_decision', registrationId: 'registration-1' },
      })
    ).rejects.toMatchObject({ status: 500, message: 'Failed to verify email authorization' });
    spy.mockRestore();
  });

  it('denies an exhibitor with no show role before Resend can be invoked', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'enrollments') {
        return chain({
          id: 'registration-1',
          show: {
            id: 'show-1',
            club_id: 'club-1',
            clubs: { authorized_at: '2026-01-01T00:00:00Z' },
          },
        });
      }
      throw new Error(`unexpected table ${table}`);
    });

    await expect(
      assertSendEmailAuthorization({
        supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
        callerClient: showRuleClient(false),
        user: { id: 'exhibitor-user' },
        data: { type: 'entry_decision', registrationId: 'registration-1' },
      })
    ).rejects.toThrow('Forbidden: show official role required');
  });

  it('allows a secretary of the show to send, resolving the exhibitor email from the dog owner', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'enrollments') {
        return chain({
          id: 'registration-1',
          show: {
            id: 'show-1',
            name: 'Fall Trial',
            start_date: '2026-12-07T00:00:00+00:00',
            end_date: '2026-12-07T00:00:00+00:00',
            club_id: 'club-1',
            clubs: { authorized_at: '2026-01-01T00:00:00Z' },
            cc_secretary_on_exhibitor_emails: true,
            secretary_email: 'sec@example.com',
          },
          entries: [
            {
              id: 'entry-1',
              dog: { owner_id: 'p-1', owner: { id: 'p-1', email: 'exhibitor@example.com' } },
            },
          ],
        });
      }
      throw new Error(`unexpected table ${table}`);
    });

    await expect(
      assertSendEmailAuthorization({
        supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
        callerClient: showRuleClient(true),
        user: { id: 'secretary-user' },
        data: {
          type: 'entry_decision',
          registrationId: 'registration-1',
          to: 'exhibitor@example.com',
          entries: [{ entryId: 'entry-1' }],
        },
      })
    ).resolves.toEqual({
      type: 'entry_decision',
      registration: {
        exhibitorEmail: 'exhibitor@example.com',
        show: {
          id: 'show-1',
          name: 'Fall Trial',
          startDate: '2026-12-07T00:00:00+00:00',
          endDate: '2026-12-07T00:00:00+00:00',
          ccSecretaryOnExhibitorEmails: true,
          secretaryEmail: 'sec@example.com',
        },
      },
    });
  });

  async function authorizeWith(
    registration: unknown,
    entryIds: string[] = ['entry-1'],
    to?: string
  ) {
    const from = vi.fn((table: string) => {
      if (table === 'enrollments') return chain(registration);
      throw new Error(`unexpected table ${table}`);
    });
    return await assertSendEmailAuthorization({
      supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
      callerClient: showRuleClient(true),
      user: { id: 'secretary-user' },
      data: {
        type: 'entry_decision',
        registrationId: 'registration-1',
        ...(to !== undefined && { to }),
        entries: entryIds.map(entryId => ({ entryId })),
      },
    });
  }

  const ownedBy = (id: string, ownerId: string, email: string | null) => ({
    id,
    dog: { owner_id: ownerId, owner: { id: ownerId, email } },
  });
  // MYK9-2506: Owen and Olive each own a dog on one entry form that Hannah handles.
  const twoOwnerForm = {
    id: 'registration-1',
    show: { id: 'show-1', club_id: 'club-1', clubs: { authorized_at: '2026-01-01T00:00:00Z' } },
    handler: { email: 'handler@example.com' },
    entries: [
      ownedBy('entry-owen', 'p-owen', 'owen@example.com'),
      ownedBy('entry-olive', 'p-olive', 'olive@example.com'),
    ],
  };

  it('addresses the dog owner, not the handler, when they differ (MYK9-2506)', async () => {
    const result = await authorizeWith(
      {
        ...twoOwnerForm,
        entries: [ownedBy('entry-1', 'p-owner', 'owner@example.com')],
      },
      ['entry-1'],
      'owner@example.com'
    );
    expect(result).toMatchObject({ registration: { exhibitorEmail: 'owner@example.com' } });
  });

  it("addresses each owner's email to that owner on a two-owner form", async () => {
    await expect(
      authorizeWith(twoOwnerForm, ['entry-owen'], 'owen@example.com')
    ).resolves.toMatchObject({
      registration: { exhibitorEmail: 'owen@example.com' },
    });
    await expect(
      authorizeWith(twoOwnerForm, ['entry-olive'], ' Olive@Example.com ')
    ).resolves.toMatchObject({
      registration: { exhibitorEmail: 'olive@example.com' },
    });
  });

  // The dialog was written for the owner it addressed; a changed owner or address means reload.
  it('refuses an email whose addressed owner is no longer the live owner', async () => {
    await expect(
      authorizeWith(twoOwnerForm, ['entry-owen'], 'olive@example.com')
    ).rejects.toMatchObject({ status: 400, code: 'stale_request' });
    await expect(authorizeWith(twoOwnerForm, ['entry-owen'])).rejects.toMatchObject({
      status: 400,
      code: 'stale_request',
    });
  });

  it("refuses one email listing two owners' dogs", async () => {
    await expect(authorizeWith(twoOwnerForm, ['entry-owen', 'entry-olive'])).rejects.toMatchObject({
      status: 400,
      code: 'several_owners',
    });
  });

  it('refuses an entry that is not on the form', async () => {
    await expect(authorizeWith(twoOwnerForm, ['entry-elsewhere'])).rejects.toMatchObject({
      status: 400,
      message: 'Entries do not belong to this registration',
    });
  });

  // A request from a browser that predates entryIds names no entries.
  async function authorizeOldRequest(registration: unknown, entries?: Array<{ dogName: string }>) {
    const from = vi.fn((table: string) => {
      if (table === 'enrollments') return chain(registration);
      throw new Error(`unexpected table ${table}`);
    });
    return await assertSendEmailAuthorization({
      supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
      callerClient: showRuleClient(true),
      user: { id: 'secretary-user' },
      data: {
        type: 'entry_decision',
        registrationId: 'registration-1',
        ...(entries && { entries }),
      },
    });
  }

  // A tab opened before entryIds existed may describe entries the form no longer has, so a
  // request without ids is refused, even on a one-owner form, and the secretary reloads.
  it('refuses a request without entryIds, whatever the owners', async () => {
    const oneOwnerForm = {
      ...twoOwnerForm,
      entries: [
        ownedBy('entry-1', 'p-owen', 'owen@example.com'),
        ownedBy('entry-2', 'p-owen', 'owen@example.com'),
      ],
    };
    for (const form of [oneOwnerForm, twoOwnerForm]) {
      await expect(authorizeOldRequest(form)).rejects.toMatchObject({
        status: 400,
        code: 'stale_request',
      });
      await expect(authorizeOldRequest(form, [{ dogName: 'Ditto' }])).rejects.toMatchObject({
        status: 400,
        code: 'stale_request',
      });
      await expect(authorizeOldRequest(form, [])).rejects.toMatchObject({
        status: 400,
        code: 'stale_request',
      });
    }
  });

  it('refuses a list where only some entries carry an entryId', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'enrollments') return chain(twoOwnerForm);
      throw new Error(`unexpected table ${table}`);
    });
    await expect(
      assertSendEmailAuthorization({
        supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
        callerClient: showRuleClient(true),
        user: { id: 'secretary-user' },
        data: {
          type: 'entry_decision',
          registrationId: 'registration-1',
          entries: [{ entryId: 'entry-owen' }, {}],
        },
      })
    ).rejects.toMatchObject({ status: 400, code: 'stale_request' });
  });

  it('leaves the address unknown when the owner has none, even if the handler has one', async () => {
    const result = await authorizeWith({
      ...twoOwnerForm,
      entries: [ownedBy('entry-1', 'p-owner', null)],
    });
    expect(result).toMatchObject({ registration: { exhibitorEmail: null } });
  });

  it('rejects callers who exceed the per-user limiter', async () => {
    await expect(
      assertSendEmailRateLimit({
        supabase: {
          from: vi.fn(),
          rpc: vi.fn(async () => ({
            data: [{ allowed: false, message: 'Too many email sends' }],
            error: null,
          })),
        } as unknown as SendEmailSupabaseClient,
        userId: 'caller-user',
      })
    ).rejects.toThrow('Too many email sends');
  });
});
