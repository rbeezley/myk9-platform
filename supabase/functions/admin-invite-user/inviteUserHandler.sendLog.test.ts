// @vitest-environment node
// MYK9-2559: the email_log record of each admin send, the confirmation copy, and the
// shared "already sent" window. The wider invite behaviour is in inviteUserHandler.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { inviteUserHandler, type InviteUserDeps } from './inviteUserHandler.ts';
import { ADMIN_SEND_WINDOW_MS } from '../_shared/adminSendWindow.ts';
import { sendResendEmailWithRetry, type ResendEmailRequestInit } from '../_shared/resendEmail.ts';

function chain<T>(data: T, error: unknown = null) {
  const query: Record<string, unknown> = {};
  const self = () => query as unknown;
  query.select = vi.fn(self);
  query.eq = vi.fn(self);
  query.is = vi.fn(self);
  query.or = vi.fn(self);
  query.ilike = vi.fn(self);
  query.order = vi.fn(self);
  query.limit = vi.fn(self);
  query.single = vi.fn(async () => ({ data, error }));
  query.maybeSingle = vi.fn(async () => ({ data, error }));
  query.then = ((resolve: (value: { data: T; error: unknown }) => unknown) =>
    Promise.resolve({ data, error }).then(resolve)) as never;
  return query;
}

interface MockOptions {
  targetPerson?: { auth_user_id: string | null; email?: string | null } | null;
  identityUser?: {
    email: string;
    last_sign_in_at?: string | null;
    email_confirmed_at?: string | null;
    invited_at?: string | null;
  } | null;
  /** A send already on record for this person. */
  lastSend?: {
    created_at: string;
    email_type: string;
    recipient_email?: string;
    related_id?: string;
  } | null;
  /** The address is already in Auth, so an `invite` link is refused (the unlinked-person fallback). */
  alreadyRegistered?: boolean;
  /**
   * The first `invite` link really creates the identity and links the person to it, as
   * GoTrue and handle_new_user do: the identity state changes between consecutive calls.
   */
  inviteCreatesIdentity?: boolean;
}

function makeSupabase(opts: MockOptions = {}) {
  let targetPerson = opts.targetPerson ?? null;
  let identityUser = opts.identityUser ?? null;
  const generateLink = vi.fn(async (args: Record<string, unknown>) => {
    if (opts.alreadyRegistered && args.type === 'invite') {
      return { data: null, error: { code: 'email_exists', message: 'already registered' } };
    }
    if (opts.inviteCreatesIdentity && args.type === 'invite' && !identityUser) {
      identityUser = {
        email: String(args.email),
        email_confirmed_at: null,
        invited_at: new Date().toISOString(),
      };
      targetPerson = { auth_user_id: 'auth-new' };
    }
    return {
      data: {
        properties: { action_link: 'https://gotrue.test/verify', hashed_token: 'hash-abc' },
      },
      error: null,
    };
  });
  const getUserById = vi.fn(async () => ({
    data: { user: identityUser },
    error: null,
  }));
  // A real little log, so consecutive requests see each other's sends.
  const logRows: Array<{
    created_at: string;
    email_type: string;
    related_id: string | null;
    recipient_email: string;
  }> = opts.lastSend
    ? [{ recipient_email: 'pat@example.test', related_id: 'person-1', ...opts.lastSend }]
    : [];
  const insert = vi.fn(async (row: Record<string, unknown>) => {
    logRows.push({
      created_at: new Date().toISOString(),
      email_type: String(row.email_type),
      related_id: (row.related_id as string | null) ?? null,
      recipient_email: String(row.recipient_email),
    });
    return { error: null };
  });

  const from = vi.fn((table: string) => {
    if (table === 'people') {
      // The caller is read by auth_user_id; the target person by id.
      const query = chain(null);
      let column = '';
      query.eq = vi.fn((name: string) => {
        column = name;
        return query;
      });
      const resolve = async () => ({
        data: column === 'auth_user_id' ? { id: 'caller-1' } : targetPerson,
        error: null,
      });
      query.single = vi.fn(resolve);
      query.maybeSingle = vi.fn(resolve);
      return query;
    }
    if (table === 'user_roles') return chain([{ role: { name: 'site_admin' } }]);
    if (table === 'email_log') {
      const query = chain(null);
      let type: string | null = null;
      let recipient: string | null = null;
      let person: string | null = null;
      query.eq = vi.fn((column: string, value: string) => {
        if (column === 'email_type') type = value;
        if (column === 'related_id') person = value;
        return query;
      });
      // Case-insensitive match on the recipient, as the real query does.
      query.ilike = vi.fn((_column: string, value: string) => {
        recipient = value.toLowerCase();
        return query;
      });
      query.maybeSingle = vi.fn(async () => {
        const newestFirst = [...logRows]
          .reverse()
          .filter(row => !person || row.related_id === person)
          .filter(row => !type || row.email_type === type)
          .filter(row => !recipient || row.recipient_email.toLowerCase() === recipient)
          .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
        return { data: newestFirst[0] ?? null, error: null };
      });
      query.insert = insert;
      return query;
    }
    throw new Error(`unexpected table ${table}`);
  });

  return {
    // MYK9-3754: no unconfirmed sign-up waits for these people.
    supabase: {
      from,
      rpc: vi.fn(async () => ({ data: null, error: null })),
      auth: { admin: { generateLink, getUserById } },
    },
    generateLink,
    insert,
  };
}

function makeDeps(overrides: Partial<InviteUserDeps> = {}) {
  const sendEmail = vi.fn(async (_init: ResendEmailRequestInit) => ({
    ok: true,
    status: 200,
    text: async () => '',
    json: async () => ({ id: 'resend-msg-9' }),
  }));
  const deps = {
    resendApiKey: 'test-key',
    siteUrl: 'https://app.test',
    fromEmail: 'myK9Show <notifications@myk9show.com>',
    sendEmail,
    ...overrides,
  } as unknown as InviteUserDeps;
  return { deps, sendEmail };
}

function reqSignedIn(ageSeconds: number): Request {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const timestamp = Math.floor(Date.now() / 1000) - ageSeconds;
  const token = `${b64({ alg: 'HS256' })}.${b64({ sub: 'caller', amr: [{ method: 'password', timestamp }] })}.sig`;
  return new Request('https://example.test', { headers: { Authorization: `Bearer ${token}` } });
}

function invoke(supabase: unknown, deps: InviteUserDeps, body: Record<string, unknown>) {
  return inviteUserHandler(
    { req: reqSignedIn(10), body, user: { id: 'auth-caller' }, supabase } as never,
    deps
  );
}

const PERSON_BODY = { email: 'pat@example.test', personId: 'person-1' };
// An invitation nobody accepted: GoTrue set invited_at and she has no password of her own.
const INVITED_NEVER_ACCEPTED = {
  email: 'pat@example.test',
  email_confirmed_at: null,
  invited_at: '2026-11-20T00:00:00Z',
};
// Signed up herself and never confirmed: she chose a password, and no invited_at is set.
const SELF_SIGNUP_UNCONFIRMED = { email: 'pat@example.test', email_confirmed_at: null };
const CONFIRMED = { email: 'pat@example.test', email_confirmed_at: '2026-11-01T00:00:00Z' };

afterEach(() => {
  vi.useRealTimers();
});

describe('inviteUserHandler: a person is required', () => {
  it('refuses a request without personId with a 400, before any lookup, link or send', async () => {
    const { supabase, generateLink } = makeSupabase();
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, { email: 'pat@example.test' })).rejects.toMatchObject({
      status: 400,
      code: 'person_required',
      message: 'Choose the person to invite. Create or open their record first.',
    });
    expect(supabase.from).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('inviteUserHandler: send log and copy', () => {
  it('sends an invitation again to an invited identity that never accepted, logged as admin_invitation', async () => {
    const { supabase, insert, generateLink } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: INVITED_NEVER_ACCEPTED,
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'invited',
    });

    expect(generateLink).toHaveBeenCalledWith(expect.objectContaining({ type: 'invite' }));
    const payload = JSON.parse(sendEmail.mock.calls[0][0].body);
    expect(payload.subject).toBe("You've been invited to myK9Show");
    expect(payload.html).toContain('Accept invitation');
    expect(payload.html).not.toContain('Confirm your email');
    expect(payload.tags).toEqual([{ name: 'myk9_email_type', value: 'admin_invitation' }]);
    expect(insert).toHaveBeenCalledWith({
      recipient_email: 'pat@example.test',
      email_type: 'admin_invitation',
      related_id: 'person-1',
      resend_message_id: 'resend-msg-9',
      status: 'sent',
    });
  });

  it('promises no link lifetime in any invitation or sign-in email', async () => {
    for (const identityUser of [INVITED_NEVER_ACCEPTED, CONFIRMED]) {
      const { supabase } = makeSupabase({
        targetPerson: { auth_user_id: 'auth-t' },
        identityUser,
      });
      const { deps, sendEmail } = makeDeps();

      await invoke(supabase, deps, PERSON_BODY);

      const { html } = JSON.parse(sendEmail.mock.calls[0][0].body);
      expect(html).not.toMatch(/24[- ]hours?/);
      expect(html).not.toContain('expires');
      expect(html).toContain('works once.');
    }
  });

  it('sends nothing to an unconfirmed self-signup and says to use the password reset', async () => {
    const { supabase, insert, generateLink } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: SELF_SIGNUP_UNCONFIRMED,
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toEqual({
      ok: false,
      outcome: 'use_password_reset',
    });
    // force does not override it: the send would wipe her password.
    await expect(invoke(supabase, deps, { ...PERSON_BODY, force: true })).resolves.toEqual({
      ok: false,
      outcome: 'use_password_reset',
    });

    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('refuses the same way in a bulk run', async () => {
    const { supabase, generateLink, insert } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: SELF_SIGNUP_UNCONFIRMED,
    });
    const { deps, sendEmail } = makeDeps();

    await expect(
      invoke(supabase, deps, { ...PERSON_BODY, onlyIfNeverSignedIn: true })
    ).resolves.toEqual({ ok: false, outcome: 'use_password_reset' });
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('sends the sign-in link to a confirmed identity and logs admin_signin_link', async () => {
    const { supabase, insert, generateLink } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: CONFIRMED,
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'reinvited',
    });

    expect(generateLink).toHaveBeenCalledWith(expect.objectContaining({ type: 'magiclink' }));
    const payload = JSON.parse(sendEmail.mock.calls[0][0].body);
    expect(payload.subject).toBe('Your sign-in link for myK9Show');
    expect(payload.html).toContain('Sign in');
    expect(payload.html).not.toContain('Accept invitation');
    expect(payload.html).not.toContain('choose your password');
    expect(payload.html).not.toContain('invited');
    expect(payload.tags).toEqual([{ name: 'myk9_email_type', value: 'admin_signin_link' }]);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ email_type: 'admin_signin_link', related_id: 'person-1' })
    );
  });

  it('logs a first invitation as admin_invitation against the person', async () => {
    const { supabase, insert } = makeSupabase({
      targetPerson: { auth_user_id: null, email: 'pat@example.test' },
    });
    const { deps, sendEmail } = makeDeps();

    await invoke(supabase, deps, PERSON_BODY);

    const payload = JSON.parse(sendEmail.mock.calls[0][0].body);
    expect(payload.tags).toEqual([{ name: 'myk9_email_type', value: 'admin_invitation' }]);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ email_type: 'admin_invitation', related_id: 'person-1' })
    );
  });

  it('gives every minted link its own Idempotency-Key, so a forced send is never replayed', async () => {
    const { supabase } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: CONFIRMED,
    });
    const { deps, sendEmail } = makeDeps();

    await invoke(supabase, deps, { ...PERSON_BODY, force: true });
    await invoke(supabase, deps, { ...PERSON_BODY, force: true });

    const keys = sendEmail.mock.calls.map(
      call => (call[0].headers as Record<string, string>)['Idempotency-Key']
    );
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('reuses one send key across the delivery retries of that email', async () => {
    const { supabase } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: CONFIRMED,
    });
    const responses = [
      { ok: false, status: 503, text: async () => 'busy', headers: new Headers() },
      {
        ok: true,
        status: 200,
        text: async () => '',
        json: async () => ({ id: 'resend-msg-9' }),
        headers: new Headers(),
      },
    ];
    const fetchImpl = vi.fn(async (_url: unknown, _init: unknown) => responses.shift() as never);
    const { deps } = makeDeps({
      sendEmail: init =>
        sendResendEmailWithRetry(init, { fetchImpl: fetchImpl as never, sleep: async () => {} }),
    });

    await invoke(supabase, deps, PERSON_BODY);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const keyOf = (call: unknown[]) =>
      ((call[1] as RequestInit).headers as Record<string, string>)['Idempotency-Key'];
    expect(keyOf(fetchImpl.mock.calls[0])).toBeTruthy();
    expect(keyOf(fetchImpl.mock.calls[1])).toBe(keyOf(fetchImpl.mock.calls[0]));
  });
});

describe('inviteUserHandler: the already-sent window', () => {
  // Round 6 P2: the first run links the identity, so the second run sees an invited identity,
  // not a person with none. Both runs must read the same send type.
  it('a second invite call after the first linked the identity returns already_sent', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const { supabase, generateLink, insert } = makeSupabase({
      targetPerson: { auth_user_id: null, email: 'pat@example.test' },
      inviteCreatesIdentity: true,
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'invited',
    });
    const linksAfterFirst = generateLink.mock.calls.length;
    vi.setSystemTime(new Date(Date.now() + 60 * 1000));

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      ok: true,
      outcome: 'already_sent',
    });
    expect(generateLink).toHaveBeenCalledTimes(linksAfterFirst);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(1);

    // After the window the invitation goes out again.
    vi.setSystemTime(new Date(Date.now() + ADMIN_SEND_WINDOW_MS));
    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'invited',
    });
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('returns already_sent inside 10 minutes and sends nothing', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const sentAt = new Date(Date.now() - 3 * 60 * 1000).toISOString();
    const { supabase, generateLink, insert } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: CONFIRMED,
      lastSend: { created_at: sentAt, email_type: 'admin_signin_link' },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toEqual({
      ok: true,
      outcome: 'already_sent',
      sentAt,
    });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('sends again after 10 minutes', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const sentAt = new Date(Date.now() - ADMIN_SEND_WINDOW_MS - 1000).toISOString();
    const { supabase } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: CONFIRMED,
      lastSend: { created_at: sentAt, email_type: 'admin_signin_link' },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'reinvited',
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  // The server never judges whether the earlier link still works: the admin can send again.
  it('force sends inside the window, and the same request without force is already_sent', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const sentAt = new Date(Date.now() - 60 * 1000).toISOString();
    const { supabase, insert } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: CONFIRMED,
      lastSend: { created_at: sentAt, email_type: 'admin_signin_link' },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'already_sent',
    });
    expect(sendEmail).not.toHaveBeenCalled();

    await expect(invoke(supabase, deps, { ...PERSON_BODY, force: true })).resolves.toMatchObject({
      outcome: 'reinvited',
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ email_type: 'admin_signin_link' })
    );
  });

  // One field differs at a time: person, type, recipient. Each recent row must NOT suppress.
  it.each([
    { label: 'a different person', differs: { related_id: 'person-2' } },
    { label: 'a different type', differs: { email_type: 'admin_password_reset' } },
    { label: 'a different recipient', differs: { recipient_email: 'someone.else@example.test' } },
  ])('a recent row for $label does not suppress', async ({ differs }) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const { supabase } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: CONFIRMED,
      lastSend: {
        created_at: new Date(Date.now() - 60 * 1000).toISOString(),
        email_type: 'admin_signin_link',
        recipient_email: 'pat@example.test',
        related_id: 'person-1',
        ...differs,
      },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'reinvited',
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('a recent row with the same person, type and recipient suppresses', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const { supabase, generateLink } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: CONFIRMED,
      lastSend: {
        created_at: new Date(Date.now() - 60 * 1000).toISOString(),
        email_type: 'admin_signin_link',
        recipient_email: 'pat@example.test',
        related_id: 'person-1',
      },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'already_sent',
    });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
  });

  it('does not suppress a send to a different recipient address', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const { supabase } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: CONFIRMED,
      lastSend: {
        created_at: new Date(Date.now() - 60 * 1000).toISOString(),
        email_type: 'admin_signin_link',
        recipient_email: 'old.address@example.test',
      },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'reinvited',
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('matches the recipient case-insensitively', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const { supabase } = makeSupabase({
      targetPerson: { auth_user_id: 'auth-t' },
      identityUser: CONFIRMED,
      lastSend: {
        created_at: new Date(Date.now() - 60 * 1000).toISOString(),
        email_type: 'admin_signin_link',
        recipient_email: 'PAT@Example.test',
      },
    });
    const { deps } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'already_sent',
    });
  });

  it('checks the sign-in window for an unlinked person whose address is already in Auth', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const { supabase, generateLink, insert } = makeSupabase({
      targetPerson: { auth_user_id: null, email: 'pat@example.test' },
      alreadyRegistered: true,
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'reinvited',
    });
    const linkCallsAfterFirst = generateLink.mock.calls.length;
    vi.setSystemTime(new Date(Date.now() + 60 * 1000));

    await expect(invoke(supabase, deps, PERSON_BODY)).resolves.toMatchObject({
      outcome: 'already_sent',
    });
    expect(generateLink).toHaveBeenCalledTimes(linkCallsAfterFirst);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ email_type: 'admin_signin_link', related_id: 'person-1' })
    );
  });
});
