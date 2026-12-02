import { useMemo } from 'react';
import { getVisibleResultFields, resolvePreset } from '@myk9/secretary';
import type {
  VisibilitySettings,
  VisibleResultFields,
  ClassState,
  VisibilityUserRole,
} from '@myk9/secretary';
import { useVisibilitySettings } from '@/hooks/queries/useVisibilitySettings';
import { useAuthContext } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';

/**
 * Club admins and chairmen count as staff here: the server already sends them unmasked results for
 * their own club's shows (`can_view_scores`) and masks every other show's, so hiding on the client
 * would only blank what they may see (MYK9-2709). The server stays the guard.
 */
export function mapUserRole(auth: {
  isAdmin: boolean;
  isSecretary: boolean;
  isJudge: boolean;
  hasRole: (role: UserRole) => boolean;
}): VisibilityUserRole {
  if (auth.isAdmin) return 'admin';
  if (auth.isSecretary) return 'secretary';
  if (auth.isJudge) return 'judge';
  if (auth.hasRole(UserRole.CLUB_ADMIN) || auth.hasRole(UserRole.CHAIRMAN)) return 'secretary';
  return 'exhibitor';
}

/**
 * Derive ClassState from class data.
 * 'released' = results_released_at is set (the class is posted).
 * 'completed' = class status is completed but not posted.
 * 'in_progress' = everything else.
 */
export function deriveClassState(
  classStatus: string | undefined,
  resultsReleasedAt: string | null | undefined
): ClassState {
  if (resultsReleasedAt) return 'released';
  if (classStatus === 'completed' || classStatus === 'Completed') return 'completed';
  return 'in_progress';
}

/**
 * MYK9-2709: one rule for every show. Every result field shows to non-staff only once the class
 * is posted; the show's settings row and the trial and class overrides no longer change that
 * (the server's two resolvers apply the same rule). Staff still see everything.
 */
const POSTED_ONLY: VisibilitySettings = resolvePreset('review', 'show');

export function postedOnlyResultFields(
  classState: ClassState,
  userRole: VisibilityUserRole
): VisibleResultFields {
  return getVisibleResultFields(POSTED_ONLY, classState, userRole);
}

/**
 * Resolve effective visibility for a specific class.
 * Returns field visibility booleans + self check-in flag.
 */
export function useVisibleResultFields(
  showId: string | undefined,
  trialId: string | undefined,
  classId: string | undefined,
  classState: ClassState
): VisibleResultFields & { selfCheckinEnabled: boolean; isLoading: boolean } {
  const { data, isLoading } = useVisibilitySettings(showId);
  const auth = useAuthContext();
  const userRole = mapUserRole(auth);

  return useMemo(() => {
    // The fields follow the rule, so they need no settings read.
    const fields = postedOnlyResultFields(classState, userRole);
    if (!data || isLoading) return { ...fields, selfCheckinEnabled: true, isLoading };

    const trialRow = trialId ? data.trialOverrides.find(r => r.trial_id === trialId) : undefined;
    const classRow = classId ? data.classOverrides.find(r => r.class_id === classId) : undefined;

    const selfCheckinEnabled =
      classRow?.self_checkin_enabled ??
      trialRow?.self_checkin_enabled ??
      data.showDefaults?.self_checkin_enabled ??
      true;

    return { ...fields, selfCheckinEnabled, isLoading };
  }, [data, isLoading, trialId, classId, classState, userRole]);
}
