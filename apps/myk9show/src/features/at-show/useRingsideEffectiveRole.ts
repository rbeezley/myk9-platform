/**
 * useRingsideEffectiveRole — single source of truth for "what ringside role does
 * this account hold on this show, and what may it do?"
 *
 * Collapses the role + permission derivation that every `/at-show` host shim
 * needs into one hook: the account's role AT THIS SHOW (`useShowAccountRole`)
 * → ringside's 4-role enum, with a Phase 1c show-scoped passcode grant (`useRingsideGrantRole`)
 * taking precedence over the RBAC mapping (Locked Decision #8). It then derives
 * the ringside permission bag from the resolved role and exposes a
 * `hasPermission` checker.
 *
 * Consumers: `AtShowEntryListPage` + `AtShowCombinedEntryListPage` (role +
 * permission checks) and `AtShowScoresheetPage` (gates
 * `canScore`). Keeping the derivation here means the precedence rule — which
 * Phase 1b changes when it actually wires grant-setting — lives in exactly one
 * place, and no surface can drift out of agreement with the others.
 */

import { useCallback, useMemo } from 'react';
import type {
  UserRole as RingsideRole,
  UserPermissions as RingsidePermissions,
} from '@myk9/ringside';
import type { UserRole as ShowRole } from '@/types/auth-types';
import { resolveRingsideAccess } from './ringsideAuthAdapter';
import { useRingsideGrantRole } from './useRingsideGrantRole';
import { useShowAccountRole } from './useShowAccountRole';

export interface RingsideEffectiveRole {
  /** The account's role at this show — drives the RBAC mapping + the grant fallback. */
  showRole: ShowRole;
  /** Manages this show by account (grant-independent). */
  isManager: boolean;
  holdsJudgeRole: boolean;
  /** The account role may still change; hold anything that writes. */
  resolving: boolean;
  /** Phase 1c show-scoped passcode grant role, or null when none applies. */
  grantRole: RingsideRole | null;
  /** Resolved ringside role: the grant wins when present, else the RBAC mapping. */
  ringsideRole: RingsideRole | null;
  /** Permission bag for the resolved role; null when the role is null. */
  permissions: RingsidePermissions | null;
  /** Convenience checker — false when the permission (or the role) is absent. */
  hasPermission: (permission: keyof RingsidePermissions) => boolean;
}

export function useRingsideEffectiveRole(showId: string | undefined): RingsideEffectiveRole {
  const { showRole, isManager, holdsJudgeRole, resolving } = useShowAccountRole(showId);
  const grantRole = useRingsideGrantRole(showId);

  // Precedence + permission derivation lives in `resolveRingsideAccess`; the hook only adds React memoization + the
  // `hasPermission` checker.
  const { role: ringsideRole, permissions } = useMemo(
    () => resolveRingsideAccess({ showRole, grantRole }),
    [showRole, grantRole]
  );
  const hasPermission = useCallback(
    (permission: keyof RingsidePermissions) => permissions?.[permission] ?? false,
    [permissions]
  );

  return {
    showRole,
    isManager,
    holdsJudgeRole,
    resolving: resolving && !grantRole,
    grantRole,
    ringsideRole,
    permissions,
    hasPermission,
  };
}
