import { describe, expect, it } from 'vitest';
import { filterEntryEligibleShows } from '../entryEligibleShows';
import { ScopeType, UserRole, type UserWithRoles } from '@/types/auth-types';

describe('filterEntryEligibleShows', () => {
  const shows = [
    { id: 'mine', clubId: 'club-1' },
    { id: 'other-club', clubId: 'club-2' },
    { id: 'no-club', clubId: undefined },
  ];
  const scoped = (roleId: UserRole, scopeId: string) =>
    ({ scopes: [{ scopeType: ScopeType.CLUB, scopeId, roleId }] }) as unknown as UserWithRoles;
  const rolesOf =
    (...roles: UserRole[]) =>
    (r: UserRole) =>
      roles.includes(r);

  it('keeps only shows of clubs the secretary is scoped to; a show failing the gate is excluded', () => {
    const out = filterEntryEligibleShows(shows, {
      hasRole: rolesOf(UserRole.SECRETARY),
      userWithRoles: scoped(UserRole.SECRETARY, 'club-1'),
    });
    expect(out.map(s => s.id)).toEqual(['mine']);
  });

  it('excludes a club admin who is not a trial secretary', () => {
    const out = filterEntryEligibleShows(shows, {
      hasRole: rolesOf(UserRole.CLUB_ADMIN),
      userWithRoles: scoped(UserRole.CLUB_ADMIN, 'club-1'),
    });
    expect(out).toEqual([]);
  });

  it('offers a secretary of club-2 who is club admin of club-1 only club-2 (MYK9-2634)', () => {
    const out = filterEntryEligibleShows(shows, {
      hasRole: rolesOf(UserRole.SECRETARY, UserRole.CLUB_ADMIN),
      userWithRoles: {
        scopes: [
          { scopeType: ScopeType.CLUB, scopeId: 'club-1', roleId: UserRole.CLUB_ADMIN },
          { scopeType: ScopeType.CLUB, scopeId: 'club-2', roleId: UserRole.SECRETARY },
        ],
      } as unknown as UserWithRoles,
    });
    expect(out.map(s => s.id)).toEqual(['other-club']);
  });

  it('gives a site admin every show', () => {
    const out = filterEntryEligibleShows(shows, {
      hasRole: rolesOf(UserRole.SITE_ADMIN),
      userWithRoles: null,
    });
    expect(out).toHaveLength(3);
  });
});
