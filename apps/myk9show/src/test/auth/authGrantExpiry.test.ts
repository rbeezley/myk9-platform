import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildActiveRoleScopes,
  getUniqueActiveRoleNames,
  isGrantCurrent,
} from '@/context/authContextHelpers';
import { toCacheHydratedState, toLoadedState } from '@/context/rbacLifecycleState';
import type { RbacCacheEntry } from '@/context/rbacPermissionsCache';
import { ScopeType, UserRole } from '@/types/auth-types';
import type { UserPermissionsResponse, UserRoleWithDetails } from '@/types/rbac-types';

const NOW = new Date('2026-12-02T12:00:00Z');
const PAST = '2026-12-01T12:00:00Z';
const FUTURE = '2026-12-03T12:00:00Z';

function grant(
  name: UserRole,
  showId: string,
  expiresAt: string | null | undefined
): UserRoleWithDetails {
  const row: UserRoleWithDetails = {
    id: `${name}-${showId}`,
    user_id: 'user-1',
    role_id: name,
    club_id: null,
    show_id: showId,
    granted_by: null,
    granted_at: '2026-11-20T00:00:00Z',
    expires_at: expiresAt ?? null,
    is_active: true,
    scope_type: ScopeType.SHOW,
    scope_id: showId,
    role: {
      id: name,
      name,
      description: null,
      is_system: null,
      permissions: null,
      created_at: null,
      display_name: name,
      is_active: true,
    },
  };
  if (expiresAt === undefined) {
    // An older cached copy: the field is absent, not null.
    delete (row as Partial<UserRoleWithDetails>).expires_at;
  }
  return row;
}

function response(roles: UserRoleWithDetails[]): UserPermissionsResponse {
  return { permissions: [], roles, effectivePermissions: [], effectivePermissionScopes: [] };
}

describe('grant expiry on client role checks (MYK9-2667)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('isGrantCurrent', () => {
    it('drops a past expires_at, keeps a future, null, absent or unparseable one', () => {
      expect(isGrantCurrent({ is_active: true, expires_at: PAST })).toBe(false);
      expect(isGrantCurrent({ is_active: true, expires_at: FUTURE })).toBe(true);
      expect(isGrantCurrent({ is_active: true, expires_at: null })).toBe(true);
      expect(isGrantCurrent({ is_active: true })).toBe(true);
      expect(isGrantCurrent({ is_active: true, expires_at: 'not a date' })).toBe(true);
    });

    it('still requires is_active', () => {
      expect(isGrantCurrent({ is_active: false, expires_at: FUTURE })).toBe(false);
    });
  });

  const paths: Array<[string, (roles: UserRoleWithDetails[]) => UserRoleWithDetails[]]> = [
    ['online (toLoadedState)', roles => toLoadedState('user-1', response(roles)).userRoles],
    [
      'offline cache-hydrated (toCacheHydratedState)',
      roles => {
        const entry: RbacCacheEntry = {
          cachedAt: '2026-11-25T00:00:00Z',
          data: response(roles),
        };
        return toCacheHydratedState('user-1', entry).userRoles;
      },
    ],
  ];

  describe.each(paths)('%s', (_label, load) => {
    it('drops the expired grant from scopes and role names, keeps the valid one', () => {
      const roles = load([
        grant(UserRole.SECRETARY, 'show-expired', PAST),
        grant(UserRole.JUDGE, 'show-valid', FUTURE),
      ]);

      expect(buildActiveRoleScopes(roles, 'user-1').map(scope => scope.scopeId)).toEqual([
        'show-valid',
      ]);
      expect(getUniqueActiveRoleNames(roles)).toEqual([UserRole.JUDGE]);
    });

    it('treats a null or missing expires_at as no expiry', () => {
      const roles = load([
        grant(UserRole.SECRETARY, 'show-null', null),
        grant(UserRole.JUDGE, 'show-missing', undefined),
      ]);

      expect(buildActiveRoleScopes(roles, 'user-1').map(scope => scope.scopeId)).toEqual([
        'show-null',
        'show-missing',
      ]);
      expect(getUniqueActiveRoleNames(roles)).toEqual([UserRole.SECRETARY, UserRole.JUDGE]);
    });
  });

  it('a grant that lapses mid-session drops on the next evaluation', () => {
    const roles = [grant(UserRole.SECRETARY, 'show-1', FUTURE)];
    expect(getUniqueActiveRoleNames(roles)).toEqual([UserRole.SECRETARY]);

    vi.setSystemTime(new Date('2026-12-04T00:00:00Z'));

    expect(getUniqueActiveRoleNames(roles)).toEqual([]);
    expect(buildActiveRoleScopes(roles, 'user-1')).toEqual([]);
  });
});
