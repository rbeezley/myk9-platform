import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { MAX_TIMEOUT_MS } from '@/features/_shared/landing/entryOpenBoundary';
import { rbacService } from '@/services/rbac/RBACService';
import { toExpiredState, type RbacState } from './rbacLifecycleState';

/**
 * Drops saved staff access at the earliest grant expiry (MYK9-2667). One timer per
 * state, cleared on change and capped at the longest `setTimeout`. At the deadline the
 * state becomes the exhibitor state FIRST, then the permission checker's answers for the
 * user go, then a forced refresh starts; a successful refresh restores what the server
 * still grants. A deadline that passed before the effect ran (a device suspended between
 * the load and the effect) expires at once. This cannot loop: an answer that arrives
 * already past its deadline lands expired in `toLoadedState`, with no deadline to arm.
 */
export function useRbacTrustDeadline(
  userId: string | undefined,
  stateUserId: string | null,
  trustedUntil: number | null,
  setState: Dispatch<SetStateAction<RbacState>>,
  forceRefreshRef: MutableRefObject<() => void>
): void {
  useEffect(() => {
    if (!userId || stateUserId !== userId || trustedUntil === null) return;
    let timer: number | undefined;
    const expire = () => {
      const at = new Date(trustedUntil).toISOString();
      setState(previous =>
        previous.userId === userId && previous.trustedUntil === trustedUntil
          ? toExpiredState(previous, at)
          : previous
      );
      rbacService.clearUserCache(userId);
      forceRefreshRef.current();
    };
    const arm = () => {
      const remaining = trustedUntil - Date.now();
      if (remaining <= 0) {
        expire();
        return;
      }
      timer = window.setTimeout(arm, Math.min(remaining, MAX_TIMEOUT_MS));
    };
    arm();
    return () => window.clearTimeout(timer);
  }, [userId, stateUserId, trustedUntil, setState, forceRefreshRef]);
}
