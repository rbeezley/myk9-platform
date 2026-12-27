/**
 * MYK9-3666: one staff submission, remembered until the server's answer is known.
 *
 * When the connection drops while an entry is being sent, it may have been saved. The server
 * returns the first result for a repeated submission id, so the same entry pressed again keeps its
 * id: it cannot enter the dog or record the money twice. Unless the server refused the first send, the entry must
 * not be saved on the device either, which would be a second copy.
 */
import type { submitShowEntries } from '@/services/database/entries';
import { serverUnreachable } from '@/services/database/registrations/serverUnreachable';
import { PlainEntryError } from './entrySubmitErrorCopy';

export interface StaffEntryAttempt {
  contentKey: string;
  submissionId: string;
  /** Sent, and the server did not refuse the first send. */
  mayBeSaved: boolean;
}

/** Held by the wizard for the life of one entry. */
export interface StaffEntryAttemptRef {
  current: StaffEntryAttempt | null;
}

export const ENTRY_UNCONFIRMED_MESSAGE =
  'The internet dropped before myK9Show confirmed this entry, so it may already be saved. Keep this page open and save again once you are back online. The same entry is not added twice.';

export const ENTRY_UNCONFIRMED_CHANGED_MESSAGE =
  'This entry was sent before the internet dropped, and may already be saved. Check Entry Forms before you change it here.';

/**
 * A database code (`42501`), an API code (`PGRST301`) or one of our own refusal codes
 * (`waiver_required`) means the server refused the whole submission, so nothing was saved.
 * Anything else is a dropped or cut-off answer: no code, a network code (`EPIPE`), or a lost
 * database connection (class 08).
 */
const REFUSAL_CODE = /^(?!08)(?=.*\d)[0-9A-Z]{5}$|^PGRST[0-9A-Z]+$|^[a-z]+(_[a-z]+)+$/;

export function serverRefused(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === 'string' && REFUSAL_CODE.test(code);
}

/**
 * The attempt for this content: the same one for the same content, a new one otherwise. Content
 * changed after a copy may have been saved is refused: she checks Entry Forms first.
 */
export function attemptFor(ref: StaffEntryAttemptRef, contentKey: string): StaffEntryAttempt {
  const held = ref.current;
  if (held?.contentKey === contentKey) return held;
  if (held?.mayBeSaved) throw new PlainEntryError(ENTRY_UNCONFIRMED_CHANGED_MESSAGE);
  ref.current = { contentKey, submissionId: crypto.randomUUID(), mayBeSaved: false };
  return ref.current;
}

/** Sends the entries under the attempt's id, and remembers that it may be saved. */
export function trackAttempt(
  attempt: StaffEntryAttempt,
  send: typeof submitShowEntries
): typeof submitShowEntries {
  return async params => {
    // A refused resend says nothing about the first send, which may be saved: the server can refuse
    // (an expired sign-in) before it looks for that submission.
    const resend = attempt.mayBeSaved;
    attempt.mayBeSaved = true;
    try {
      return await send(params);
    } catch (error) {
      if (!resend && serverRefused(error)) attempt.mayBeSaved = false;
      throw error;
    }
  };
}

/** What a failure says when the entry may be saved and no answer came: never "try it again". */
export function wordUnconfirmed(attempt: StaffEntryAttempt | null, error: unknown): unknown {
  if (!attempt?.mayBeSaved || error instanceof PlainEntryError) return error;
  return serverUnreachable(error) ? new PlainEntryError(ENTRY_UNCONFIRMED_MESSAGE) : error;
}
