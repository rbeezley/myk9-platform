/**
 * MYK9-1823: what /cart says when something fails. The cart store keeps the raw
 * failure (database, network or library text) on `error` for its own logs; this
 * page never shows that text. It shows a sentence it wrote for the action that
 * failed, a sentence the store or stripe-checkout wrote on purpose for the
 * exhibitor, or the fixed fallback.
 */
import { ensureError } from '@myk9/core';
import { OWNER_ADDRESS_REQUIRED_CODE } from '@/features/registration/ownerAddress';
import { CheckoutSessionError } from '@/lib/stripe';
import { CART_CARD_PAUSED_MESSAGE, isPayoutsOffRefusal } from '@/features/payments/cardPausedCopy';
import { logger } from '@/services/LoggingService';
import {
  CART_OPEN_FAILED_MESSAGE,
  CART_OPEN_TIMED_OUT_MESSAGE,
} from '@/store/cartStore.ensureCart';
import { RECOVERY_FAILED_MESSAGE } from '@/store/cartStore.recovery';

export const CART_ERROR = {
  removeFailed:
    'We could not finish removing that class. Restart the app to see what is still in your entry.',
  clearFailed:
    'We could not finish clearing your entry. Restart the app to see what is still in it.',
  waitlistFailed:
    'We could not finish your waitlist requests, and nothing was charged. Check your entries to see which were saved, then try again.',
  checkoutFailed: 'We could not open the payment page, so nothing was charged. Try again.',
  /** MYK9-2340: the cart the wizard filled holds lines it did not add (another window). */
  cartHasOtherLines:
    'Your entry has classes added in another window. Check them here, then pay. Nothing was charged.',
  signedOut: 'You were signed out. Sign in again, then pay for your entry.',
  unknown:
    'Something went wrong with your entry. Restart the app to see what is in it, then try again.',
} as const;

/**
 * MYK9-2903: add_to_waitlist refused a line's handler (HINT handler_unavailable): that person's
 * record was merged into another. The line has to be added again with the handler chosen fresh.
 * `savedClassNames` are wait-list requests saved before the refusal, which have left the cart.
 */
export function handlerUnavailableMessage(
  className: string | null,
  savedClassNames: readonly (string | null | undefined)[] = []
): string {
  const where = className?.trim() ? ` for ${className.trim()}` : '';
  const refused = `The handler you chose${where} is no longer available, and nothing was charged. Remove that class, add it again and choose the handler, then try again.`;
  return withSavedWaitlistRequests(refused, savedClassNames);
}

/**
 * MYK9-3064: add_to_waitlist refused a line because the dog has not accepted a waiver the show
 * requires (HINT waiver_required). `serverSentence` names the waivers.
 */
export function waiverRequiredMessage(
  serverSentence: string,
  savedClassNames: readonly (string | null | undefined)[] = []
): string {
  const sentence = serverSentence.trim().replace(/\.?$/, '.');
  const refused = `${sentence} Nothing was charged. Open your entry, read the waivers and type your full name, then try again.`;
  return withSavedWaitlistRequests(refused, savedClassNames);
}

/** Names wait-list requests saved before a refusal, which have left the cart. */
export function withSavedWaitlistRequests(
  refused: string,
  savedClassNames: readonly (string | null | undefined)[]
): string {
  if (savedClassNames.length === 0) return refused;
  const names = Array.from(
    new Set(savedClassNames.map(name => name?.trim()).filter((name): name is string => !!name))
  );
  const plural = savedClassNames.length > 1;
  const forClasses =
    names.length === 0
      ? ''
      : names.length === 1
        ? ` for ${names[0]}`
        : ` for ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${plural ? 'Your waitlist requests' : 'Your waitlist request'}${forClasses} ${plural ? 'are' : 'is'} saved. ${refused}`;
}

/**
 * MYK9-3059: the show's waitlist filled or closed part-way through a checkout. `serverMessage` is
 * add_to_waitlist's sentence (its ": <class>" tail is dropped); requests saved before it left the
 * cart and are named so the exhibitor knows they are placed.
 */
export function waitlistRefusedMessage(
  serverMessage: string,
  savedClassNames: readonly (string | null | undefined)[] = []
): string {
  const refused = `${serverMessage.replace(/:.*$/s, '').replace(/\.$/, '')}. Nothing was charged.`;
  const names = Array.from(
    new Set(savedClassNames.map(name => name?.trim()).filter((name): name is string => !!name))
  );
  if (savedClassNames.length === 0) return refused;
  const plural = savedClassNames.length > 1;
  const forClasses = names.length === 0 ? '' : ` for ${names.join(', ')}`;
  return `${plural ? 'Your waitlist requests' : 'Your waitlist request'}${forClasses} ${plural ? 'are' : 'is'} saved. ${refused}`;
}

/** Sentences the cart store writes to `error` on purpose, for the exhibitor to read. */
const STORE_WORDED = new Set<string>([
  RECOVERY_FAILED_MESSAGE,
  CART_OPEN_FAILED_MESSAGE,
  CART_OPEN_TIMED_OUT_MESSAGE,
]);

/**
 * stripe-checkout's 403, 404, 409 and 503 bodies are all written for the
 * exhibitor and say something the fallback cannot (class filled, fees re-priced,
 * entries closed, club cannot take cards, spots could not be held). Its 400, 405
 * and 500 bodies are developer text, a raw catch-all, or "try again" sentences
 * the fixed fallback already covers, so they get the fallback.
 */
const SERVER_WORDED_STATUSES = new Set([403, 404, 409, 503]);

/** The sentence for a failed Pay: the server's own words when it wrote them for people. */
export function checkoutErrorMessage(err: unknown): string {
  if (!(err instanceof CheckoutSessionError)) return CART_ERROR.checkoutFailed;
  if (err.status === 401) return CART_ERROR.signedOut;
  // MYK9-2166: the club's payouts are off. Card payment is paused; it is not a failed payment.
  if (err.fromServerBody && isPayoutsOffRefusal(err.status, err.message)) {
    return CART_CARD_PAUSED_MESSAGE;
  }
  const serverWorded =
    err.fromServerBody &&
    (err.code === OWNER_ADDRESS_REQUIRED_CODE ||
      (err.status !== null && SERVER_WORDED_STATUSES.has(err.status)));
  return serverWorded && err.message ? err.message : CART_ERROR.checkoutFailed;
}

/** Log the raw Pay failure, and return the sentence the exhibitor sees for it. */
export function reportCheckoutFailure(err: unknown, cartId: string): string {
  const status = err instanceof CheckoutSessionError ? err.status : null;
  logger.error('Checkout did not start', 'CartPage', { cartId, status }, ensureError(err));
  return checkoutErrorMessage(err);
}

/**
 * What the cart's error alert shows for the store's `error`. `pageMessage` is the
 * last sentence the page itself set; anything else the store holds is shown only
 * if the store wrote it for people.
 */
export function cartErrorForDisplay(
  storeError: string | null,
  pageMessage: string | null
): string | null {
  if (!storeError) return null;
  if (storeError === pageMessage || STORE_WORDED.has(storeError)) return storeError;
  return CART_ERROR.unknown;
}
