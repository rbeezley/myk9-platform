// supabase/functions/admin-generate-reset-link/generateResetLinkHandler.ts
// Domain logic for the admin-generate-reset-link entrypoint, extracted from
// the `handle()` callback in index.ts (MYK9-41) so it can be unit-tested
// under vitest without a live Supabase client or `Deno.serve`. The envelope
// (CORS/JWT/body parsing — `processRequest`) is already covered by
// ../_shared/http/__tests__/handler.test.ts; this covers the site_admin
// gate, input validation, and the reset-link flow itself.
//
// MYK9-2559: the function EMAILS the recovery link to the address on the person's
// auth identity and returns no link. It used to hand the action_link back to the
// caller, which showed a site admin a live account-takeover credential. The person
// is named by `personId`; the address is resolved here, never read from the request.

import type { HandlerCtx } from '../_shared/http/handler.ts';
import { HttpError } from '../_shared/http/responses.ts';
import { applyActiveRoleValidity, rolesInclude } from '../_shared/roleValidity.ts';
import { STEP_UP_REQUIRED_CODE, stepUpRefusal } from '../_shared/stepUpReauth.ts';
import { sendAdminAuthEmail, type AdminSendDeps } from '../_shared/adminAuthEmail.ts';
import {
  findRecentAdminSend,
  recordAdminSend,
  type AlreadySentResult,
} from '../_shared/adminSendWindow.ts';
import { buildAuthActionUrl } from '../send-auth-email/actionUrl.ts';
import { buildAdminResetHtml, RESET_EMAIL_SUBJECT } from './resetEmail.ts';

export interface GenerateResetLinkRequest {
  personId?: string;
  /** The admin chose to send again: skips the already-sent guard and nothing else. */
  force?: boolean;
}

export type GenerateResetLinkDeps = AdminSendDeps;

/** Sent, or why not. Refusals are normal results (HTTP 200), not errors. */
export type GenerateResetLinkResult =
  | { ok: true; outcome: 'sent'; deliveredTo: string }
  | AlreadySentResult
  | { ok: false; outcome: 'no_account' | 'not_found' };

export async function generateResetLinkHandler(
  { req, body, user, supabase }: HandlerCtx<GenerateResetLinkRequest>,
  deps: GenerateResetLinkDeps
): Promise<GenerateResetLinkResult> {
  if (!user) {
    throw new HttpError(401, 'Authentication failed');
  }

  // 1. Verify caller is site_admin
  const { data: callerPerson, error: callerError } = await supabase
    .from('people')
    .select('id')
    .eq('auth_user_id', user.id)
    .is('deleted_at', null)
    .single();

  if (callerError || !callerPerson) {
    throw new HttpError(403, 'Caller not found');
  }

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

  // MYK9-1208: a recovery link lets its holder set a new password and then sign in with
  // fresh proof, which would satisfy every other step-up gate. So issuing one needs the
  // same confirmation: a sign-in within the last five minutes.
  if (stepUpRefusal(req.headers.get('Authorization') ?? '')) {
    throw new HttpError(403, STEP_UP_REQUIRED_CODE);
  }

  // 2. Parse request
  const { personId } = body;

  if (!personId) {
    throw new HttpError(400, 'Missing required parameter: personId');
  }

  if (!deps.resendApiKey) {
    throw new HttpError(500, 'RESEND_API_KEY not configured');
  }

  // 3. Resolve the address from the person's auth identity. Never from the request.
  const { data: person, error: personError } = await supabase
    .from('people')
    .select('auth_user_id')
    .eq('id', personId)
    .is('deleted_at', null)
    .maybeSingle();

  if (personError) {
    throw new HttpError(503, 'Could not verify this account. Please try again.');
  }
  if (!person) return { ok: false, outcome: 'not_found' };
  let authUserId: string | null = person.auth_user_id;
  if (!authUserId) {
    // MYK9-3754: an unconfirmed sign-up is not linked to the person yet. Following the
    // recovery link confirms it, which links it.
    const pending = await supabase.rpc('pending_sign_up_for_person', { p_person_id: personId });
    if (pending.error) {
      throw new HttpError(503, 'Could not verify this account. Please try again.');
    }
    authUserId = pending.data as string | null;
  }
  if (!authUserId) return { ok: false, outcome: 'no_account' };

  const { data: authData, error: authError } = await supabase.auth.admin.getUserById(authUserId);
  if (authError) {
    throw new HttpError(503, 'Could not verify this account. Please try again.');
  }
  const identity = authData?.user;
  if (!identity?.email) return { ok: false, outcome: 'no_account' };
  // An unconfirmed account is allowed: following a recovery link confirms the email (Supabase
  // Auth recoverVerify), after which she sets a password. For someone who signed up herself
  // and never confirmed, this is the one send, because a magic link would wipe her password.
  const email = identity.email;

  // 4. Already sent? Checked before generateLink: a second link would invalidate the first.
  // A double-click guard only; `force` (the admin chose to send again) skips it.
  if (!body.force) {
    const sentAt = await findRecentAdminSend(supabase, personId, 'admin_password_reset', email);
    if (sentAt) return { ok: true, outcome: 'already_sent', sentAt };
  }

  // 5. Generate the recovery link and email OUR callback URL built from hashed_token (the
  // same shape admin-invite-user and send-auth-email use), not GoTrue's action_link.
  const redirectTo = `${deps.siteUrl}/auth/callback`;
  const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
    type: 'recovery',
    email,
    options: { redirectTo },
  });

  const tokenHash = linkData?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    console.error('Failed to generate reset link:', linkError);
    throw new HttpError(500, linkError?.message ?? 'Failed to generate reset link');
  }

  const html = buildAdminResetHtml({
    actionUrl: buildAuthActionUrl(deps.siteUrl, { tokenHash, actionType: 'recovery', redirectTo }),
  });

  const messageId = await sendAdminAuthEmail(deps, {
    to: email,
    subject: RESET_EMAIL_SUBJECT,
    html,
    // One key per minted link, reused only by this email's own delivery retries. A shared key
    // would make Resend replay the first response for a replacement link and send nothing.
    idempotencyKey: `admin-reset-${crypto.randomUUID()}`,
    emailType: 'admin_password_reset',
    failureMessage: 'Password reset email failed to send',
  });

  await recordAdminSend(supabase, {
    personId,
    emailType: 'admin_password_reset',
    recipientEmail: email,
    resendMessageId: messageId,
  });

  console.log(`Password reset email sent for person ${personId} by admin ${callerPerson.id}`);

  // Deliberately no link and no URL: the recipient's inbox is the only place it goes.
  return { ok: true, outcome: 'sent', deliveredTo: email };
}
