/**
 * MYK9-3677 — can this signed-in account actually work this show at Ringside?
 *
 * A passcode typed into a signed-in account attaches only a client-side grant; the server still
 * decides reads and writes from the account. Without a staff role or a judge assignment at this
 * show, the grant opens a ringside with no entries in it. This mirrors the server's staff arms so
 * the sign-in page can say so up front.
 *
 * NOT an authorization check: RLS decides what is read. So every "cannot tell" answers true and
 * the account joins as before.
 */
import { supabase } from '@/services/database/supabaseClient';
import { ACTIVE_JUDGE_ASSIGNMENT_STATUSES } from '@/services/database/judges/assignmentStatus';
import { hasRingsideAccountShowAccess } from '@/features/at-show/ringsideAccountAccess';
import { UserRole, type UserWithRoles } from '@/types/auth-types';

const CLUB_OR_SHOW_ROLES = [
  UserRole.SECRETARY,
  UserRole.CLUB_ADMIN,
  UserRole.CHAIRMAN,
  UserRole.STEWARD,
] as const;

export async function accountCanWorkShow(
  showId: string,
  userWithRoles: UserWithRoles | null | undefined,
  hasRole: (role: UserRole) => boolean
): Promise<boolean> {
  if (!userWithRoles) return true;
  if (hasRole(UserRole.SITE_ADMIN)) return true;
  try {
    if (CLUB_OR_SHOW_ROLES.some(role => hasRole(role))) {
      const { data, error } = await supabase
        .from('shows')
        .select('club_id')
        .eq('id', showId)
        .maybeSingle();
      if (error || !data?.club_id) return true;
      if (
        hasRingsideAccountShowAccess(userWithRoles, hasRole, { id: showId, clubId: data.club_id })
      )
        return true;
    }
    if (!hasRole(UserRole.JUDGE)) return false;
    const personId = userWithRoles.databaseUserId;
    if (!personId) return true;
    const { data, error } = await supabase
      .from('judge_assignments')
      .select('id')
      .eq('show_id', showId)
      .eq('person_id', personId)
      .in('status', [...ACTIVE_JUDGE_ASSIGNMENT_STATUSES])
      .limit(1);
    return error ? true : (data ?? []).length > 0;
  } catch {
    return true;
  }
}
