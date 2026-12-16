/**
 * User-friendly error message mapping.
 *
 * Supabase / PostgREST errors often contain internal details (table names,
 * constraint names, SQL fragments) that should never be shown to end users.
 * This utility maps known error codes to safe, actionable messages.
 */

import { COULD_NOT_REACH_MYK9SHOW } from '@/lib/offlineCopy';
import {
  SIGN_IN_EMAIL_LOCKED_CODE,
  SIGN_IN_EMAIL_LOCKED_MESSAGE,
  SIGN_IN_EMAIL_UNVERIFIABLE_CODE,
  SIGN_IN_EMAIL_UNVERIFIABLE_MESSAGE,
  PERSON_EDIT_NEEDS_CONNECTION_CODE,
  PERSON_EDIT_NEEDS_CONNECTION_MESSAGE,
} from './signInEmailMessages';

/**
 * MYK9-1843: the sentence for a failure nothing more specific is known about:
 * what failed, then what to do. A screen that knows what it was doing words its
 * own ("We couldn't save your details. Try again."); this is the default.
 */
export const GENERIC_FAILURE_MESSAGE = "We couldn't do that. Try again.";

/** Known PostgreSQL / PostgREST error code prefixes and their user-facing messages. */
export const ERROR_CODE_MESSAGES: Record<string, string> = {
  // PostgreSQL class 23 — integrity constraint violations
  '23505':
    "We couldn't save this because one like it already exists. Check the list, then try again.",
  '23503':
    "We couldn't do that because other records still use it. Remove or reassign them, then try again.",
  '23502': "We couldn't save this because a required field is empty. Fill it in, then try again.",
  '23514':
    "We couldn't save this because a value is out of range. Check your entries, then try again.",

  // PostgreSQL class 42 — access / syntax
  '42501': "You don't have permission to perform this action.",
  '42P01': GENERIC_FAILURE_MESSAGE,

  // PostgreSQL class 08 — connection
  '08000': 'We could not reach myK9Show. Please check your connection.',
  '08006': `${COULD_NOT_REACH_MYK9SHOW} Please try again.`,

  // myK9 custom SQLSTATEs (class MK)
  MK001: 'This person still owns dogs. Delete those dogs first.',
  // MYK9-632: the word is Pull everywhere a person reads it. The SQLSTATE and
  // the stored `entry_status` keep their spellings.
  MK002: 'This dog has paid or scored entries. Pull or refund them before deleting.',
  // MYK9-923: the entries trigger refuses an entry under a deleted class, trial
  // or show, whichever writer sent it.
  MK014:
    'This class, trial or show has been deleted, so it can no longer take entries. Refresh to see the current schedule.',

  // MYK9-1045: mark_class_results_verified refuses a check whose scores moved since they were ticked.
  MK015: 'These results were just updated. Look them over, then try again.',

  // MYK9-1473: coin flips for dogs tied on score and time.
  MK016: 'These dogs are no longer tied. Close this and look at the class again.',
  MK017: 'This tie is below the ribbons, so no coin flip is needed.',
  PLACEMENTS_OTHER_ACCOUNT:
    'Another account has unsent placements on this laptop. Sign in with it to send them, then record the flip.',
  PLACEMENTS_NO_ACCOUNT:
    'We could not tell which account is signed in on this laptop. Connect once to refresh your sign-in, then record the flip.',
  PLACEMENTS_PARTLY_SAVED:
    'The coin flip was only partly saved. One group was refused, so look at the class again. An older flip this laptop is holding also could not be cleared: free some space and record the flip again.',
  PLACEMENTS_STALE_FLIP:
    'The new coin flip was saved, but this laptop could not clear an older one waiting to be sent. Free some space and record it again.',
  PLACEMENTS_NOT_KEPT:
    'This laptop could not keep the coin flip because its storage is full or blocked. Free some space and try again.',
  MK018:
    'A tie for a ribbon still needs its coin flip. Record the coin flip, then check the scores.',
  // lock_not_available: set_class_tie_order refuses to wait for a score being saved.
  '55P03': 'Someone is scoring this class right now. Try again in a moment.',

  // Application-level refusals (MYK9-136). These carry copy that is the whole
  // point of the refusal, so they must be mapped — this function discards the
  // original message in production.
  [SIGN_IN_EMAIL_LOCKED_CODE]: SIGN_IN_EMAIL_LOCKED_MESSAGE,
  [SIGN_IN_EMAIL_UNVERIFIABLE_CODE]: SIGN_IN_EMAIL_UNVERIFIABLE_MESSAGE,
  // MYK9-1090: person edits are online-only.
  [PERSON_EDIT_NEEDS_CONNECTION_CODE]: PERSON_EDIT_NEEDS_CONNECTION_MESSAGE,
};

/** Prefix-based fallbacks (e.g. all PGRST codes). */
const ERROR_PREFIX_MAP: Record<string, string> = {
  PGRST: GENERIC_FAILURE_MESSAGE,
};

/**
 * Extracts a user-safe error message from an unknown error value.
 *
 * In development builds the original message is preserved for debugging.
 * In production only mapped / generic messages are returned.
 */
export function getUserFriendlyError(
  error: unknown,
  fallback: string = GENERIC_FAILURE_MESSAGE
): string {
  if (import.meta.env.DEV) {
    // In dev, return the raw message for easier debugging
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    // Plain error objects (e.g. DatabaseError from createDatabaseError) carry
    // their message as a property without being Error instances.
    if (error && typeof error === 'object') {
      const msg = (error as Record<string, unknown>).message;
      if (typeof msg === 'string' && msg) return msg;
    }
    return fallback;
  }

  const code = extractErrorCode(error);
  if (code) {
    const exact = mappedErrorMessage(error);
    if (exact) return exact;
    for (const [prefix, message] of Object.entries(ERROR_PREFIX_MAP)) {
      if (code.startsWith(prefix)) return message;
    }
  }

  return fallback;
}

/**
 * The curated message for an error's exact SQLSTATE or application code, when
 * one is mapped. Unlike {@link getUserFriendlyError} it never echoes a raw message, in
 * development or production, so callers that must never show database text can
 * use it directly.
 */
export function mappedErrorMessage(error: unknown): string | undefined {
  const code = extractErrorCode(error);
  return code ? ERROR_CODE_MESSAGES[code] : undefined;
}

/** Attempt to pull an error `code` from various error shapes. */
export function extractErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;

  const obj = error as Record<string, unknown>;

  // Supabase PostgrestError: { code: string; message: string; details: string; hint: string }
  if (typeof obj.code === 'string') return obj.code;

  // Nested — e.g. error.error.code
  if (obj.error && typeof obj.error === 'object') {
    const inner = obj.error as Record<string, unknown>;
    if (typeof inner.code === 'string') return inner.code;
  }

  return undefined;
}
