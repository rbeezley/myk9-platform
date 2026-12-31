/**
 * MYK9-1208 (owner option 1): changing the password is a step-up action too.
 *
 * The server side is GoTrue's "Secure password change" (`auth.email.secure_password_change`):
 * a session older than 24 hours must present a nonce emailed by `reauthenticate()`. This is
 * the client's defense in depth on top of it: before `updateUser({ password })` the session
 * must have confirmed the password (or an emailed code) in the last few minutes, through the
 * same prompt refunds and role changes use. The emailed-link screens do not come through
 * here: they write with the verified account's token (features/auth/verifiedPassword).
 *
 * If GoTrue still asks for reauthentication, a code is emailed and the caller shows a code
 * field; the change is retried with `updateUser({ password, nonce })`.
 */
import { clearPendingLink } from '@/features/auth/pendingLinkSignIn';
import { friendlyAuthError } from '@/lib/authErrorCopy';
import { supabase } from '@/services/database/supabaseClient';
import { requestStepUp } from './stepUpStore';
import { isFreshlyReauthenticated, tokenSessionId } from './stepUpToken';

export const PASSWORD_STEP_UP_CANCELLED =
  'Your password was not changed. Confirm it is you to change it.';
export const PASSWORD_NONCE_SENT =
  "For your security, confirm it's you first. We've emailed you a code.";

/**
 * Every failure `changePassword` reports. Its message is written for the person and is safe
 * to show as it is; anything else a page catches is not (MYK9-1815).
 */
export class PasswordChangeError extends Error {}

/** GoTrue asked for a reauthentication nonce; one has been emailed. */
export class PasswordNonceRequired extends PasswordChangeError {
  constructor() {
    super(PASSWORD_NONCE_SENT);
  }
}

interface ChangePasswordOptions {
  /** The code from the reauthentication email, when GoTrue asked for one. */
  nonce?: string;
}

function needsReauthentication(error: { code?: string | undefined; message?: string }): boolean {
  return (
    error.code === 'reauthentication_needed' ||
    /requires reauthentication/i.test(error.message ?? '')
  );
}

export async function changePassword(
  newPassword: string,
  { nonce }: ChangePasswordOptions = {}
): Promise<void> {
  // Read first: the link record to settle afterwards is this sign-in's, not a later tab's.
  const { data } = await supabase.auth.getSession();
  const sessionId = tokenSessionId(data.session?.access_token);
  if (!nonce) {
    const token = data.session?.access_token ?? null;
    if (!isFreshlyReauthenticated(token) && !(await requestStepUp(token)))
      throw new PasswordChangeError(PASSWORD_STEP_UP_CANCELLED);
  }

  const { error } = await supabase.auth.updateUser({
    password: newPassword,
    ...(nonce ? { nonce: nonce.replace(/\s+/g, '') } : {}),
  });
  if (!error) {
    // MYK9-3840: a password set here also settles an emailed link's sign-in.
    if (sessionId) clearPendingLink(sessionId);
    return;
  }
  if (!nonce && needsReauthentication(error)) {
    const { error: sendError } = await supabase.auth.reauthenticate();
    if (sendError) throw new PasswordChangeError(friendlyAuthError(sendError, 'changePassword'));
    throw new PasswordNonceRequired();
  }
  throw new PasswordChangeError(friendlyAuthError(error, 'changePassword'));
}
