// supabase/functions/admin-invite-user/inviteUserHandler.ts
//
// PRA-2026-07-31-01 / MYK9-131.
//
// WHY THIS EXISTS. `/admin/users` → "Create User" defaulted "Send Invitation
// Email" to on, but submission only inserted an unclaimed `people` row.
// `sendInviteEmail` never reached a service, so the operator saw a success
// state while the recipient got nothing and had no auth identity at all.
//
// Everything downstream of the invite already existed — this is a wiring gap,
// not a missing feature:
//
//   1. this function creates the auth user (via generateLink type 'invite'),
//   2. `handle_new_user()` (20260625000000) fires AFTER INSERT on auth.users,
//      matches the admin-created `people` row on LOWER(email) where
//      auth_user_id IS NULL, and adopts it,
//   3. `propagate_people_auth_user_id_trigger` (migration 159) copies the new
//      auth uid into the `user_roles` rows the dialog already wrote.
//
// Migration 159's own header describes exactly this scenario ("a pre-assigned
// secretary or club admin ... people row created with auth_user_id = NULL").
// The roles assigned before the identity exists therefore resolve the moment
// the invite is accepted. Nothing here needs a migration.
//
// DELIVERY: generateLink + Resend, NOT auth.admin.inviteUserByEmail().
// inviteUserByEmail makes GoTrue send the mail, and GoTrue hard-caps sends at
// ~2/hour while the Custom SMTP slot is empty — the Resend *hook* does not lift
// that cap, because the throttle fires before the hook runs (see
// docs/operations/supabase-auth-email.md). Onboarding a club's staff would die
// on the third invite. generateLink returns the link without sending, so
// delivering it through Resend ourselves bypasses GoTrue's counter entirely.
// This is the same pattern send-waitlist-invite already uses in production.
//
// Deps are injected rather than read from Deno.env inside the handler so this
// module stays loadable under vitest (see admin-generate-reset-link for the
// same extract-for-testability split).

import type { HandlerCtx } from '../_shared/http/handler.ts';
import { HttpError } from '../_shared/http/responses.ts';
import { applyActiveRoleValidity, rolesInclude } from '../_shared/roleValidity.ts';
import { STEP_UP_REQUIRED_CODE, stepUpRefusal } from '../_shared/stepUpReauth.ts';
import { sendAdminAuthEmail, type AdminSendDeps } from '../_shared/adminAuthEmail.ts';
import {
  findRecentAdminSend,
  recordAdminSend,
  type AdminSendType,
  type AlreadySentResult,
} from '../_shared/adminSendWindow.ts';
import { buildAuthActionUrl } from '../send-auth-email/actionUrl.ts';
import { buildAdminInviteHtml, buildAdminSignInHtml, SIGNIN_EMAIL_SUBJECT } from './inviteEmail.ts';

export interface InviteUserRequest {
  email?: string;
  firstName?: string;
  roleLabels?: string[];
  redirectPath?: string;
  /**
   * The `people` row this invitation is for, when resending to someone who
   * already exists. Makes the resend authoritative on the AUTH IDENTITY rather
   * than the contact email — see resolveIdentityEmail. Optional: the create
   * flow has no person to resolve yet.
   */
  personId?: string;
  /**
   * Bulk invites set this (initial dispatch AND every retry). A single resend
   * deliberately re-invites an existing account by magic link, but a bulk send
   * is aimed at people who have never signed in: when the resolved identity has
   * already signed in, nothing is sent and the result is `skipped`. The SERVER
   * decides this from the live auth record, so no client-side snapshot (a retry
   * fires minutes later, from a toast) can email someone who has since signed in.
   */
  onlyIfNeverSignedIn?: boolean;
  /** The admin chose to send again: skips the already-sent guard and nothing else. */
  force?: boolean;
}

/** What actually happened, so the UI can tell the operator the truth. */
export type InviteOutcome = 'invited' | 'reinvited';

/** The personId no longer exists, so nothing was sent. A normal result, not an error. */
export interface InviteNotFoundResult {
  ok: true;
  outcome: 'not_found';
}

/** No email was sent because `onlyIfNeverSignedIn` found a signed-in account. A normal result, not an error. */
export interface InviteSkippedResult {
  ok: true;
  outcome: 'skipped';
  reason: 'already_signed_in';
}

/**
 * Nothing was sent: this person signed up herself and never confirmed her email (or the
 * record cannot say otherwise). A magic link would sign her in once and wipe the password she
 * chose (Supabase Auth recoverVerify clears an unconfirmed password), so the admin sends a
 * password reset instead, which confirms her email and lets her set a new password. A normal
 * result (HTTP 200), like `not_found`, so every caller can say so plainly.
 */
export interface InviteUsePasswordResetResult {
  ok: false;
  outcome: 'use_password_reset';
}

export interface InviteUserResult {
  ok: true;
  outcome: InviteOutcome;
  /**
   * The address the link was ACTUALLY sent to. It differs from the requested
   * email whenever the contact address drifted from the auth identity, and the
   * UI must show this rather than what it asked for — telling an operator the
   * link went somewhere it did not is the failure MYK9-131 was about.
   */
  deliveredTo: string;
}

export type InviteUserDeps = AdminSendDeps;

/**
 * Only a site admin may mint an identity. Same gate as admin-generate-reset-link
 * and admin-delete-user — `ctx.supabase` is the SERVICE ROLE client, so RLS is
 * not doing this for us and the check must be explicit.
 */
async function assertSiteAdmin(
  supabase: HandlerCtx<InviteUserRequest>['supabase'],
  authUserId: string
): Promise<string> {
  const { data: callerPerson, error: callerError } = await supabase
    .from('people')
    .select('id')
    .eq('auth_user_id', authUserId)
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

  return callerPerson.id;
}

/**
 * Where the invitation link should land, as a URL GoTrue will accept and
 * buildAuthActionUrl will carry forward intact.
 *
 * `safePath` must already have been vetted as same-origin ('' for none).
 * Exported for direct testing: the branch that matters is a path that IS the
 * callback but carries its own destination.
 */
export function resolveInviteRedirect(siteUrl: string, safePath: string): string {
  const callback = `${siteUrl}/auth/callback`;
  if (!safePath) return callback;

  let parsed: URL;
  try {
    parsed = new URL(safePath, siteUrl);
  } catch {
    return callback;
  }

  // Already a callback URL — keep it whole, including any returnTo it carries.
  if (parsed.pathname === '/auth/callback') {
    return parsed.toString();
  }

  return `${callback}?returnTo=${encodeURIComponent(safePath)}`;
}

/**
 * The email of the auth identity this person ALREADY has, if any.
 *
 * MYK9-134. Nothing syncs `people.email` to `auth.users.email` — verified
 * against the applied database: no trigger on either table does it, while
 * UserEditPanel edits the contact email freely. So the two drift the moment an
 * admin corrects someone's address.
 *
 * Inviting by the drifted contact email would ask GoTrue to mint a SECOND
 * identity. `handle_new_user` then cannot adopt the existing `people` row (its
 * link branch requires `auth_user_id IS NULL`), falls through to its INSERT
 * branch, and dies on the `people_email_unique` index — surfacing as an opaque
 * 500 on what the operator asked to be a resend.
 *
 * Resolving through `auth_user_id` makes a resend depend on identity, not on an
 * editable field.
 *
 * FAILS CLOSED. A lookup error must NOT read as "no identity": that would fall
 * back to inviting the editable contact email and re-enter the exact
 * duplicate-identity path above, on a transient database blip. `none` is
 * reserved for a person genuinely without an identity — the ordinary
 * first-invite case.
 */
type IdentityLookup =
  // `email` is the person row's CURRENT contact email, read here and never taken
  // from the request: a bulk batch queues calls, so an email the client captured
  // at dispatch can be stale by the time its call runs.
  | { status: 'none'; email: string | null }
  | { status: 'not_found' }
  | {
      status: 'found';
      email: string;
      hasSignedIn: boolean;
      emailConfirmed: boolean;
      /** An admin invited this identity (GoTrue sets `invited_at` only on an invitation). */
      wasInvited: boolean;
    }
  | { status: 'error' };

async function resolveIdentityEmail(
  supabase: HandlerCtx<InviteUserRequest>['supabase'],
  personId: string
): Promise<IdentityLookup> {
  const { data: person, error } = await supabase
    .from('people')
    .select('auth_user_id, email')
    .eq('id', personId)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) return { status: 'error' };
  // No error and no row: the person was deleted or never existed. Distinct from
  // a failed lookup; this is a definite answer, so nothing is sent.
  if (!person) return { status: 'not_found' };
  let authUserId: string | null = person.auth_user_id;
  if (!authUserId) {
    // MYK9-3754: a sign-up that has not confirmed its email is not linked to the person
    // yet, but it is still her account and must be treated as one.
    const pending = await supabase.rpc('pending_sign_up_for_person', { p_person_id: personId });
    if (pending.error) return { status: 'error' };
    authUserId = pending.data as string | null;
  }
  if (!authUserId) {
    const rowEmail = typeof person.email === 'string' ? person.email.trim().toLowerCase() : '';
    return { status: 'none', email: rowEmail || null };
  }

  const { data: authUser, error: authError } = await supabase.auth.admin.getUserById(authUserId);
  // An identity that exists but has no email cannot receive a link either —
  // that is a broken state, not an invitation opportunity.
  if (authError || !authUser?.user?.email) return { status: 'error' };

  return {
    status: 'found',
    email: authUser.user.email,
    hasSignedIn: !!authUser.user.last_sign_in_at,
    emailConfirmed: !!authUser.user.email_confirmed_at,
    wasInvited: !!authUser.user.invited_at,
  };
}

/** GoTrue signals "this email already has an auth user" in several shapes. */
function isAlreadyRegistered(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  if (error.code === 'email_exists') return true;
  const message = (error.message ?? '').toLowerCase();
  return message.includes('already been registered') || message.includes('already registered');
}

export async function inviteUserHandler(
  { req, body, user, supabase }: HandlerCtx<InviteUserRequest>,
  deps: InviteUserDeps
): Promise<
  | InviteUserResult
  | InviteSkippedResult
  | InviteNotFoundResult
  | InviteUsePasswordResetResult
  | AlreadySentResult
> {
  if (!user) {
    throw new HttpError(401, 'Authentication failed');
  }

  // MYK9-2559: every send is recorded against a person and guarded per person, so a request
  // without one is refused up front, before any lookup, link or email. Every app caller
  // creates or opens the person first.
  if (!body.personId) {
    throw new HttpError(
      400,
      'Choose the person to invite. Create or open their record first.',
      'person_required'
    );
  }

  await assertSiteAdmin(supabase, user.id);

  // MYK9-1393: an invitation mints a sign-in for an account that may already hold roles
  // (staff are created with their roles assigned), so it needs a password confirmed in the
  // last five minutes (MYK9-1208). After the site-admin check, before any identity lookup,
  // link generation or email.
  if (stepUpRefusal(req.headers.get('Authorization') ?? '')) {
    throw new HttpError(403, STEP_UP_REQUIRED_CODE);
  }

  if (!deps.resendApiKey) {
    // Fail loudly rather than reporting a send that cannot happen — reporting
    // success without delivery is the exact bug this function exists to fix.
    throw new HttpError(500, 'RESEND_API_KEY not configured');
  }

  const requestedEmail = body.email?.trim().toLowerCase();
  if (!requestedEmail) {
    throw new HttpError(400, 'email is required');
  }

  // An existing identity wins over the request's contact email — see
  // resolveIdentityEmail for why they can disagree.
  const lookup: IdentityLookup = body.personId
    ? await resolveIdentityEmail(supabase, body.personId)
    : { status: 'none', email: null };

  if (lookup.status === 'not_found') {
    return { ok: true, outcome: 'not_found' };
  }

  if (lookup.status === 'error') {
    // Abort rather than guess. Falling back to the contact email here is what
    // creates the duplicate identity this resolution exists to prevent.
    throw new HttpError(503, 'Could not verify this account. Please try again.');
  }

  // Bulk guard, read from the live auth record just resolved. Before the email
  // machinery so nothing is minted or sent for someone who has signed in.
  if (body.onlyIfNeverSignedIn && lookup.status === 'found' && lookup.hasSignedIn) {
    return { ok: true, outcome: 'skipped', reason: 'already_signed_in' };
  }

  // An unconfirmed identity is either an invitation nobody accepted (she has no password of
  // her own, so inviting again loses nothing) or a self-signup (she chose a password, and a
  // magic link would clear it). Only `invited_at` tells them apart; when it is absent, or
  // anything else is unclear, send nothing and point to the password reset.
  if (lookup.status === 'found' && !lookup.emailConfirmed && !lookup.wasInvited) {
    return { ok: false, outcome: 'use_password_reset' };
  }
  const pendingInvitation = lookup.status === 'found' && !lookup.emailConfirmed;

  const identityEmail = lookup.status === 'found' ? lookup.email : null;
  // With a personId the SERVER is authoritative for the address: the identity's
  // email if linked, else the person row's current contact email. The request's
  // email is only the address for a brand-new invite that has no person yet.
  const rowEmail = body.personId && lookup.status === 'none' ? lookup.email : null;
  if (body.personId && lookup.status === 'none' && !rowEmail) {
    throw new HttpError(400, 'This person has no email address');
  }
  const email = identityEmail ?? rowEmail ?? requestedEmail;

  // MYK9-2559: which email this is, decided from the live identity. An invitation nobody
  // accepted is sent again as an invitation (same copy, same type), so a rerun inside the
  // window finds the first send. A confirmed identity gets a sign-in link.
  const plannedType: AdminSendType =
    !identityEmail || pendingInvitation ? 'admin_invitation' : 'admin_signin_link';

  // Double-click guard: the same person, type and recipient within the window. Read BEFORE
  // generateLink, since minting a link replaces the one already sent. `force` (the admin chose
  // to send again) skips it. Needs a person to key on; a brand-new invite has none yet.
  if (body.personId && !body.force) {
    const sentAt = await findRecentAdminSend(supabase, body.personId, plannedType, email);
    if (sentAt) return { ok: true, outcome: 'already_sent', sentAt };

    // A person with no linked identity whose address is ALREADY in Auth is sent a sign-in link
    // below (the "already registered" fallback), not an invitation. Guard that type too.
    if (plannedType === 'admin_invitation') {
      const signInSentAt = await findRecentAdminSend(
        supabase,
        body.personId,
        'admin_signin_link',
        email
      );
      if (signInSentAt) return { ok: true, outcome: 'already_sent', sentAt: signInSentAt };
    }
  }

  // Only allow same-origin destinations; a caller-supplied absolute URL would
  // make this an open redirect that leaks a single-use credential. `//host` is
  // rejected alongside `https://host` — it is protocol-relative, so it reads as
  // an absolute URL to a browser despite starting with a slash.
  const requestedPath = body.redirectPath ?? '';
  const isSameOriginPath = requestedPath.startsWith('/') && !requestedPath.startsWith('//');

  // The destination must travel as `returnTo` ON the callback URL, not as the
  // callback URL itself: buildAuthActionUrl only carries redirect params
  // forward when the supplied URL's pathname is exactly /auth/callback, so
  // passing `${siteUrl}/admin/users` would silently drop the destination and
  // land a re-invite on `/`.
  //
  // Compare the parsed pathname, not a prefix — `/auth/callback?returnTo=...`
  // starts with the callback path but carries a destination that a prefix test
  // would throw away.
  const redirectTo = resolveInviteRedirect(deps.siteUrl, isSameOriginPath ? requestedPath : '');

  // A confirmed identity gets a sign-in link straight away rather than an invite that is
  // guaranteed to come back "already registered". A pending invitation is invited again.
  let outcome: InviteOutcome = identityEmail && !pendingInvitation ? 'reinvited' : 'invited';
  let { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
    type: identityEmail && !pendingInvitation ? 'magiclink' : 'invite',
    email,
    options: { redirectTo },
  });

  if (isAlreadyRegistered(linkError)) {
    // The address already has an auth identity. Do not mint a second one —
    // idempotency is the point. Send a sign-in link instead so an invite that
    // expired before acceptance is still recoverable, and tell the caller the
    // outcome differed so the UI can say so rather than claiming a new invite.
    outcome = 'reinvited';
    ({ data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: { redirectTo },
    }));
  }

  // Email OUR callback URL built from hashed_token — NOT properties.action_link.
  //
  // action_link points at GoTrue's own /verify endpoint, which verifies
  // server-side and 302s to redirect_to with the session in the URL *fragment*
  // (#access_token=...&type=invite). AuthCallbackPage only parses the
  // `?token_hash=&type=` query shape, so an action_link invite lands in its
  // OAuth branch and routes to `/` — signing the recipient in once and
  // stranding them, because an invited account has no password yet.
  //
  // buildAuthActionUrl produces the query shape the callback page already
  // understands, and is the same helper send-auth-email uses to render every
  // other auth email in this repo.
  const tokenHash = linkData?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    console.error('generateLink failed', linkError);
    throw new HttpError(500, linkError?.message ?? 'Failed to generate invitation link');
  }

  const actionLink = buildAuthActionUrl(deps.siteUrl, {
    tokenHash,
    // A re-invite is a magiclink, which verifies without demanding a password;
    // a first invite must land on password setup.
    actionType: outcome === 'reinvited' ? 'magiclink' : 'invite',
    redirectTo,
  });

  // An invite that turned out to be "already registered" was sent as a sign-in link.
  const sentType: AdminSendType =
    plannedType === 'admin_invitation' && outcome === 'reinvited'
      ? 'admin_signin_link'
      : plannedType;

  // Subject, body and button follow the type actually sent, fallback included.
  const copyFirstName = body.firstName ?? '';
  let subject = "You've been invited to myK9Show";
  let html: string;
  if (sentType === 'admin_signin_link') {
    subject = SIGNIN_EMAIL_SUBJECT;
    html = buildAdminSignInHtml({ firstName: copyFirstName, actionUrl: actionLink });
  } else {
    html = buildAdminInviteHtml({
      firstName: copyFirstName,
      actionUrl: actionLink,
      inviterName: '',
      roleLabels: body.roleLabels ?? [],
    });
  }

  const messageId = await sendAdminAuthEmail(deps, {
    to: email,
    subject,
    html,
    // One key per minted link, reused only by this email's own delivery retries. A key shared
    // between sends would make Resend replay the first response for a replacement link and
    // send nothing, while the log recorded a send. Double-clicks are the guard's job above.
    idempotencyKey: `admin-invite-${crypto.randomUUID()}`,
    emailType: sentType,
    // The auth identity now exists but no email went out. 502 so the UI can
    // tell the operator the account was created and the invite was NOT sent,
    // rather than silently implying delivery.
    failureMessage: 'Invitation email failed to send',
  });

  await recordAdminSend(supabase, {
    personId: body.personId ?? null,
    emailType: sentType,
    recipientEmail: email,
    resendMessageId: messageId,
  });

  // Deliberately does NOT return the action link (unlike admin-generate-reset-link):
  // an invitation link is a single-use credential for an identity nobody has
  // claimed yet, and it has no reason to travel back through the browser.
  return { ok: true, outcome, deliveredTo: email };
}
