import { canOperateShowSurface } from '@/utils/roleScopes';
import { UserRole, type UserWithRoles } from '@/types/auth-types';

export interface EntryEligibleViewer {
  hasRole: (role: UserRole) => boolean;
  userWithRoles: UserWithRoles | null | undefined;
}

/**
 * The shows where the show page's "Add entry" action is live:
 * `/secretary/register/:showId`, i.e. the trial-secretary-only gate.
 *
 * Reads `canOperateShowSurface`, the same rule as `useShowManageScope`'s
 * `canOperate`, for a LIST of shows where the per-show hook cannot be called:
 * a site admin operates every show; otherwise the viewer needs the global
 * SECRETARY role AND a secretary grant in the show's own club (MYK9-2634). A
 * club admin is excluded, even one who is a secretary of another club, as the
 * action is greyed "Trial secretary access only" for them
 * (features/actions/actionRegistry.ts).
 *
 * Callers pass shows already narrowed to the live phases (today / upcoming):
 * a draft cannot take entries and a finished show has none to key.
 */
export function filterEntryEligibleShows<T extends { clubId?: string | null | undefined }>(
  shows: readonly T[],
  { hasRole, userWithRoles }: EntryEligibleViewer
): T[] {
  const isAdmin = hasRole(UserRole.SITE_ADMIN);
  if (isAdmin) return [...shows];
  const isSecretary = hasRole(UserRole.SECRETARY);
  if (!isSecretary) return [];
  return shows.filter(show =>
    canOperateShowSurface({ isAdmin, isSecretary, userWithRoles, clubId: show.clubId ?? undefined })
  );
}
