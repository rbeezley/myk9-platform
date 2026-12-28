/**
 * MYK9-3677 — can this signed-in account read this show's entries as staff?
 *
 * A passcode typed into a signed-in account attaches only a client-side grant; the server still
 * reads by the account. Without a staff arm here, the grant opens a ringside with no entries in
 * it. These are the staff arms of `view_authenticated_entry_results` (and its
 * `private.entry_results_caller_context()`), mirrored so the sign-in page can say so up front.
 *
 * NOT an authorization check: RLS decides what is read. So every "cannot tell" answers true and
 * the account joins as before.
 */
import { supabase } from '@/services/database/supabaseClient';
import { ACTIVE_JUDGE_ASSIGNMENT_STATUSES } from '@/services/database/judges/assignmentStatus';
import {
  hasClubAdminGrant,
  hasClubSecretaryGrant,
  hasScopedClubRole,
  hasScopedShowRole,
} from '@/utils/roleScopes';
import { UserRole, type UserWithRoles } from '@/types/auth-types';

/** Club admin, a club-wide secretary, or a steward for the show or its club. */
async function holdsClubOrShowRole(showId: string, user: UserWithRoles): Promise<boolean> {
  if ((user.scopes ?? []).length === 0) return false;
  const { data, error } = await supabase
    .from('shows')
    .select('club_id')
    .eq('id', showId)
    .maybeSingle();
  if (error || !data?.club_id) return true;
  const clubId = data.club_id;
  return (
    hasClubAdminGrant(user, { clubId, showId }) ||
    hasClubSecretaryGrant(user, clubId) ||
    hasScopedShowRole(user, UserRole.STEWARD, showId) ||
    hasScopedClubRole(user, UserRole.STEWARD, clubId)
  );
}

/**
 * A live class assignment in this show. The server asks for no judge role, and an assignment
 * with no class reads no entries.
 */
async function judgesAClassHere(showId: string, personId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('judge_assignments')
    .select('show_id, classes!inner(trials!inner(show_id))')
    .eq('person_id', personId)
    .in('status', [...ACTIVE_JUDGE_ASSIGNMENT_STATUSES])
    .eq('classes.trials.show_id', showId)
    .is('classes.deleted_at', null)
    .is('classes.trials.deleted_at', null);
  if (error) return true;
  return (data ?? []).some(row => row.show_id === null || row.show_id === showId);
}

export async function accountCanWorkShow(
  showId: string,
  userWithRoles: UserWithRoles | null | undefined,
  hasRole: (role: UserRole) => boolean
): Promise<boolean> {
  if (!userWithRoles) return true;
  if (hasRole(UserRole.SITE_ADMIN)) return true;
  try {
    if (await holdsClubOrShowRole(showId, userWithRoles)) return true;
    const personId = userWithRoles.databaseUserId;
    return personId ? await judgesAClassHere(showId, personId) : true;
  } catch {
    return true;
  }
}
