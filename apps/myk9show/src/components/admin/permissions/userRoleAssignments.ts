import { supabase } from '@/services/database/supabaseClient';

export interface CurrentRoleAssignment {
  userRoleId: string;
  roleId: string;
  roleName: string;
  clubId: string | null;
  showId: string | null;
  expiresAt: string | null;
}

export async function fetchRoleAssignments(userId: string): Promise<CurrentRoleAssignment[]> {
  const { data, error } = await supabase
    .from('user_roles')
    .select('id, role_id, club_id, show_id, expires_at, roles(name)')
    .eq('user_id', userId)
    .eq('is_active', true);
  if (error) throw error;
  return (data ?? []).map((row: Record<string, unknown>) => ({
    userRoleId: row.id as string,
    roleId: row.role_id as string,
    roleName: (row.roles as { name: string } | null)?.name ?? '',
    clubId: (row.club_id as string | null) ?? null,
    showId: (row.show_id as string | null) ?? null,
    expiresAt: (row.expires_at as string | null) ?? null,
  }));
}

/** Same rows with the same scope and end date, in any order. */
export function sameAssignments(a: CurrentRoleAssignment[], b: CurrentRoleAssignment[]): boolean {
  const signature = (rows: CurrentRoleAssignment[]) =>
    rows
      .map(r => [r.userRoleId, r.roleName, r.clubId, r.showId, r.expiresAt].join('|'))
      .sort()
      .join(',');
  return signature(a) === signature(b);
}
