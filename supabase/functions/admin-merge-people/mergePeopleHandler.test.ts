import { describe, expect, it, vi } from 'vitest';

import { mergePeopleHandler, type MergeDeps } from './mergePeopleHandler.ts';
import { MERGE_EMAIL_SUBJECT } from './mergeEmail.ts';

const KEPT = '00000000-0000-0000-0000-000000000011';
const MERGED = '00000000-0000-0000-0000-000000000012';
const MERGE_ID = '00000000-0000-0000-0000-000000000099';

// A Bearer request whose JWT says the caller signed in `ageSeconds` ago.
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
  query.single = vi.fn(async () => ({ data, error }));
  query.then = ((resolve: (value: { data: T; error: unknown }) => unknown) =>
    Promise.resolve({ data, error }).then(resolve)) as never;
  return query;
}

interface Opts {
  roles?: Array<{ role: { name: string } | null }>;
  rpcError?: { code?: string; message?: string; hint?: string } | null;
  notify?: string[];
}

function makeSupabase(opts: Opts = {}) {
  const logInsert = vi.fn(async () => ({ error: null }));
  const rpc = vi.fn(async () =>
    opts.rpcError
      ? { data: null, error: opts.rpcError }
      : {
          data: {
            merge_id: 'merge-1',
            kept_person_id: KEPT,
            kept_sign_in_email: 'kept@example.test',
            notify_emails: opts.notify ?? ['kept@example.test', 'merged@example.test'],
          },
          error: null,
        }
  );
  const from = vi.fn((table: string) => {
    if (table === 'people') return { select: vi.fn(() => chain({ id: 'caller-1' })) };
    if (table === 'user_roles') return chain(opts.roles ?? [{ role: { name: 'site_admin' } }]);
    if (table === 'email_log') return { insert: logInsert };
    throw new Error(`unexpected table ${table}`);
  });
  return { supabase: { from, rpc }, rpc, logInsert };
}

function makeDeps(ok = true) {
  const sendEmail = vi.fn<MergeDeps['sendEmail']>(
    async () => new Response(JSON.stringify({ id: 'resend-1' }), { status: ok ? 200 : 500 })
  );
  const deps: MergeDeps = {
    resendApiKey: 'key',
    siteUrl: 'https://myk9show.test',
    fromEmail: 'myK9Show <n@example.test>',
    sendEmail,
  };
  return { deps, sendEmail };
}

function invoke(supabase: unknown, deps: MergeDeps, ageSeconds = 10, body?: unknown) {
  return mergePeopleHandler(
    {
      req: reqSignedIn(ageSeconds),
      body: body ?? {
        keptPersonId: KEPT,
        mergedPersonId: MERGED,
        reason: 'She asked in ticket 12',
      },
      user: { id: 'auth-caller' },
      supabase: supabase as never,
    } as never,
    deps
  );
}

describe('mergePeopleHandler', () => {
  it('refuses a non site admin before asking for a password', async () => {
    const { supabase, rpc } = makeSupabase({ roles: [{ role: { name: 'secretary' } }] });
    await expect(invoke(supabase, makeDeps().deps, 3600)).rejects.toThrow(
      'Unauthorized: requires site_admin role'
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it('refuses a site admin without a fresh step-up, and merges nothing', async () => {
    const { supabase, rpc } = makeSupabase();
    await expect(invoke(supabase, makeDeps().deps, 3600)).rejects.toMatchObject({
      status: 403,
      message: 'step_up_required',
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('requires a reason', async () => {
    const { supabase, rpc } = makeSupabase();
    await expect(
      invoke(supabase, makeDeps().deps, 10, {
        keptPersonId: KEPT,
        mergedPersonId: MERGED,
        reason: '  ',
      })
    ).rejects.toMatchObject({ status: 400 });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('runs the merge as the caller and emails every address once, logging each', async () => {
    const { supabase, rpc, logInsert } = makeSupabase();
    const { deps, sendEmail } = makeDeps();

    const result = await invoke(supabase, deps);

    expect(rpc).toHaveBeenCalledWith('person_merge_run', {
      p_kept_person_id: KEPT,
      p_merged_person_id: MERGED,
      p_actor_person_id: 'caller-1',
      p_reason: 'She asked in ticket 12',
    });
    const recipients = sendEmail.mock.calls.map(([init]) => JSON.parse(init.body).to);
    expect(recipients).toEqual(['kept@example.test', 'merged@example.test']);
    expect(JSON.parse(sendEmail.mock.calls[0][0].body).subject).toBe(MERGE_EMAIL_SUBJECT);
    expect(logInsert).toHaveBeenCalledWith({
      recipient_email: 'merged@example.test',
      email_type: 'person_merged',
      related_id: KEPT,
      resend_message_id: 'resend-1',
      status: 'sent',
    });
    expect(result).toEqual({
      ok: true,
      mergeId: 'merge-1',
      keptPersonId: KEPT,
      emailed: 2,
      emailFailed: [],
    });
  });

  it('reports an email that failed without undoing the merge', async () => {
    const { supabase } = makeSupabase({ notify: ['kept@example.test'] });
    const result = await invoke(supabase, makeDeps(false).deps);
    expect(result).toMatchObject({ ok: true, emailed: 0, emailFailed: ['kept@example.test'] });
  });

  it('passes a block through as a 409 with its message', async () => {
    const { supabase } = makeSupabase({
      rpcError: {
        code: 'P0001',
        hint: 'merge_blocked',
        message: 'Money is still moving: 1 open cart.',
      },
    });
    await expect(invoke(supabase, makeDeps().deps)).rejects.toMatchObject({
      status: 409,
      message: 'Money is still moving: 1 open cart.',
    });
  });

  it('undoes a merge as the caller, needs a fresh step-up, and sends no email', async () => {
    const { supabase, rpc } = makeSupabase();
    const { deps, sendEmail } = makeDeps();
    const undo = { action: 'undo', mergeId: MERGE_ID, reason: 'Merged by mistake' };

    await expect(invoke(supabase, deps, 3600, undo)).rejects.toMatchObject({
      status: 403,
      message: 'step_up_required',
    });
    expect(rpc).not.toHaveBeenCalled();

    await invoke(supabase, deps, 10, undo);
    expect(rpc).toHaveBeenCalledWith('person_merge_undo', {
      p_merge_id: MERGE_ID,
      p_actor_person_id: 'caller-1',
      p_reason: 'Merged by mistake',
    });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('passes an undo block through as a 409 and requires an undo reason', async () => {
    const { supabase, rpc } = makeSupabase({
      rpcError: { code: 'P0001', hint: 'undo_blocked', message: 'Undo that later merge first.' },
    });
    await expect(
      invoke(supabase, makeDeps().deps, 10, { action: 'undo', mergeId: MERGE_ID, reason: ' ' })
    ).rejects.toMatchObject({ status: 400 });
    expect(rpc).not.toHaveBeenCalled();
    await expect(
      invoke(supabase, makeDeps().deps, 10, { action: 'undo', mergeId: MERGE_ID, reason: 'Oops' })
    ).rejects.toMatchObject({ status: 409, message: 'Undo that later merge first.' });
  });

  it('says merging is switched off', async () => {
    const { supabase } = makeSupabase({ rpcError: { code: 'P0001', hint: 'merge_switched_off' } });
    await expect(invoke(supabase, makeDeps().deps)).rejects.toMatchObject({
      status: 409,
      message: 'merge_switched_off',
    });
  });
});
