import {
  ENTRIES_CLOSED_MESSAGE,
  isEntryPeriodClosedRefusal,
} from '@/features/registration/entrySubmitErrorCopy';

/**
 * The sentence for an `add_to_waitlist` refusal the exhibitor should read, or null for any other
 * failure. MYK9-3059: the waitlist filled or closed part-way through a checkout. MYK9-3415: entries
 * closed while the exhibitor was on Payment. MYK9-3749: a class this dog may not take again online
 * (withdrawn, declined or moved), named here because the message's class tail is dropped.
 */
export function waitlistRefusalSentence(
  error: { code?: string; message?: string },
  className: string | null | undefined
): string | null {
  if (isEntryPeriodClosedRefusal(error.code, error.message)) return ENTRIES_CLOSED_MESSAGE;
  const message = error.message ?? '';
  if (/^The waitlist (for this show )?(is full|has closed)/.test(message)) return message;
  if (message.startsWith('This class cannot be entered online again ')) {
    return message.replace(/^This class/, className ?? 'This class');
  }
  return null;
}
