import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { MAX_TIMEOUT_MS } from '@/features/_shared/landing/entryOpenBoundary';
import { rbacService } from '@/services/rbac/RBACService';
import { toExpiredState, type RbacState } from './rbacLifecycleState';

/**
 * Drops saved staff access at the earliest grant expiry (MYK9-2667). One timer per
 * state, cleared on change and capped at the longest `setTimeout`. At the deadline the
 * state becomes the exhibitor state FIRST, then the permission checker's answers for the
 * user go, then a forced refresh starts; a successful refresh restores what the server
 * still grants. A state already past its deadline when it arrives (a server answer under
 * clock skew) arms nothing, so the refresh cannot loop.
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
    const arm = () => {
      const remaining = trustedUntil - Date.now();
      if (remaining <= 0) return;
      timer = window.setTimeout(
        () => {
          if (Date.now() < trustedUntil) {
            arm();
            return;
          }
          const at = new Date(trustedUntil).toISOString();
          setState(previous =>
            previous.userId === userId && previous.trustedUntil === trustedUntil
              ? toExpiredState(previous, at)
              : previous
          );
          rbacService.clearUserCache(userId);
          forceRefreshRef.current();
        },
        Math.min(remaining, MAX_TIMEOUT_MS)
      );
    };
    arm();
    return () => window.clearTimeout(timer);
  }, [userId, stateUserId, trustedUntil, setState, forceRefreshRef]);
}
