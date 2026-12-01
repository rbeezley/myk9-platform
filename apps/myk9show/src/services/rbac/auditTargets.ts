import { formatRoleLabel } from '@/lib/roleLabel';
import type { AuditLogEntry } from '@/types/rbac-types';

/** The JSON details a writer stored on the row (new value first, then old). */
function detailsOf(entry: AuditLogEntry): Record<string, unknown> {
  return entry.new_value ?? entry.old_value ?? {};
}

function stringField(entry: AuditLogEntry, key: string): string | undefined {
  const value = detailsOf(entry)[key];
  return typeof value === 'string' && value ? value : undefined;
}

/**
 * The people.id a target row names. `user` targets are the person; `user_role`
 * targets are a user_roles.id, and the person lives in the details as person_id.
 */
export function targetPersonId(entry: AuditLogEntry): string | undefined {
  if (entry.target_type === 'user') return entry.target_id ?? undefined;
  if (entry.target_type === 'user_role') return stringField(entry, 'person_id');
  return undefined;
}

/** The clubs.id a `club` target names (target_id; the details repeat it as club_id). */
export function targetClubId(entry: AuditLogEntry): string | undefined {
  if (entry.target_type !== 'club') return undefined;
  return entry.target_id ?? stringField(entry, 'club_id');
}

/** "Casey Morgan, Secretary" for a role row; the bare name for every other row. */
export function withTargetRole(entry: AuditLogEntry, name: string): string {
  if (entry.target_type !== 'user_role') return name;
  const role = stringField(entry, 'role');
  return role ? `${name}, ${formatRoleLabel(role)}` : name;
}
