/**
 * Which sign-in sends the person page's Actions menu offers (MYK9-2559, plan Design 4).
 *
 * Pure: keyed on the site-admin read of her account, never on `person.user_id`. An
 * unresolved read (loading, unavailable, missing) offers nothing, because guessing would
 * hand the admin a send that is wrong for her state. There is no "resend confirmation":
 * a magic link sent to an unconfirmed account clears her password (owner decision
 * 2026-11-29), so an unconfirmed self-signup gets the password reset instead.
 */
import type { SignInStatusQuery } from './signInStatusRows';

export type SignInActionId = 'send-invitation' | 'send-sign-in-link' | 'send-password-reset';

export const SIGN_IN_ACTION_LABELS: Record<SignInActionId, string> = {
  'send-invitation': 'Send invitation',
  'send-sign-in-link': 'Send sign-in link',
  'send-password-reset': 'Send password reset',
};

export function signInActionIds(isSiteAdmin: boolean, query: SignInStatusQuery): SignInActionId[] {
  if (!isSiteAdmin || query?.status !== 'ready') return [];
  const { row } = query;
  if (!row.has_account) return ['send-invitation'];
  if (row.email_confirmed_at) return ['send-sign-in-link', 'send-password-reset'];
  // `invited_at` is absent until its migration is applied: absent means "not invited", and
  // the reset works for both kinds of unconfirmed account.
  return row.invited_at != null ? ['send-invitation'] : ['send-password-reset'];
}
