/**
 * What the admin send functions (`admin-invite-user`, `admin-generate-reset-link`) report
 * when they answer 200 but did NOT send anything (the person is gone, there is no account, or
 * a guard declined). Every caller maps its response through here, so none of them can
 * announce "sent" for a result that sent nothing.
 */

import { formatRelativeTime } from '@/utils/format';
import type { InviteResponse } from './useSendUserInvitation';

/** Where the refusal is shown, so it can name a control that exists on that screen. */
export type InviteMessageSurface = 'person' | 'dialog';

const RESET_BENEFIT = 'it confirms their email and lets them set a password.';

/**
 * "Already sent 2 minutes ago." when the function declined because the same email went
 * out within its window (MYK9-2559), else null. A notice, not a failure: that email works.
 * Takes either send function's answer.
 */
export function inviteAlreadySentMessage(
  data: { outcome?: string | undefined; sentAt?: string | undefined } | null | undefined
): string | null {
  if (data?.outcome !== 'already_sent' || !data.sentAt) return null;
  const sentAt = new Date(data.sentAt);
  if (Number.isNaN(sentAt.getTime())) return 'Already sent a few minutes ago.';
  return `Already sent ${formatRelativeTime(sentAt)}.`;
}

/** The honest "nothing was sent" message for this response, or null when an email went out. */
export function inviteNotSentMessage(
  data: InviteResponse | null | undefined,
  surface: InviteMessageSurface = 'person'
): string | null {
  switch (data?.outcome) {
    case 'not_found':
      return 'This person no longer exists. No invitation was sent.';
    case 'skipped':
      return 'This person has already signed in. No invitation was sent.';
    case 'use_password_reset':
      return surface === 'dialog'
        ? `This person has not confirmed their email, so no invitation was sent. Open their record and use Send password reset in the Actions menu: ${RESET_BENEFIT}`
        : `This person has not confirmed their email, so no invitation was sent. Use Send password reset in the Actions menu: ${RESET_BENEFIT}`;
    default:
      return null;
  }
}

/** The honest "nothing was sent" message for an `admin-generate-reset-link` answer, or null. */
export function resetNotSentMessage(
  data: { outcome?: string | undefined } | null | undefined
): string | null {
  switch (data?.outcome) {
    case 'not_found':
      return 'This person no longer exists. No password reset was sent.';
    case 'no_account':
      return 'This person has no account to reset. Use Send Invitation instead.';
    default:
      return null;
  }
}
