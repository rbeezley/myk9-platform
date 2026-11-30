/**
 * useSendUserInvitation — send or resend a sign-in invitation for an EXISTING person.
 *
 * MYK9-134. MYK9-131 made "Create User" mint a real auth identity, but that path
 * only reaches a NEW person: an existing `people` row collides with the
 * case-insensitive partial unique index on `people.email`. So an invitation that
 * expired before acceptance — or a person seeded without an identity, like the
 * `admin@myk9t.com` row that blocks the Admin-minimum launch gate — had no
 * in-app recovery at all.
 *
 * No new backend. `admin-invite-user` already handles both cases and reports
 * which one happened, so the toast can state the outcome truthfully instead of
 * claiming "invitation sent" either way — the exact failure MYK9-131 was about.
 */

import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { notifications } from '@/lib/notifications';
import { logger } from '@/services/LoggingService';
import { queryKeys } from '@/lib/queryClient';
import { inviteAlreadySentMessage, inviteNotSentMessage } from './inviteOutcome';
import {
  isEdgeStepUpRefusal,
  isStepUpRefusalError,
  stepUpRefusalError,
} from '@/features/step-up/edgeStepUpRefusal';

export interface SendInvitationArgs {
  personId: string;
  email: string | null | undefined;
  firstName?: string | null | undefined;
  roleNames?: string[] | undefined;
  /**
   * Bulk sends set this: the SERVER then declines (outcome 'skipped', no email)
   * for an account that has already signed in, judged from the live auth
   * record rather than any client snapshot. A single resend leaves it unset and
   * keeps re-inviting by design.
   */
  onlyIfNeverSignedIn?: boolean | undefined;
  /**
   * The admin chose "Send again" after an already-sent notice: the server skips its
   * double-click guard (and nothing else). Bulk never sets this.
   */
  force?: boolean | undefined;
}

export interface InviteResponse {
  outcome?:
    'invited' | 'reinvited' | 'skipped' | 'not_found' | 'already_sent' | 'use_password_reset';
  reason?: 'already_signed_in';
  /** With outcome 'already_sent': when the email that is still good went out (ISO time). */
  sentAt?: string;
  /** The address the link actually went to — may differ from the contact email. */
  deliveredTo?: string;
}

/**
 * Calls `admin-invite-user` for one existing person. Shared by this hook and the
 * roster's bulk "Send invitation", so both reach the backend the same way.
 */
export async function invokeAdminInvite({
  personId,
  email,
  firstName,
  roleNames,
  onlyIfNeverSignedIn,
  force,
}: SendInvitationArgs): Promise<{ data: InviteResponse | null }> {
  if (!email) {
    throw new Error('NO_EMAIL');
  }
  const { data, error } = await supabase.functions.invoke('admin-invite-user', {
    body: {
      email,
      firstName: firstName ?? '',
      roleLabels: roleNames ?? [],
      // Nothing syncs people.email to auth.users.email, so a person whose
      // address was edited after signup can no longer be found by it. The
      // function resolves the identity from this instead. MYK9-134.
      personId,
      ...(onlyIfNeverSignedIn ? { onlyIfNeverSignedIn: true } : {}),
      ...(force ? { force: true } : {}),
    },
  });
  if (error) throw (await isEdgeStepUpRefusal(error)) ? stepUpRefusalError() : error;
  // The request email is deliberately NOT returned: the toast must have no
  // way to name it, since it can differ from where the link actually went.
  return { data: data as InviteResponse | null };
}

export function useSendUserInvitation() {
  const queryClient = useQueryClient();
  // isPending lags a render behind the click; the ref does not. Without this a
  // double-click sends two emails.
  const inFlight = useRef(false);

  const mutation = useMutation({
    mutationFn: invokeAdminInvite,
    onSuccess: ({ data }, variables) => {
      // Sent moments ago: a notice, not a failure. The server cannot tell whether that link still
      // works, so the admin decides: "Send again" repeats the call with force and replaces it.
      const alreadySent = inviteAlreadySentMessage(data);
      if (alreadySent) {
        notifications.info(`${alreadySent} Sending again replaces that link.`, {
          action: {
            label: 'Send again',
            onClick: () => sendInvitation({ ...variables, force: true }),
          },
        });
        return;
      }
      // A 200 can still mean nothing was sent (person gone / already signed in).
      const notSent = inviteNotSentMessage(data);
      if (notSent) {
        notifications.error(notSent);
        queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
        return;
      }
      // Name the address the backend ACTUALLY delivered to. It differs from the
      // contact email whenever that address drifted from the auth identity, and
      // announcing the wrong one would be the same lie this feature exists to
      // stop telling.
      //
      // No fallback to the contact email when the field is missing. The app and
      // the edge function deploy INDEPENDENTLY — Vercel ships on merge while
      // `supabase functions deploy` is manual — so a newer UI can legitimately
      // meet an older function that does not report a destination. Saying
      // nothing is honest; guessing the contact address is not.
      const deliveredTo = data?.deliveredTo;
      const sentWhat = data?.outcome === 'reinvited' ? 'Sign-in link' : 'Invitation';
      notifications.success(
        deliveredTo ? `${sentWhat} sent to ${deliveredTo}.` : `${sentWhat} sent.`
      );
      // The person now has an auth identity, so the sign-in state shown on the
      // page is stale.
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
    },
    onError: (error: Error, variables) => {
      if (error.message === 'NO_EMAIL') {
        notifications.error('Add an email address before sending an invitation.');
        return;
      }
      if (isStepUpRefusalError(error)) {
        notifications.error(`No invitation was sent. ${error.message}`);
        return;
      }
      logger.error('Failed to send invitation:', 'admin', { personId: variables.personId }, error);
      notifications.error('Could not send the invitation. Please try again.');
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });

  const sendInvitation = (args: SendInvitationArgs) => {
    if (inFlight.current) return;
    inFlight.current = true;
    mutation.mutate(args);
  };

  return { sendInvitation, isSending: mutation.isPending };
}
