import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * How long a page may still be here after sending the browser to Stripe before its button is
 * offered again. On success the page is gone long before this; a page still here has not left.
 */
export const STRIPE_HANDOFF_STALL_MS = 20_000;

/**
 * The hand-off from a club Payments button to a Stripe page (set-up, resume, change bank).
 *
 * INTENT: a treasurer who comes back from Stripe without finishing, by Back, by the installed
 * app's close (X) or because Stripe's page never loaded, always finds a button she can press
 * again (MYK9-3283). "Opening Stripe" never outlives the hand-off it describes.
 *
 * - One press at a time: a second press while a link is being made does nothing.
 * - Back from Stripe can restore this page from the back-forward cache mid-"Opening": the
 *   button is offered again and `onReturn` reads the club's state afresh.
 * - A page that is still here STRIPE_HANDOFF_STALL_MS after the redirect has not left, so the
 *   button is offered again rather than staying disabled for good.
 */
export function useStripeHandoff(onReturn: () => void) {
  const [isOpening, setIsOpening] = useState(false);
  const inFlightRef = useRef(false);
  const onReturnRef = useRef(onReturn);
  useEffect(() => {
    onReturnRef.current = onReturn;
  }, [onReturn]);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      inFlightRef.current = false;
      setIsOpening(false);
      onReturnRef.current();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  useEffect(() => {
    if (!isOpening) return;
    const timer = window.setTimeout(() => {
      inFlightRef.current = false;
      setIsOpening(false);
    }, STRIPE_HANDOFF_STALL_MS);
    return () => window.clearTimeout(timer);
  }, [isOpening]);

  /**
   * Makes the Stripe link and sends the browser there. Resolves to the error's message when the
   * link could not be made (the button is offered again at once), or null once the browser has
   * been sent.
   */
  const open = useCallback(async (makeUrl: () => Promise<string>): Promise<string | null> => {
    if (inFlightRef.current) return null;
    inFlightRef.current = true;
    setIsOpening(true);
    try {
      window.location.assign(await makeUrl());
      return null;
    } catch (error) {
      inFlightRef.current = false;
      setIsOpening(false);
      return error instanceof Error ? error.message : 'Something went wrong';
    }
  }, []);

  return { isOpening, open };
}
