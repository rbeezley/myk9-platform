/**
 * The sign-in sends on the person page's Actions menu (MYK9-2559, plan Design 4).
 *
 * Which items appear is `signInActionIds`' decision, keyed on the site-admin read of her
 * account. "Send Invitation" and "Send Sign-In Link" go through `useSendUserInvitation`
 * unchanged. "Send password reset" calls `admin-generate-reset-link`, which emails the link
 * to the address on her sign-in account: the site admin never sees the link or sets a password.
 */
import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { notifications } from '@/lib/notifications';
import { logger } from '@/services/LoggingService';
import { queryKeys } from '@/lib/queryClient';
import type { PageExtraAction } from '@/features/actions/pageEditTarget';
import {
  isEdgeStepUpRefusal,
  isStepUpRefusalError,
  stepUpRefusalError,
} from '@/features/step-up/edgeStepUpRefusal';
import { inviteAlreadySentMessage, resetNotSentMessage } from './inviteOutcome';
import { SIGN_IN_ACTION_LABELS, signInActionIds } from './signInActionState';
import type { SignInStatusQuery } from './signInStatusRows';
import { useSendUserInvitation } from './useSendUserInvitation';

interface ResetLinkResponse {
  outcome?: 'sent' | 'already_sent' | 'no_account' | 'not_found';
  sentAt?: string;
  /** The address the link went to. */
  deliveredTo?: string;
}

async function invokeAdminResetLink(personId: string): Promise<ResetLinkResponse | null> {
  const { data, error } = await supabase.functions.invoke('admin-generate-reset-link', {
    body: { personId },
  });
  if (error) throw (await isEdgeStepUpRefusal(error)) ? stepUpRefusalError() : error;
  return data as ResetLinkResponse | null;
}

export function useSendPasswordReset() {
  const queryClient = useQueryClient();
  // isPending lags a render behind the click; the ref does not. Without this a
  // double-click sends two emails.
  const inFlight = useRef(false);

  const mutation = useMutation({
    mutationFn: invokeAdminResetLink,
    onSuccess: (data, personId) => {
      // Sent moments ago: a notice, not a failure. That email still works.
      const alreadySent = inviteAlreadySentMessage(data);
      if (alreadySent) {
        notifications.info(alreadySent);
        return;
      }
      const notSent = resetNotSentMessage(data);
      if (notSent) {
        notifications.error(notSent);
        queryClient.invalidateQueries({ queryKey: queryKeys.users.signInStatus(personId) });
        return;
      }
      // Success only on the function's own "sent"; a null body or an outcome this app does not
      // know is not evidence that an email went out.
      if (data?.outcome === 'sent') {
        // Name only the address the function reports; no fallback to the contact email, which
        // can differ from the sign-in account's.
        notifications.success(
          data.deliveredTo ? `Password reset sent to ${data.deliveredTo}.` : 'Password reset sent.'
        );
      } else {
        notifications.error('No password reset was sent. Please try again.');
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.users.signInStatus(personId) });
    },
    onError: (error: Error, personId) => {
      if (isStepUpRefusalError(error)) {
        notifications.error(`No password reset was sent. ${error.message}`);
        return;
      }
      logger.error('Failed to send password reset:', 'admin', { personId }, error);
      notifications.error('Could not send the password reset. Please try again.');
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });

  const sendPasswordReset = (personId: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    mutation.mutate(personId);
  };

  return { sendPasswordReset, isSending: mutation.isPending };
}

interface UseSignInActionsOptions {
  personId: string;
  email: string | null | undefined;
  firstName: string;
  roleNames: string[];
  isSiteAdmin: boolean;
  query: SignInStatusQuery;
}

/** The Actions-menu items that fit this person's sign-in state; none while it is unresolved. */
export function useSignInActions({
  personId,
  email,
  firstName,
  roleNames,
  isSiteAdmin,
  query,
}: UseSignInActionsOptions): PageExtraAction[] {
  const invitation = useSendUserInvitation();
  const reset = useSendPasswordReset();
  const sending = invitation.isSending || reset.isSending;

  return signInActionIds(isSiteAdmin, query).map(id => ({
    id,
    label: SIGN_IN_ACTION_LABELS[id],
    icon: 'send' as const,
    disabledReason: sending ? 'Sending…' : undefined,
    run: () =>
      id === 'send-password-reset'
        ? reset.sendPasswordReset(personId)
        : invitation.sendInvitation({ personId, email, firstName, roleNames }),
  }));
}
