/**
 * Enhanced Permission Guard Component
 * Phase 2.5: Database-driven permission checking
 * Created: December 2024
 */

import React, { ReactNode } from 'react';
import { useRBAC } from '@/hooks/useRBAC';
import { isRoleAssignmentCurrent } from '@/services/rbac/roleAssignment';
import { Lock, Loader2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { type GuardShow, type NotShowStaff, showPermissionScopes } from './showStaffPermissions';

interface PermissionGuardBaseProps {
  children: ReactNode;
  fallback?: ReactNode | undefined;
  /** When false, a denied (or still loading) guard renders nothing. */
  showFallback?: boolean | undefined;
  roles?: string[] | undefined; // Require any one of these (current) roles
  onPermissionDenied?: (() => void) | undefined;
  loading?: ReactNode | undefined;
  className?: string | undefined;
}

/**
 * A staff permission is checked against a show (MYK9-2634). With `show`, any
 * code may be named; without it, a staff code is `never` and does not compile.
 */
type PermissionGuardChecks<P extends string> =
  | {
      /** The show this check is about: the code must be held in its club or on the show. */
      show: GuardShow;
      /** Single permission code. Empty or omitted means no single-permission check. */
      permission?: P | undefined;
      requireAll?: P[] | undefined; // Require all these permissions
      requireAny?: P[] | undefined; // Require any of these permissions
    }
  | {
      show?: undefined;
      permission?: NotShowStaff<P> | undefined;
      requireAll?: NotShowStaff<P>[] | undefined;
      requireAny?: NotShowStaff<P>[] | undefined;
    };

export type PermissionGuardProps<P extends string = string> = PermissionGuardBaseProps &
  PermissionGuardChecks<P>;

/**
 * The one PermissionGuard. Every check that is given must pass (AND): the
 * single permission, all of requireAll, any of requireAny, and any of roles.
 * Permission checks go through useRBAC; with a `show` each code must be held
 * globally, in the show's club or on the show itself. Role checks ignore
 * inactive and expired assignments. With no check given, access is denied.
 */
export function PermissionGuard<P extends string = never>({
  children,
  permission,
  show,
  fallback,
  showFallback = true,
  requireAll,
  requireAny,
  roles,
  onPermissionDenied,
  loading,
  className,
}: PermissionGuardProps<P>) {
  const { hasPermission: hasAnyScopePermission, userRoles, isLoading } = useRBAC();
  const hasPermission = (code: string): boolean =>
    show
      ? showPermissionScopes(show).some(scope => hasAnyScopePermission(code, scope))
      : hasAnyScopePermission(code);

  let hasAccess = false;
  if (!isLoading) {
    const checks: boolean[] = [];
    if (permission) checks.push(hasPermission(permission));
    // A list that is given counts even when empty: nothing matches an empty
    // requireAny or roles list, so it denies. An empty requireAll asks nothing.
    if (requireAll && requireAll.length > 0) {
      checks.push(requireAll.every(perm => hasPermission(perm)));
    }
    if (requireAny) {
      checks.push(requireAny.some(perm => hasPermission(perm)));
    }
    if (roles) {
      const current = new Set(
        userRoles.filter(ur => isRoleAssignmentCurrent(ur)).map(ur => ur.role?.name)
      );
      checks.push(roles.some(role => current.has(role)));
    }
    hasAccess = checks.length > 0 && checks.every(Boolean);
  }

  const denied = !isLoading && !hasAccess;
  React.useEffect(() => {
    if (denied && onPermissionDenied) onPermissionDenied();
  }, [denied, onPermissionDenied]);

  if (isLoading) {
    if (loading) return <>{loading}</>;
    if (!showFallback) return null;

    return (
      <div className={`flex items-center justify-center p-4 ${className || ''}`}>
        <Loader2 className="h-4 w-4 animate-spin mr-2" />
        <span className="text-sm text-muted-foreground">Checking permissions...</span>
      </div>
    );
  }

  if (hasAccess) {
    return <>{children}</>;
  }

  if (!showFallback) {
    return null;
  }

  if (fallback) {
    return <>{fallback}</>;
  }

  return (
    <div className={`p-4 ${className || ''}`}>
      <Alert variant="destructive">
        <Lock className="h-4 w-4" />
        <AlertDescription className="flex items-center">
          <span>You don't have permission to access this feature.</span>
        </AlertDescription>
      </Alert>
    </div>
  );
}

/**
 * Simple permission wrapper for inline checks
 */
export const IfPermission: React.FC<{
  permission: string;
  scope?: { type: string; id: string };
  children: ReactNode;
  fallback?: ReactNode;
}> = ({ permission, scope, children, fallback }) => {
  const { hasPermission } = useRBAC();

  if (hasPermission(permission, scope)) {
    return <>{children}</>;
  }

  return fallback ? <>{fallback}</> : null;
};

/**
 * Role-based wrapper component
 */
export const IfRole: React.FC<{
  roles: string | string[];
  children: ReactNode;
  fallback?: ReactNode;
}> = ({ roles, children, fallback }) => {
  const { userRoles } = useRBAC();

  const roleArray = Array.isArray(roles) ? roles : [roles];
  const userRoleNames = userRoles
    .filter(ur => isRoleAssignmentCurrent(ur))
    .map(ur => ur.role?.name)
    .filter(Boolean);

  const hasRole = roleArray.some(role => userRoleNames.includes(role));

  if (hasRole) {
    return <>{children}</>;
  }

  return fallback ? <>{fallback}</> : null;
};

/**
 * Admin-only wrapper component
 */
export const IfAdmin: React.FC<{
  children: ReactNode;
  fallback?: ReactNode;
}> = ({ children, fallback }) => {
  return (
    <IfPermission permission="admin:manage" fallback={fallback}>
      {children}
    </IfPermission>
  );
};

/**
 * Debug component for development - shows current user permissions
 */
export const PermissionDebugger: React.FC<{ className?: string }> = ({ className }) => {
  const { userRoles, effectivePermissions, isLoading } = useRBAC();

  if (isLoading) {
    return <div className={className}>Loading permissions...</div>;
  }

  return (
    <div className={`p-4 bg-muted text-foreground rounded-lg ${className || ''}`}>
      <h3 className="font-semibold mb-2">Permission Debug Info</h3>
      <div className="space-y-2 text-sm">
        <div>
          <strong>Roles:</strong> {userRoles.map(ur => ur.role?.name).join(', ') || 'None'}
        </div>
        <div>
          <strong>Permissions:</strong> {effectivePermissions.join(', ') || 'None'}
        </div>
      </div>
    </div>
  );
};

export default PermissionGuard;
