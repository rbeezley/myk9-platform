// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import {
  assertSendEmailAuthorization,
  assertSendEmailRateLimit,
  callerRoleAuthorizesEmailShow,
  SEND_EMAIL_CALLER_ROLE_SELECT,
  type SendEmailSupabaseClient,
} from './authz';

function chain<T>(data: T, error: unknown = null) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    or: vi.fn(() => query),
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
          user: { id: 'caller-user' },
          data: { type },
        })
      ).rejects.toMatchObject({ status: 400, message: 'Unsupported email type' });
      expect(from).not.toHaveBeenCalled();
    }
  );

  it('uses the denormalized user_roles auth_user_id role surface', () => {
    expect(SEND_EMAIL_CALLER_ROLE_SELECT).toContain('auth_user_id');
    expect(SEND_EMAIL_CALLER_ROLE_SELECT).not.toContain('people!inner');
  });

  it('authorizes site admins and scoped secretary roles for a show', () => {
    const show = { id: 'show-1', club_id: 'club-1' };

    expect(
      callerRoleAuthorizesEmailShow({ club_id: null, roles: { name: 'site_admin' } }, show)
    ).toBe(true);
    expect(
      callerRoleAuthorizesEmailShow({ club_id: 'club-1', roles: { name: 'secretary' } }, show)
    ).toBe(true);
    expect(
      callerRoleAuthorizesEmailShow(
        { show_id: 'show-1', club_id: 'club-2', roles: { name: 'trial_secretary' } },
        show
      )
    ).toBe(true);
    expect(
      callerRoleAuthorizesEmailShow({ club_id: 'club-2', roles: { name: 'secretary' } }, show)
    ).toBe(false);
  });

  it('denies an exhibitor with no show role before Resend can be invoked', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'enrollments') {
        return chain({ id: 'registration-1', show: { id: 'show-1', club_id: 'club-1' } });
      }
      if (table === 'user_roles') {
        return chain([]);
      }
      throw new Error(`unexpected table ${table}`);
    });

    await expect(
      assertSendEmailAuthorization({
        supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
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
            club_id: 'club-1',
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
      if (table === 'user_roles') {
        return chain([{ club_id: 'club-1', roles: { name: 'secretary' } }]);
      }
      throw new Error(`unexpected table ${table}`);
    });

    await expect(
      assertSendEmailAuthorization({
        supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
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
      if (table === 'user_roles')
        return chain([{ club_id: 'club-1', roles: { name: 'secretary' } }]);
      throw new Error(`unexpected table ${table}`);
    });
    return await assertSendEmailAuthorization({
      supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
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
    show: { id: 'show-1', club_id: 'club-1' },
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
      if (table === 'user_roles')
        return chain([{ club_id: 'club-1', roles: { name: 'secretary' } }]);
      throw new Error(`unexpected table ${table}`);
    });
    return await assertSendEmailAuthorization({
      supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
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
      if (table === 'user_roles')
        return chain([{ club_id: 'club-1', roles: { name: 'secretary' } }]);
      throw new Error(`unexpected table ${table}`);
    });
    await expect(
      assertSendEmailAuthorization({
        supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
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

  it('resolves the support_notification recipient to the ticket owner email, ignoring the caller', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'support_tickets') {
        return chain({ id: 'ticket-1', owner_id: 'owner-user' });
      }
      if (table === 'people') {
        return chain({ email: 'owner@example.com' });
      }
      throw new Error(`unexpected table ${table}`);
    });

    await expect(
      assertSendEmailAuthorization({
        supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
        user: { id: 'owner-user' },
        data: { type: 'support_notification', ticketId: 'ticket-1' },
      })
    ).resolves.toEqual({
      type: 'support_notification',
      ticket: { ownerEmail: 'owner@example.com' },
    });
  });

  it('resolves the support_notification recipient to the ticket owner email for a site-admin caller', async () => {
    const from = vi.fn((table: string) => {
      if (table === 'support_tickets') {
        return chain({ id: 'ticket-1', owner_id: 'owner-user' });
      }
      if (table === 'user_roles') {
        return chain([{ club_id: null, roles: { name: 'site_admin' } }]);
      }
      if (table === 'people') {
        return chain({ email: 'owner@example.com' });
      }
      throw new Error(`unexpected table ${table}`);
    });

    await expect(
      assertSendEmailAuthorization({
        supabase: { from, rpc: vi.fn() } as unknown as SendEmailSupabaseClient,
        user: { id: 'site-admin-user' },
        data: { type: 'support_notification', ticketId: 'ticket-1' },
      })
    ).resolves.toEqual({
      type: 'support_notification',
      ticket: { ownerEmail: 'owner@example.com' },
    });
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
