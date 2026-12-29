// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  generateResetLinkHandler,
  type GenerateResetLinkDeps,
} from './generateResetLinkHandler.ts';
import { ADMIN_SEND_WINDOW_MS } from '../_shared/adminSendWindow.ts';
import type { ResendEmailRequestInit } from '../_shared/resendEmail.ts';

// A Bearer request whose JWT says the caller signed in `ageSeconds` ago (MYK9-1208).
function reqSignedIn(ageSeconds: number): Request {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const timestamp = Math.floor(Date.now() / 1000) - ageSeconds;
  const token = `${b64({ alg: 'HS256' })}.${b64({ sub: 'caller', amr: [{ method: 'password', timestamp }] })}.sig`;
  return new Request('https://example.test', { headers: { Authorization: `Bearer ${token}` } });
}

function chain<T>(data: T, error: unknown = null) {
  const query: Record<string, unknown> = {};
  const self = () => query as unknown;
  query.select = vi.fn(self);
  query.eq = vi.fn(self);
  query.is = vi.fn(self);
  query.or = vi.fn(self);
  query.in = vi.fn(self);
  query.order = vi.fn(self);
  query.limit = vi.fn(self);
  query.single = vi.fn(async () => ({ data, error }));
  query.maybeSingle = vi.fn(async () => ({ data, error }));
  query.then = ((resolve: (value: { data: T; error: unknown }) => unknown) =>
    Promise.resolve({ data, error }).then(resolve)) as never;
  return query;
}

interface MockOptions {
  callerPerson?: { id: string } | null;
  rbacRoles?: Array<{ role: { name: string } | null }> | null;
  rbacError?: unknown;
  targetPerson?: { auth_user_id: string | null } | null;
  identityUser?: { id: string; email?: string | null; email_confirmed_at?: string | null } | null;
  /** The newest email_log row for this person and type, if any. */
  lastSend?: {
    created_at: string;
    email_type: string;
    recipient_email?: string;
    related_id?: string;
  } | null;
  logReadError?: unknown;
  /** The unconfirmed sign-up found for an unlinked person (MYK9-3754). */
  pendingSignUp?: string | null;
}

const CONFIRMED = {
  id: 'auth-target',
  email: 'identity@example.test',
  email_confirmed_at: '2026-11-01T00:00:00Z',
};

function makeSupabase(opts: MockOptions = {}) {
  const generateLink = vi.fn(async () => ({
    data: {
      properties: { action_link: 'https://gotrue.test/verify?token=raw', hashed_token: 'h1' },
    },
    error: null,
  }));
  const getUserById = vi.fn(async () => ({
    data: { user: opts.identityUser === undefined ? CONFIRMED : opts.identityUser },
    error: null,
  }));
  const insert = vi.fn(async (_row: Record<string, unknown>) => ({ error: null }));

  let peopleCall = 0;
  const from = vi.fn((table: string) => {
    if (table === 'people') {
      const isTarget = peopleCall++ > 0;
      if (isTarget) {
        return chain(
          opts.targetPerson === undefined ? { auth_user_id: 'auth-target' } : opts.targetPerson
        );
      }
      return chain(opts.callerPerson === undefined ? { id: 'caller-1' } : opts.callerPerson);
    }
    if (table === 'user_roles') {
      return chain(
        opts.rbacRoles === undefined ? [{ role: { name: 'site_admin' } }] : opts.rbacRoles,
        opts.rbacError ?? null
      );
    }
    if (table === 'email_log') {
      const query = chain(opts.lastSend ?? null, opts.logReadError ?? null);
      // The history read filters on the recipient, case-insensitively, as the real query does.
      let recipient: string | null = null;
      let person: string | null = null;
      let type: string | null = null;
      query.eq = vi.fn((column: string, value: string) => {
        if (column === 'related_id') person = value;
        if (column === 'email_type') type = value;
        return query;
      });
      query.ilike = vi.fn((_column: string, value: string) => {
        recipient = value.toLowerCase();
        return query;
      });
      query.maybeSingle = vi.fn(async () => {
        const row = opts.lastSend ?? null;
        // Filters on person, type AND recipient, so the query cannot silently drop one.
        const matches =
          row &&
          (!person || (row.related_id ?? 'person-1') === person) &&
          (!type || row.email_type === type) &&
          (!recipient || (row.recipient_email ?? CONFIRMED.email).toLowerCase() === recipient);
        return { data: matches ? row : null, error: opts.logReadError ?? null };
      });
      query.insert = insert;
      return query;
    }
    throw new Error(`unexpected table ${table}`);
  });

  const rpc = vi.fn(async () => ({ data: opts.pendingSignUp ?? null, error: null }));

  return {
    supabase: { from, rpc, auth: { admin: { generateLink, getUserById } } },
    getUserById,
    generateLink,
    insert,
  };
}

function makeDeps() {
  const sendEmail = vi.fn(async (_init: ResendEmailRequestInit) => ({
    ok: true,
    status: 200,
    text: async () => '',
    json: async () => ({ id: 'resend-msg-1' }),
  }));
  const deps = {
    resendApiKey: 'test-key',
    siteUrl: 'https://app.test',
    fromEmail: 'myK9Show <notifications@myk9show.com>',
    sendEmail,
  } as unknown as GenerateResetLinkDeps;
  return { deps, sendEmail };
}

function invoke(
  supabase: unknown,
  deps: GenerateResetLinkDeps,
  body: Record<string, unknown> = { personId: 'person-1' },
  req: Request = reqSignedIn(10)
) {
  return generateResetLinkHandler(
    { req, body, user: { id: 'auth-caller' }, supabase } as never,
    deps
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe('generateResetLinkHandler: authorization', () => {
  it('rejects an unauthenticated caller with 401', async () => {
    const { supabase } = makeSupabase();
    const { deps } = makeDeps();

    await expect(
      generateResetLinkHandler(
        { req: reqSignedIn(10), body: { personId: 'p' }, user: undefined, supabase } as never,
        deps
      )
    ).rejects.toMatchObject({ status: 401 });
  });

  it('rejects when the caller has no people row with 403', async () => {
    const { supabase } = makeSupabase({ callerPerson: null });
    const { deps } = makeDeps();

    await expect(invoke(supabase, deps)).rejects.toMatchObject({
      status: 403,
      message: 'Caller not found',
    });
  });

  it('gives a non-site_admin 403 and generates and sends nothing', async () => {
    const { supabase, generateLink } = makeSupabase({
      rbacRoles: [{ role: { name: 'secretary' } }],
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps)).rejects.toMatchObject({
      status: 403,
      message: 'Unauthorized: requires site_admin role',
    });
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('fails closed when the role lookup errors', async () => {
    const { supabase, generateLink } = makeSupabase({ rbacError: { message: 'timeout' } });
    const { deps } = makeDeps();

    await expect(invoke(supabase, deps)).rejects.toMatchObject({
      status: 500,
      message: 'Failed to verify caller role',
    });
    expect(generateLink).not.toHaveBeenCalled();
  });

  it('refuses a stale session with step_up_required and issues no link (MYK9-1208)', async () => {
    const { supabase, generateLink } = makeSupabase();
    const { deps, sendEmail } = makeDeps();

    await expect(
      invoke(supabase, deps, { personId: 'person-1' }, reqSignedIn(3600))
    ).rejects.toMatchObject({ status: 403, message: 'step_up_required' });
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('generateResetLinkHandler: the reset email', () => {
  it('rejects a missing personId with 400', async () => {
    const { supabase } = makeSupabase();
    const { deps } = makeDeps();

    await expect(invoke(supabase, deps, {})).rejects.toMatchObject({
      status: 400,
      message: 'Missing required parameter: personId',
    });
  });

  it('returns { ok, outcome, deliveredTo } and never a link or any URL', async () => {
    const { supabase } = makeSupabase();
    const { deps } = makeDeps();

    const result = await invoke(supabase, deps);

    expect(result).toEqual({ ok: true, outcome: 'sent', deliveredTo: 'identity@example.test' });
    const serialised = JSON.stringify(result);
    expect(serialised).not.toContain('action_link');
    expect(serialised).not.toContain('http');
  });

  it('emails the identity address even when the body carries another email', async () => {
    const { supabase, generateLink } = makeSupabase();
    const { deps, sendEmail } = makeDeps();

    const result = await invoke(supabase, deps, {
      personId: 'person-1',
      targetEmail: 'attacker@example.test',
      email: 'attacker@example.test',
    });

    expect(generateLink).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'recovery', email: 'identity@example.test' })
    );
    const init = sendEmail.mock.calls[0][0];
    expect(JSON.parse(init.body)).toMatchObject({ to: 'identity@example.test' });
    expect(init.body).not.toContain('attacker@example.test');
    expect(result).toMatchObject({ deliveredTo: 'identity@example.test' });
  });

  it('puts the hashed-token callback URL in the email and tags it for the webhook', async () => {
    const { supabase } = makeSupabase();
    const { deps, sendEmail } = makeDeps();

    await invoke(supabase, deps);

    const payload = JSON.parse(sendEmail.mock.calls[0][0].body);
    expect(payload.html).toContain('https://app.test/auth/callback');
    expect(payload.html).toContain('token_hash=h1');
    expect(payload.html).toContain('type=recovery');
    expect(payload.html).not.toContain('gotrue.test');
    expect(payload.tags).toEqual([{ name: 'myk9_email_type', value: 'admin_password_reset' }]);
  });

  it('writes an email_log row with the right email_type and related_id', async () => {
    const { supabase, insert } = makeSupabase();
    const { deps } = makeDeps();

    await invoke(supabase, deps);

    expect(insert).toHaveBeenCalledWith({
      recipient_email: 'identity@example.test',
      email_type: 'admin_password_reset',
      related_id: 'person-1',
      resend_message_id: 'resend-msg-1',
      status: 'sent',
    });
  });

  it('refuses a person with no account, sending nothing', async () => {
    const { supabase, generateLink } = makeSupabase({ targetPerson: { auth_user_id: null } });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps)).resolves.toEqual({ ok: false, outcome: 'no_account' });
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  // She signed up and never confirmed: the recovery link confirms her email, then she sets a password.
  it('sends the reset to an unconfirmed account and logs it', async () => {
    const { supabase, generateLink, insert } = makeSupabase({
      identityUser: { id: 'auth-target', email: 'identity@example.test', email_confirmed_at: null },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps)).resolves.toEqual({
      ok: true,
      outcome: 'sent',
      deliveredTo: 'identity@example.test',
    });
    expect(generateLink).toHaveBeenCalledWith(expect.objectContaining({ type: 'recovery' }));
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ email_type: 'admin_password_reset', related_id: 'person-1' })
    );
  });

  it('promises no link lifetime in the email', async () => {
    const { supabase } = makeSupabase();
    const { deps, sendEmail } = makeDeps();

    await invoke(supabase, deps);

    const { html } = JSON.parse(sendEmail.mock.calls[0][0].body);
    expect(html).not.toMatch(/24[- ]hours?/);
    expect(html).not.toContain('expires');
    expect(html).toContain('This link works once.');
  });

  it('reports a deleted or unknown person as not_found', async () => {
    const { supabase } = makeSupabase({ targetPerson: null });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps)).resolves.toEqual({ ok: false, outcome: 'not_found' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('fails with 502 when Resend rejects the send, and logs nothing', async () => {
    const { supabase, insert } = makeSupabase();
    const { deps, sendEmail } = makeDeps();
    sendEmail.mockResolvedValueOnce({ ok: false, status: 500, text: async () => 'boom' } as never);

    await expect(invoke(supabase, deps)).rejects.toMatchObject({ status: 502 });
    expect(insert).not.toHaveBeenCalled();
  });
});

describe('generateResetLinkHandler: the already-sent window', () => {
  it('returns already_sent inside 10 minutes and sends nothing', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const sentAt = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const { supabase, generateLink, insert } = makeSupabase({
      lastSend: { created_at: sentAt, email_type: 'admin_password_reset' },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps)).resolves.toEqual({
      ok: true,
      outcome: 'already_sent',
      sentAt,
    });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  // The server never judges whether the earlier link still works: the admin can send again.
  it('force sends inside the window and logs it; without force the same request is already_sent', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const sentAt = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const { supabase, insert } = makeSupabase({
      lastSend: { created_at: sentAt, email_type: 'admin_password_reset' },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps)).resolves.toMatchObject({ outcome: 'already_sent' });
    expect(sendEmail).not.toHaveBeenCalled();

    await expect(invoke(supabase, deps, { personId: 'person-1', force: true })).resolves.toEqual({
      ok: true,
      outcome: 'sent',
      deliveredTo: 'identity@example.test',
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(1);
  });

  // One field differs at a time: person, type, recipient. Each recent row must NOT suppress.
  it.each([
    { label: 'a different person', differs: { related_id: 'person-2' } },
    { label: 'a different type', differs: { email_type: 'admin_signin_link' } },
    { label: 'a different recipient', differs: { recipient_email: 'someone.else@example.test' } },
  ])('a recent row for $label does not suppress', async ({ differs }) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const { supabase } = makeSupabase({
      lastSend: {
        created_at: new Date(Date.now() - 60 * 1000).toISOString(),
        email_type: 'admin_password_reset',
        recipient_email: 'identity@example.test',
        related_id: 'person-1',
        ...differs,
      },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps)).resolves.toMatchObject({ ok: true, outcome: 'sent' });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('a recent row with the same person, type and recipient suppresses', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const { supabase } = makeSupabase({
      lastSend: {
        created_at: new Date(Date.now() - 60 * 1000).toISOString(),
        email_type: 'admin_password_reset',
        recipient_email: 'Identity@Example.test',
        related_id: 'person-1',
      },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps)).resolves.toMatchObject({ outcome: 'already_sent' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('does not suppress a send to a different recipient address', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const { supabase } = makeSupabase({
      lastSend: {
        created_at: new Date(Date.now() - 60 * 1000).toISOString(),
        email_type: 'admin_password_reset',
        recipient_email: 'old.address@example.test',
      },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps)).resolves.toMatchObject({ ok: true, outcome: 'sent' });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('gives each forced send its own Idempotency-Key', async () => {
    const { supabase } = makeSupabase();
    const { deps, sendEmail } = makeDeps();

    await invoke(supabase, deps, { personId: 'person-1', force: true });
    await invoke(supabase, deps, { personId: 'person-1', force: true });

    const keys = sendEmail.mock.calls.map(
      call => (call[0].headers as Record<string, string>)['Idempotency-Key']
    );
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('sends again once the window has passed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    const sentAt = new Date(Date.now() - ADMIN_SEND_WINDOW_MS - 1000).toISOString();
    const { supabase } = makeSupabase({
      lastSend: { created_at: sentAt, email_type: 'admin_password_reset' },
    });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps)).resolves.toMatchObject({ ok: true, outcome: 'sent' });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the send history cannot be read', async () => {
    const { supabase, generateLink } = makeSupabase({ logReadError: { code: '57014' } });
    const { deps, sendEmail } = makeDeps();

    await expect(invoke(supabase, deps)).rejects.toMatchObject({ status: 503 });
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('generateResetLinkHandler: unconfirmed sign-up not yet linked (MYK9-3754)', () => {
  it('sends the reset to that sign-up', async () => {
    const { supabase, generateLink, getUserById } = makeSupabase({
      targetPerson: { auth_user_id: null },
      pendingSignUp: 'auth-pending',
      identityUser: {
        id: 'auth-pending',
        email: 'pending@example.test',
        email_confirmed_at: null,
      },
    });
    const { deps } = makeDeps();

    await expect(invoke(supabase, deps)).resolves.toMatchObject({ outcome: 'sent' });
    expect(getUserById).toHaveBeenCalledWith('auth-pending');
    expect(generateLink).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'recovery', email: 'pending@example.test' })
    );
  });
});
