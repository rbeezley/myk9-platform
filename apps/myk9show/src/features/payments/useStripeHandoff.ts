import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * How long a page that never left may still be here after sending the browser to Stripe before
 * its button is offered again (a navigation that never started, or was cancelled).
 */
export const STRIPE_HANDOFF_STALL_MS = 20_000;

/** idle: nothing pending. making: the link is being made. sent: the browser was sent to Stripe. */
type HandoffPhase = 'idle' | 'making' | 'sent';

/**
 * The hand-off from a club Payments button to a Stripe page (set-up, resume, change bank).
 *
 * INTENT: a treasurer who comes back from Stripe without finishing, by Back, by the installed
 * app's close (X) or because Stripe's page never loaded, always finds a button she can press
 * again (MYK9-3283). "Opening Stripe" never outlives the hand-off it describes.
 *
 * - One press at a time: while the link is being made, however long that takes (a password
 *   confirmation, a slow request), a second press does nothing.
 * - Back from Stripe can restore this page from the back-forward cache: the button is offered
 *   again and `onReturn` reads the club's state afresh.
 * - The installed app can show Stripe over this page and close it again without a cache restore:
 *   the page was hidden or lost focus and then comes back. That counts as a return too.
 * - A page that never left (no hide, no blur) STRIPE_HANDOFF_STALL_MS after the browser was sent
 *   has not gone anywhere, so the button is offered again. Once the page has left, only its
 *   return re-offers the button, however long the treasurer spends on Stripe's page.
 */
export function useStripeHandoff(onReturn: () => void) {
  const [phase, setPhase] = useState<HandoffPhase>('idle');
  const phaseRef = useRef<HandoffPhase>('idle');
  // Set once the page is hidden or loses focus after the browser was sent to Stripe.
  const leftRef = useRef(false);
  const onReturnRef = useRef(onReturn);
  useEffect(() => {
    onReturnRef.current = onReturn;
  }, [onReturn]);

  const moveTo = useCallback((next: HandoffPhase) => {
    phaseRef.current = next;
    leftRef.current = false;
    setPhase(next);
  }, []);

  useEffect(() => {
    const returned = () => {
      moveTo('idle');
      onReturnRef.current();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) returned();
    };
    const onLeave = () => {
      if (phaseRef.current === 'sent') leftRef.current = true;
    };
    const onBack = () => {
      if (phaseRef.current === 'sent' && leftRef.current) returned();
    };
    const onVisibility = () => (document.visibilityState === 'hidden' ? onLeave() : onBack());
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('blur', onLeave);
    window.addEventListener('focus', onBack);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('blur', onLeave);
      window.removeEventListener('focus', onBack);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [moveTo]);

  useEffect(() => {
    if (phase !== 'sent') return;
    const timer = window.setTimeout(() => {
      if (!leftRef.current) moveTo('idle');
    }, STRIPE_HANDOFF_STALL_MS);
    return () => window.clearTimeout(timer);
  }, [phase, moveTo]);

  /**
   * Makes the Stripe link and sends the browser there. Resolves to the error's message when the
   * link could not be made (the button is offered again at once), or null otherwise.
   */
  const open = useCallback(
    async (makeUrl: () => Promise<string>): Promise<string | null> => {
      if (phaseRef.current !== 'idle') return null;
      moveTo('making');
      try {
        const url = await makeUrl();
        window.location.assign(url);
        moveTo('sent');
        return null;
      } catch (error) {
        moveTo('idle');
        return error instanceof Error ? error.message : 'Something went wrong';
      }
    },
    [moveTo]
  );

  return { isOpening: phase !== 'idle', open };
}
