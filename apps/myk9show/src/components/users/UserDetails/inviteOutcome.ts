/**
 * What `admin-invite-user` reports when it answers 200 but did NOT send anything
 * (the person is gone, or an `onlyIfNeverSignedIn` guard declined). Every caller
 * of the function maps its response through here, so none of them can announce
 * "Invitation sent" for a result that sent nothing.
 */

import { formatRelativeTime } from '@/utils/format';
import type { InviteResponse } from './useSendUserInvitation';

/**
 * "Already sent 2 minutes ago." when the function declined because the same email went
 * out within its window (MYK9-2559), else null. A notice, not a failure: that email works.
 */
export function inviteAlreadySentMessage(data: InviteResponse | null | undefined): string | null {
  if (data?.outcome !== 'already_sent' || !data.sentAt) return null;
  const sentAt = new Date(data.sentAt);
  if (Number.isNaN(sentAt.getTime())) return 'Already sent a few minutes ago.';
  return `Already sent ${formatRelativeTime(sentAt)}.`;
}

/** The honest "nothing was sent" message for this response, or null when an email went out. */
export function inviteNotSentMessage(data: InviteResponse | null | undefined): string | null {
  switch (data?.outcome) {
    case 'not_found':
      return 'This person no longer exists — no invitation was sent.';
    case 'skipped':
      return 'This person has already signed in — no invitation was sent.';
    case 'use_password_reset':
      return 'This person has not confirmed their email, so no invitation was sent. Send a password reset instead: it confirms their email and lets them set a password.';
    default:
      return null;
  }
}
