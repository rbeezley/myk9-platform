/**
 * The sidebar's directory items: Shows, Dogs, People and Clubs, one item each (MYK9-3561; they
 * replaced the single Browse item and its tabs). An exhibitor-only account has none: My Shows and
 * My Dogs are its own two items (owner decision 2026-10-27, MYK9-1287).
 */

import { Building2, Calendar, Dog, Users } from 'lucide-react';
import { UserRole } from '@/types/auth-types';
import { rosterIsOwnDogsOnlyForRoles } from '@/utils/dogRosterScope';
import type { NavItem } from './types';

export function hasAnyRole(roles: readonly UserRole[], required: readonly UserRole[]): boolean {
  return required.some(role => roles.includes(role));
}

/** An exhibitor who holds none of the staff roles: the simplified sidebar, My Shows and My Dogs. */
export function isExhibitorOnlyRoles(roles: readonly UserRole[]): boolean {
  return (
    hasAnyRole(roles, [UserRole.EXHIBITOR]) &&
    !hasAnyRole(roles, [
      UserRole.JUDGE,
      UserRole.SECRETARY,
      UserRole.CLUB_ADMIN,
      UserRole.SITE_ADMIN,
    ])
  );
}

/** An exhibitor who also holds a staff role: the sidebar adds My Entries. */
export function hasExhibitorGroupRoles(roles: readonly UserRole[]): boolean {
  return hasAnyRole(roles, [UserRole.EXHIBITOR]) && !isExhibitorOnlyRoles(roles);
}

/**
 * The directories a set of roles can open. An exhibitor-only account gets none, and a site admin
 * with no other role gets none (their discovery lives in Admin). People and Clubs are secretary
 * and site admin only (privacy, navigation-ia.md).
 */
export function directoryItemsForRoles(roles: readonly UserRole[]): NavItem[] {
  if (isExhibitorOnlyRoles(roles)) return [];
  const isPureSiteAdmin = roles.length === 1 && roles[0] === UserRole.SITE_ADMIN;
  if (isPureSiteAdmin) return [];

  const items: NavItem[] = [
    { title: 'Shows', href: '/shows', icon: Calendar },
    // The label follows the roster scope: a judge's Dogs list holds only their own dogs.
    { title: rosterIsOwnDogsOnlyForRoles(roles) ? 'My Dogs' : 'Dogs', href: '/dogs', icon: Dog },
  ];
  if (hasAnyRole(roles, [UserRole.SECRETARY, UserRole.SITE_ADMIN])) {
    items.push(
      { title: 'People', href: '/people', icon: Users },
      { title: 'Clubs', href: '/clubs', icon: Building2 }
    );
  }
  return items;
}
