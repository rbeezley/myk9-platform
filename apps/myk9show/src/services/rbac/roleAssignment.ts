import type { UserPermissionsResponse } from '@/types/rbac-types';

/** A role assignment counts only while it is active and not past `expires_at`. */
export function isRoleAssignmentCurrent(
  assignment: { is_active: boolean; expires_at?: string | null },
  now: number = Date.now()
): boolean {
  if (!assignment.is_active) return false;
  if (!assignment.expires_at) return true;
  const expiry = Date.parse(assignment.expires_at);
  return Number.isNaN(expiry) || expiry > now;
}

/**
 * How long a saved copy of this answer can be trusted: the earliest `expires_at`
 * (epoch ms) among its active grants, or null when none expires. An unparseable
 * `expires_at` counts as no expiry, like `isRoleAssignmentCurrent`.
 */
export function rbacTrustedUntil(data: UserPermissionsResponse): number | null {
  let earliest: number | null = null;
  for (const role of data.roles) {
    if (!role.is_active || !role.expires_at) continue;
    const expiry = Date.parse(role.expires_at);
    if (Number.isNaN(expiry)) continue;
    if (earliest === null || expiry < earliest) earliest = expiry;
  }
  return earliest;
}
