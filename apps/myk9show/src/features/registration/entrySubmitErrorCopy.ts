/**
 * MYK9-1823: what the wizard's Submit says when sending an entry fails. Thrown
 * text from the database, the network or a library is never shown: it is written
 * for developers and does not say what to do next. A failure this flow words on
 * purpose is thrown as `PlainEntryError` and shown as it is; so are the few
 * refusals `submit_show_entries` words for the exhibitor, told apart by their
 * code. Everything else gets the fixed sentence for the path that failed.
 */
import {
  CAPACITY_UNREADABLE,
  SHOW_ENTRIES_UNREADABLE,
  STRUCTURE_NOT_LOADED,
} from './offlineLateEntryCopy';
import { OWNER_ADDRESS_REQUIRED_CODE } from './ownerAddress';
import { WAIVER_REQUIRED_CODE } from '@/features/waivers/waiverCodes';

/** A failure worded on purpose for the person submitting; its message is shown as it is. */
export class PlainEntryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlainEntryError';
  }
}

/**
 * - `cardCheckout`: the wizard moving the entry into the cart for card payment.
 * - `exhibitorSubmit`: an exhibitor sending their own entry without a card.
 * - `organizerSubmit`: a secretary or club admin saving an entry for someone.
 * - `waitlistJoin`: an exhibitor's "Join waitlist", where every class is a waitlist request.
 * - `drawRequest`: an exhibitor's "Enter the draw" on a random-draw show (MYK9-3045).
 */
export type EntrySubmitPath =
  'cardCheckout' | 'exhibitorSubmit' | 'organizerSubmit' | 'waitlistJoin' | 'drawRequest';

export const ENTRY_SUBMIT_FAILED: Record<EntrySubmitPath, string> = {
  // MYK9-3045: no money moves; a retry is safe because a request is filed once per dog and class.
  drawRequest:
    'We could not enter you in the draw. Your choices are still here, and nothing was charged. Try again.',
  // MYK9-2685: "Join waitlist" takes no money; the cart is emptied when the join fails.
  waitlistJoin: 'We could not add you to the waitlist. Your choices are still here. Try again.',
  cardCheckout:
    'We could not get your entry ready to pay. Your choices are still here, and nothing was charged. Try again.',
  exhibitorSubmit:
    'We could not finish sending your entry. Check your entries to see if it arrived before you try again.',
  organizerSubmit:
    "We could not finish saving this entry. Check the show's Entry Forms tab to see what was saved before you try again.",
};

/**
 * `submit_show_entries` raises these class refusals as whole sentences for the
 * exhibitor (supabase/migrations/20261101213300_myk9_1637_card_money_received.sql),
 * under the same 42501 as its developer-only guards, so the code alone cannot
 * tell them apart. Anchored on the start of our own SQL text; a miss falls back.
 */
const CLASS_CLOSED_REFUSAL =
  /^This class (was cancelled,|has already started,|has finished,|is full and is not taking a waitlist:|cannot be entered online again |already has this dog on its waitlist )/;

/** Said when entries have closed for the show, by the page's own guard and after a refusal. */
export const ENTRIES_CLOSED_MESSAGE =
  'Entries are closed for this show. Contact the show secretary for late-entry help.';

/**
 * MYK9-3415: the close can pass while the exhibitor is still on Payment. `submit_show_entries`,
 * `add_to_waitlist` and `request_entry_draw` all refuse with this sentence plus the show's id.
 */
const ENTRY_PERIOD_CLOSED_REFUSAL = /^entry period has closed for show /;

export function isEntryPeriodClosedRefusal(code: unknown, message: unknown): boolean {
  return (
    code === '42501' && typeof message === 'string' && ENTRY_PERIOD_CLOSED_REFUSAL.test(message)
  );
}

/**
 * MYK9-2520: `submit_show_entries` refuses money the desk says it already has
 * (secretary_paid, group_payment, cash or check received) from someone who may
 * not record money on the show, as a sentence under this HINT. Its sibling,
 * `submitShowEntries`, moves the HINT onto the error's code.
 */
export const DESK_PAYMENT_NOT_ALLOWED_CODE = 'desk_payment_not_allowed';

/**
 * MYK9-2685: a "Join waitlist" press that found a class with room now. Nothing was filed; the
 * wizard keeps the exhibitor on Payment, where the class now shows its price. The same code is
 * the HINT `add_to_waitlist` raises for that case.
 */
export const WAITLIST_SPOT_OPENED_CODE = 'waitlist_spot_opened';

/** The refusal above, worded for the exhibitor (it names the class). */
export class WaitlistSpotOpenedError extends PlainEntryError {
  readonly code = WAITLIST_SPOT_OPENED_CODE;
}

/** A "Join waitlist" press refused because a class it asked to wait for now has room. */
export function isWaitlistSpotOpened(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === WAITLIST_SPOT_OPENED_CODE
  );
}

/**
 * MYK9-2656: the sentence the server uses for the refusal above, said by the client
 * before any write when a held desk payment method meets a caller who may not record money.
 */

export const DESK_PAYMENT_NOT_ALLOWED_MESSAGE = "You can't record a payment for this club's show.";

/** MYK9-2656: the same refusal while this device cannot yet confirm who may record money. */
export const DESK_PAYMENT_RIGHT_UNRESOLVED_MESSAGE =
  "We can't confirm yet that you may record a payment for this show. Wait a moment and try again, or try again once you're back online.";

/**
 * The offline late entry's device-read sentences. They are thrown through the
 * shared `rowsOrThrow` (whose error name a server fallback keys on), so they are
 * known by our own constant rather than by class.
 */
const DEVICE_READ_WORDED = new Set<string>([
  CAPACITY_UNREADABLE,
  STRUCTURE_NOT_LOADED,
  SHOW_ENTRIES_UNREADABLE,
]);

/** `ShowEntriesNotSyncedError` is known by its name, so this module stays free of the sync code. */
function isDeviceReadWorded(error: Error): boolean {
  return error.name === 'ShowEntriesNotSyncedError' || DEVICE_READ_WORDED.has(error.message);
}

function serverWordedMessage(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof message !== 'string' || !message) return null;
  if (
    code === OWNER_ADDRESS_REQUIRED_CODE ||
    code === DESK_PAYMENT_NOT_ALLOWED_CODE ||
    code === WAITLIST_SPOT_OPENED_CODE ||
    // MYK9-3064: the entries check names the waivers still to accept.
    code === WAIVER_REQUIRED_CODE
  ) {
    return message;
  }
  if (code === '42501' && CLASS_CLOSED_REFUSAL.test(message)) return message;
  if (isEntryPeriodClosedRefusal(code, message)) return ENTRIES_CLOSED_MESSAGE;
  return null;
}

/** A plain sentence for a failed Submit. Never the thrown text unless it was worded for people. */
export function entrySubmitErrorMessage(error: unknown, path: EntrySubmitPath): string {
  if (error instanceof PlainEntryError) return error.message;
  if (error instanceof Error && isDeviceReadWorded(error)) return error.message;
  return serverWordedMessage(error) ?? ENTRY_SUBMIT_FAILED[path];
}
