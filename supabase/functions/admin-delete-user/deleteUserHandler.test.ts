import { describe, expect, it, vi } from 'vitest';

import { HttpError } from '../_shared/http/responses.ts';
import { deleteUserHandler } from './deleteUserHandler.ts';

// A Bearer request whose JWT says the caller signed in `ageSeconds` ago (MYK9-1393).
function reqSignedIn(ageSeconds: number): Request {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const timestamp = Math.floor(Date.now() / 1000) - ageSeconds;
  const token = `${b64({ alg: 'HS256' })}.${b64({ sub: 'caller', amr: [{ method: 'password', timestamp }] })}.sig`;
  return new Request('https://example.test', { headers: { Authorization: `Bearer ${token}` } });
}

/** Minimal thenable query-builder chain, like the send-email authz tests use. */
function chain<T>(data: T, error: unknown = null) {
  const query: Record<string, unknown> = {};
  const self = () => query as unknown;
  query.select = vi.fn(self);
  query.eq = vi.fn(self);
  query.is = vi.fn(self);
  query.or = vi.fn(self);
  query.delete = vi.fn(self);
  query.single = vi.fn(async () => ({ data, error }));
  query.then = ((resolve: (value: { data: T; error: unknown }) => unknown) =>
    Promise.resolve({ data, error }).then(resolve)) as never;
  return query;
}

interface MockOptions {
  callerPerson?: { id: string } | null;
  callerError?: unknown;
  rbacRoles?: Array<{ role: { name: string } | null }> | null;
  rbacError?: unknown;
  targetPerson?: {
    id: string;
    first_name: string;
    last_name: string;
    auth_user_id: string | null;
  } | null;
  targetError?: unknown;
  deleteError?: { code?: string; message: string } | null;
  authDeleteError?: unknown;
  softDeleteError?: unknown;
  alertError?: { code?: string; message: string } | null;
  /** The unconfirmed sign-up found for an unlinked person (MYK9-3754). */
  pendingSignUp?: string | null;
  pendingError?: unknown;
}

function makeSupabase(opts: MockOptions = {}) {
  const deleteUser = vi.fn(async (_id: string, soft?: boolean) => ({
    error: (soft ? opts.softDeleteError : opts.authDeleteError) ?? null,
  }));
  const insertAlert = vi.fn(async () => ({ error: opts.alertError ?? null }));
  const deleteEq = vi.fn(async () => ({ error: opts.deleteError ?? null }));

  const callerChain = chain(
    opts.callerPerson === undefined ? { id: 'caller-1' } : opts.callerPerson,
    opts.callerError ?? null
  );
  const targetChain = chain(
    opts.targetPerson === undefined
      ? { id: 'target-1', first_name: 'Jane', last_name: 'Doe', auth_user_id: 'auth-1' }
      : opts.targetPerson,
    opts.targetError ?? null
  );

  // handleDeleteUser calls `supabase.from('people')` three times in a fixed
  // order: caller lookup, target lookup, delete. Count invocations of
  // `from('people')` itself (not `.select()`) so each call routes to the
  // right terminal regardless of how many chained methods it calls.
  let peopleFromCalls = 0;

  const from = vi.fn((table: string) => {
    if (table === 'people') {
      peopleFromCalls += 1;
      if (peopleFromCalls === 1) return { select: vi.fn(() => callerChain) };
      if (peopleFromCalls === 2) return { select: vi.fn(() => targetChain) };
      return { delete: vi.fn(() => ({ eq: deleteEq })) };
    }
    if (table === 'user_roles') {
      return chain(
        opts.rbacRoles === undefined ? [{ role: { name: 'site_admin' } }] : opts.rbacRoles,
        opts.rbacError ?? null
      );
    }
    if (table === 'operator_alerts') return { insert: insertAlert };
    throw new Error(`unexpected table ${table}`);
  });

  const rpc = vi.fn(async () => ({
    data: opts.pendingSignUp ?? null,
    error: opts.pendingError ?? null,
  }));

  const supabase = {
    from,
    rpc,
    auth: {
      admin: {
        deleteUser,
      },
    },
  };

  return { supabase, rpc, deleteUser, deleteEq, insertAlert };
}

describe('deleteUserHandler', () => {
  it('refuses a stale session with step_up_required and deletes nothing (MYK9-1393)', async () => {
    const { supabase, deleteEq, deleteUser } = makeSupabase();

    await expect(
      deleteUserHandler({
        req: reqSignedIn(3600),
        body: { personId: 'target-1' },
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never)
    ).rejects.toMatchObject({ status: 403, message: 'step_up_required' });
    expect(supabase.from).toHaveBeenCalledTimes(2); // caller lookup + role check only
    expect(deleteEq).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('asks a non-site_admin for no password: the role refusal comes first', async () => {
    const { supabase } = makeSupabase({ rbacRoles: [{ role: { name: 'secretary' } }] });

    await expect(
      deleteUserHandler({
        req: reqSignedIn(3600),
        body: { personId: 'target-1' },
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never)
    ).rejects.toThrow('Unauthorized: requires site_admin role');
  });

  it('rejects an unauthenticated caller (no user on ctx) with 401', async () => {
    const { supabase } = makeSupabase();

    await expect(
      deleteUserHandler({
        req: reqSignedIn(10),
        body: { personId: 'target-1' },
        user: undefined,
        supabase: supabase as never,
      } as never)
    ).rejects.toMatchObject({ status: 401 });
  });

  it('rejects when the caller has no people row with 403', async () => {
    const { supabase } = makeSupabase({ callerPerson: null });

    await expect(
      deleteUserHandler({
        req: reqSignedIn(10),
        body: { personId: 'target-1' },
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never)
    ).rejects.toMatchObject({ status: 403, message: 'Caller not found' });
  });

  it('rejects a non-site_admin caller with 403', async () => {
    const { supabase } = makeSupabase({ rbacRoles: [{ role: { name: 'secretary' } }] });

    await expect(
      deleteUserHandler({
        req: reqSignedIn(10),
        body: { personId: 'target-1' },
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never)
    ).rejects.toThrow('Unauthorized: requires site_admin role');
  });

  it('fails closed when the role lookup errors', async () => {
    const { supabase, deleteEq, deleteUser } = makeSupabase({ rbacError: { message: 'timeout' } });

    await expect(
      deleteUserHandler({
        req: reqSignedIn(10),
        body: { personId: 'target-1' },
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never)
    ).rejects.toMatchObject({ status: 500, message: 'Failed to verify caller role' });
    expect(deleteEq).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('rejects a missing personId with 400', async () => {
    const { supabase } = makeSupabase();

    await expect(
      deleteUserHandler({
        req: reqSignedIn(10),
        body: {} as never,
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never)
    ).rejects.toMatchObject({ status: 400, message: 'Missing required parameter: personId' });
  });

  it('blocks a site_admin from deleting their own account', async () => {
    const { supabase } = makeSupabase({ callerPerson: { id: 'self-1' } });

    await expect(
      deleteUserHandler({
        req: reqSignedIn(10),
        body: { personId: 'self-1' },
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never)
    ).rejects.toMatchObject({ status: 400, message: 'Cannot delete your own account' });
  });

  it('returns 404 when the target person does not exist', async () => {
    const { supabase } = makeSupabase({ targetPerson: null });

    await expect(
      deleteUserHandler({
        req: reqSignedIn(10),
        body: { personId: 'missing-1' },
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never)
    ).rejects.toMatchObject({ status: 404, message: 'User not found' });
  });

  it('surfaces the owns-dogs guard trigger as a 409 with the MK001 code', async () => {
    const { supabase } = makeSupabase({
      deleteError: { code: 'MK001', message: 'Person owns live dogs' },
    });

    await expect(
      deleteUserHandler({
        req: reqSignedIn(10),
        body: { personId: 'target-1' },
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never)
    ).rejects.toMatchObject({ status: 409, message: 'Person owns live dogs', code: 'MK001' });
  });

  it('surfaces the Stripe-ledger RESTRICT cascade as a 409 with the 23503 code (MYK9-527)', async () => {
    // enrollments.handler_id cascades from people; stripe_orders.enrollment_id
    // is ON DELETE RESTRICT, so the people delete raises a raw 23503 naming a
    // table the admin never touched. Assert the exact user-facing copy.
    const { supabase, deleteUser } = makeSupabase({
      deleteError: {
        code: '23503',
        message:
          'update or delete on table "enrollments" violates foreign key constraint "stripe_orders_enrollment_id_fkey" on table "stripe_orders"',
      },
    });

    await expect(
      deleteUserHandler({
        req: reqSignedIn(10),
        body: { personId: 'target-1' },
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never)
    ).rejects.toMatchObject({
      status: 409,
      code: '23503',
      message:
        'This person has Stripe orders that refunds and reconciliation still reference, so their record cannot be permanently deleted. Resolve or reassign those orders first.',
    });
    // The refusal must not have taken the auth.users row with it.
    expect(deleteUser).not.toHaveBeenCalled();
  });

  // MYK9-750: 23503 alone means "something references this person". Only the
  // ledger's constraints are a Stripe-order conflict.
  it('does not call a non-ledger foreign key a Stripe-order conflict', async () => {
    const { supabase, deleteUser } = makeSupabase({
      deleteError: {
        code: '23503',
        message:
          'update or delete on table "people" violates foreign key constraint "secretary_tasks_created_by_fkey" on table "secretary_tasks"',
      },
    });

    const refusal = deleteUserHandler({
      req: reqSignedIn(10),
      body: { personId: 'target-1' },
      user: { id: 'auth-caller' },
      supabase: supabase as never,
    } as never);
    await expect(refusal).rejects.toMatchObject({
      status: 409,
      code: '23503',
      message:
        'Other records still reference this person, so their record cannot be permanently deleted.',
    });
    await expect(refusal).rejects.not.toMatchObject({ message: expect.stringContaining('Stripe') });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('maps any other delete failure to a generic 500', async () => {
    const { supabase } = makeSupabase({ deleteError: { message: 'constraint violation' } });

    await expect(
      deleteUserHandler({
        req: reqSignedIn(10),
        body: { personId: 'target-1' },
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never)
    ).rejects.toMatchObject({ status: 500, message: 'Failed to delete user record' });
  });

  it('happy path: deletes the people row and the auth user, and reports success', async () => {
    const { supabase, deleteUser, deleteEq } = makeSupabase();

    const result = await deleteUserHandler({
      req: reqSignedIn(10),
      body: { personId: 'target-1' },
      user: { id: 'auth-caller' },
      supabase: supabase as never,
    } as never);

    expect(deleteEq).toHaveBeenCalledWith('id', 'target-1');
    expect(deleteUser).toHaveBeenCalledWith('auth-1');
    expect(result).toEqual({
      success: true,
      deleted: { personId: 'target-1', authUserDeleted: true },
    });
  });

  it('happy path: still succeeds (deleted.authUserDeleted: false) when the target has no auth_user_id', async () => {
    const { supabase, deleteUser } = makeSupabase({
      targetPerson: { id: 'target-1', first_name: 'Jane', last_name: 'Doe', auth_user_id: null },
    });

    const result = await deleteUserHandler({
      req: reqSignedIn(10),
      body: { personId: 'target-1' },
      user: { id: 'auth-caller' },
      supabase: supabase as never,
    } as never);

    expect(deleteUser).not.toHaveBeenCalled();
    expect(result).toEqual({
      success: true,
      deleted: { personId: 'target-1', authUserDeleted: false },
    });
  });

  const run = (supabase: unknown) =>
    deleteUserHandler({
      req: reqSignedIn(10),
      body: { personId: 'target-1' },
      user: { id: 'auth-caller' },
      supabase: supabase as never,
    } as never);

  it('soft deletes the sign-in when rows still name it (MYK9-3469)', async () => {
    const { supabase, deleteUser, insertAlert } = makeSupabase({
      authDeleteError: { message: 'Database error deleting user' },
    });

    const result = await run(supabase);

    expect(deleteUser).toHaveBeenLastCalledWith('auth-1', true);
    expect(insertAlert).not.toHaveBeenCalled();
    expect(result).toEqual({
      success: true,
      deleted: { personId: 'target-1', authUserDeleted: true },
    });
  });

  it('reports and alerts a sign-in that could not be removed (MYK9-3469)', async () => {
    const { supabase, insertAlert } = makeSupabase({
      authDeleteError: { message: 'auth service down' },
      softDeleteError: { message: 'auth service down' },
    });

    const result = await run(supabase);

    expect(insertAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'admin-delete-user',
        severity: 'error',
        dedupe_key: 'auth-1',
        detail: { person_id: 'target-1', auth_user_id: 'auth-1', error: 'auth service down' },
      })
    );
    expect(result).toMatchObject({
      success: true,
      deleted: { authUserDeleted: false },
      warning: expect.stringContaining('may still work'),
    });
  });

  it('does not claim an alert was raised when writing it failed', async () => {
    const { supabase } = makeSupabase({
      authDeleteError: { message: 'down' },
      softDeleteError: { message: 'down' },
      alertError: { message: 'insert failed' },
    });

    const result = await run(supabase);

    expect(result.warning).toContain('Report this to support');
  });
});

describe('deleteUserHandler error shape', () => {
  it('throws HttpError instances (verifying the import is exercised, not just duck-typed)', async () => {
    const { supabase } = makeSupabase({ callerPerson: null });

    try {
      await deleteUserHandler({
        req: reqSignedIn(10),
        body: { personId: 'target-1' },
        user: { id: 'auth-caller' },
        supabase: supabase as never,
      } as never);
      throw new Error('expected handler to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
    }
  });
});

describe('deleteUserHandler: unconfirmed sign-up not yet linked (MYK9-3754)', () => {
  const unlinked = { id: 'target-1', first_name: 'Jane', last_name: 'Doe', auth_user_id: null };
  const invoke = (supabase: unknown) =>
    deleteUserHandler({
      req: reqSignedIn(10),
      body: { personId: 'target-1' },
      user: { id: 'auth-caller' },
      supabase: supabase as never,
    } as never);

  it('removes the pending sign-in along with the person', async () => {
    const { supabase, rpc, deleteUser } = makeSupabase({
      targetPerson: unlinked,
      pendingSignUp: 'auth-pending',
    });

    await expect(invoke(supabase)).resolves.toMatchObject({
      deleted: { authUserDeleted: true },
    });
    expect(rpc).toHaveBeenCalledWith('pending_sign_up_for_person', { p_person_id: 'target-1' });
    expect(deleteUser).toHaveBeenCalledWith('auth-pending');
  });

  it('deletes nothing when the sign-up lookup fails', async () => {
    const { supabase, deleteEq, deleteUser } = makeSupabase({
      targetPerson: unlinked,
      pendingError: { message: 'timeout' },
    });

    await expect(invoke(supabase)).rejects.toMatchObject({ status: 503 });
    expect(deleteEq).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });
});
