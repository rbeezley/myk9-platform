import { createContext, useCallback, useContext } from 'react';
import type { SelfNavigationRef } from '@/components/navigation/UnsavedChangesRouteGuard';

/**
 * The create wizard's self-navigation counter, for in-form links that leave the page on the
 * wizard's own behalf (the host-club "Add your club" round trip). Outside the wizard: null.
 */
export const WizardSelfNavigationContext = createContext<SelfNavigationRef | null>(null);

/**
 * Returns an onClick that marks the navigation it triggers as the wizard's own, so the leave
 * prompt stays out of the way. The router decides synchronously inside the click, so the
 * counter is lowered on the next tick.
 */
export function useOwnNavigationClick(): () => void {
  const ref = useContext(WizardSelfNavigationContext);
  return useCallback(() => {
    if (!ref) return;
    ref.current += 1;
    setTimeout(() => {
      ref.current -= 1;
    }, 0);
  }, [ref]);
}
