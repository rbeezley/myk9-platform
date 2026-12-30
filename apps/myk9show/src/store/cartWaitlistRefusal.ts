import {
  ENTRIES_CLOSED_MESSAGE,
  isEntryPeriodClosedRefusal,
} from '@/features/registration/entrySubmitErrorCopy';

/**
 * The sentence for an `add_to_waitlist` refusal the exhibitor should read, or null for any other
 * failure. MYK9-3059: the waitlist filled or closed part-way through a checkout. MYK9-3415: entries
 * closed while the exhibitor was on Payment. MYK9-3749: a class this dog may not take again (either
 * wording: the exhibitor's, or the one a secretary entering their own dog gets). The server's words
 * stand; its ": <class (trial)>" tail moves to the front, as `waitlistRefusedMessage` drops it.
 */
export function waitlistRefusalSentence(error: { code?: string; message?: string }): string | null {
  if (isEntryPeriodClosedRefusal(error.code, error.message)) return ENTRIES_CLOSED_MESSAGE;
  const message = error.message ?? '';
  if (/^The waitlist (for this show )?(is full|has closed)/.test(message)) return message;
  const refusal = /^(This class cannot be (?:entered online again|waitlisted)\b.*?): (.+)$/s.exec(
    message
  );
  if (!refusal) return null;
  const [, sentence, label = ''] = refusal;
  return `${label.replace(/:/g, ' -')} was not added to the waitlist. ${sentence}`;
}
