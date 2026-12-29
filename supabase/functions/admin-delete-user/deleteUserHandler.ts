// supabase/functions/admin-delete-user/deleteUserHandler.ts
// Domain logic for the admin-delete-user entrypoint, extracted from the
// `handle()` callback in index.ts (MYK9-41) so it can be unit-tested under
// vitest without a live Supabase client or `Deno.serve`. The envelope
// (CORS/JWT/body parsing — `processRequest`) is already covered by
// ../_shared/http/__tests__/handler.test.ts; this covers the site_admin
// gate, input validation, and the delete flow itself.

import type { HandlerCtx } from '../_shared/http/handler.ts';
import { HttpError } from '../_shared/http/responses.ts';
import { applyActiveRoleValidity, rolesInclude } from '../_shared/roleValidity.ts';
import { STEP_UP_REQUIRED_CODE, stepUpRefusal } from '../_shared/stepUpReauth.ts';

type AdminClient = HandlerCtx<DeleteUserRequest>['supabase'];

export interface DeleteUserRequest {
  personId: string;
}

/**
 * Removes the sign-in and returns null, or the reason it is still there.
 *
 * A hard delete is refused while any row still names the auth user (messages,
 * announcements, released results, deleted_by stamps). The Auth soft delete
 * then removes the email, password, identities and sessions and keeps only the
 * id, so that history stays and the address can be used again (MYK9-3469).
 */
async function removeSignIn(supabase: AdminClient, authUserId: string): Promise<string | null> {
  const hard = await supabase.auth.admin.deleteUser(authUserId);
  if (!hard.error) return null;
  console.log('Hard delete of sign-in refused, soft deleting:', hard.error.message);
  const soft = await supabase.auth.admin.deleteUser(authUserId, true);
  return soft.error ? soft.error.message : null;
}

async function raiseSignInAlert(
  supabase: AdminClient,
  input: { personId: string; authUserId: string; error: string }
): Promise<boolean> {
  const { error } = await supabase.from('operator_alerts').insert({
    source: 'admin-delete-user',
    severity: 'error',
    title: 'Deleted person still has a sign-in',
    detail: {
      person_id: input.personId,
      auth_user_id: input.authUserId,
      error: input.error,
    },
    dedupe_key: input.authUserId,
  });
  // 23505: this sign-in already has an open alert.
  if (error && error.code !== '23505') {
    console.error('Failed to raise operator alert:', error);
    return false;
  }
  return true;
}

export async function deleteUserHandler({
  req,
  body,
  user,
  supabase,
}: HandlerCtx<DeleteUserRequest>) {
  // The envelope already validated the JWT; `user` is non-null.
  if (!user) {
    throw new HttpError(401, 'Authentication failed');
  }

  // 1. Look up the caller's person row
  const { data: callerPerson, error: callerError } = await supabase
    .from('people')
    .select('id')
    .eq('auth_user_id', user.id)
    .is('deleted_at', null)
    .single();

  if (callerError || !callerPerson) {
    throw new HttpError(403, 'Caller not found');
  }

  // 2. Check site_admin via RBAC
  const { data: rbacRoles, error: rbacError } = await applyActiveRoleValidity(
    supabase.from('user_roles').select('role:roles(name)').eq('user_id', callerPerson.id)
  );

  if (rbacError) {
    throw new HttpError(500, 'Failed to verify caller role');
  }

  const isSiteAdmin = rolesInclude(rbacRoles, 'site_admin');

  if (!isSiteAdmin) {
    throw new HttpError(403, 'Unauthorized: requires site_admin role');
  }

  // MYK9-1393: permanently deleting a person and their sign-in is irreversible, so it needs
  // a password confirmed in the last five minutes (MYK9-1208). After the site-admin check,
  // before the target lookup and either delete.
  if (stepUpRefusal(req.headers.get('Authorization') ?? '')) {
    throw new HttpError(403, STEP_UP_REQUIRED_CODE);
  }

  // 3. Validate request
  const { personId } = body;
  if (!personId) {
    throw new HttpError(400, 'Missing required parameter: personId');
  }
  if (personId === callerPerson.id) {
    throw new HttpError(400, 'Cannot delete your own account');
  }

  // 4. Look up target person's auth_user_id
  // Intentionally does NOT filter by deleted_at — allows admins to
  // permanently purge soft-deleted users from the Data Lifecycle page
  const { data: targetPerson, error: targetError } = await supabase
    .from('people')
    .select('id, first_name, last_name, auth_user_id')
    .eq('id', personId)
    .single();

  if (targetError || !targetPerson) {
    throw new HttpError(404, 'User not found');
  }

  // A sign-up that has not confirmed its email is not linked to the person yet
  // (MYK9-3754). It is still her sign-in, so it goes too; looked up before the
  // row it is matched against is gone.
  let authUserId: string | null = targetPerson.auth_user_id;
  if (!authUserId) {
    const pending = await supabase.rpc('pending_sign_up_for_person', { p_person_id: personId });
    if (pending.error) {
      throw new HttpError(503, 'Could not verify this account. Please try again.');
    }
    authUserId = pending.data as string | null;
  }

  // 5. Hard-delete the people row (CASCADE handles dependent tables)
  const { error: deleteError } = await supabase.from('people').delete().eq('id', personId);

  if (deleteError) {
    console.error('Failed to delete people row:', deleteError);
    // The owns-dogs guard trigger (migration 20260617130000) blocks the delete
    // with SQLSTATE MK001. Surface it as an actionable 409 instead of a generic
    // 500 so the client can tell the admin to delete the dogs first.
    if (deleteError.code === 'MK001') {
      throw new HttpError(409, deleteError.message, 'MK001');
    }
    // MYK9-527: enrollments.handler_id is ON DELETE CASCADE from people, and
    // stripe_orders.enrollment_id is now ON DELETE RESTRICT, so deleting a
    // person who ever paid raises a bare 23503 from a table the admin never
    // named. Surface it as an actionable 409 rather than a generic 500.
    // MYK9-750: matched by constraint name, because 23503 alone only says that
    // SOMETHING references the row (e.g. secretary_tasks.created_by).
    if (deleteError.code === '23503') {
      const ledger = /stripe_orders_(show|enrollment)_id_fkey/.test(deleteError.message ?? '');
      throw new HttpError(
        409,
        ledger
          ? 'This person has Stripe orders that refunds and reconciliation still reference, so their record cannot be permanently deleted. Resolve or reassign those orders first.'
          : 'Other records still reference this person, so their record cannot be permanently deleted.',
        '23503'
      );
    }
    throw new HttpError(500, 'Failed to delete user record');
  }

  // 6. Remove the sign-in if there is one
  const authError = authUserId ? await removeSignIn(supabase, authUserId) : null;
  let warning: string | undefined;
  if (authUserId && authError) {
    console.error('Failed to remove sign-in (people row already removed):', authError);
    const alerted = await raiseSignInAlert(supabase, { personId, authUserId, error: authError });
    warning =
      'The person was deleted, but their sign-in could not be removed and may still work.' +
      (alerted ? ' An alert was raised on the health page.' : ' Report this to support.');
  }

  console.log(
    `User permanently deleted: ${targetPerson.first_name} ${targetPerson.last_name} (${personId}) by admin ${callerPerson.id}`
  );

  return {
    success: true,
    deleted: {
      personId,
      authUserDeleted: !!authUserId && !authError,
    },
    ...(warning ? { warning } : {}),
  };
}
