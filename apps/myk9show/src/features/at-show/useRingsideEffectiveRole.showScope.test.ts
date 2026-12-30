/**
 * Ringside buttons follow the account's role AT THIS SHOW, not its highest role
 * at any club: the server (`ringside_update_entry`) is club- and class-scoped.
 */
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScopeType, UserRole, type RoleScope } from '@/types/auth-types';

const SHOW = 'show-1';
const CLUB = 'club-here';

const mocks = vi.hoisted(() => ({
  roles: [] as string[],
  scopes: [] as unknown[],
  shows: [] as { id: string; clubId: string }[],
  assignments: { assignedClassIds: new Set<string>(), isUnknown: false, isLoading: false },
  showRead: { data: undefined as { id: string; clubId: string } | undefined, isLoading: false },
}));

vi.mock('@/hooks/useAuthContext', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useAuthContext')>()),
  useAuthContext: () => ({
    user: { id: 'u1', is_anonymous: false },
    getUserRoles: () => mocks.roles,
    hasRole: (role: string) => mocks.roles.includes(role),
    userWithRoles: { scopes: mocks.scopes },
  }),
}));
vi.mock('@/store/showStore', () => ({ useShowStore: () => ({ shows: mocks.shows }) }));
vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowQuery: (id: string) => ({
    data: id ? mocks.showRead.data : undefined,
    isLoading: Boolean(id) && mocks.showRead.isLoading,
    isPlaceholderData: false,
    isError: false,
  }),
}));
vi.mock('./useMyAtShowJudgeAssignments', () => ({
  useMyAtShowJudgeAssignments: () => mocks.assignments,
}));

import { useRingsideEffectiveRole } from './useRingsideEffectiveRole';
import { useRingsideGrantStore } from '@/store/ringsideGrantStore';

const clubScope = (roleId: UserRole, clubId: string): RoleScope => ({
  userId: 'u1',
  roleId,
  scopeType: ScopeType.CLUB,
  scopeId: clubId,
  createdAt: new Date(0),
});

function render() {
  const client = new QueryClient();
  return renderHook(() => useRingsideEffectiveRole(SHOW), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  }).result.current;
}

describe('useRingsideEffectiveRole: role at this show', () => {
  beforeEach(() => {
    mocks.roles = [];
    mocks.scopes = [];
    mocks.shows = [{ id: SHOW, clubId: CLUB }];
    mocks.assignments = { assignedClassIds: new Set(), isUnknown: false, isLoading: false };
    mocks.showRead = { data: undefined, isLoading: false };
    useRingsideGrantStore.getState().clearGrant();
  });

  it.each([UserRole.SECRETARY, UserRole.CLUB_ADMIN])(
    'gives a %s of another club no staff controls here',
    role => {
      mocks.roles = [role];
      mocks.scopes = [clubScope(role, 'club-elsewhere')];
      const access = render();
      expect(access.ringsideRole).toBe('exhibitor');
      expect(access.hasPermission('canScore')).toBe(false);
      expect(access.hasPermission('canManageClasses')).toBe(false);
    }
  );

  it.each([UserRole.SECRETARY, UserRole.CLUB_ADMIN])('keeps admin for a %s of this club', role => {
    mocks.roles = [role];
    mocks.scopes = [clubScope(role, CLUB)];
    expect(render().ringsideRole).toBe('admin');
  });

  it('makes a secretary elsewhere who is assigned here a judge', () => {
    mocks.roles = [UserRole.SECRETARY];
    mocks.scopes = [clubScope(UserRole.SECRETARY, 'club-elsewhere')];
    mocks.assignments.assignedClassIds = new Set(['class-1']);
    const access = render();
    expect(access.ringsideRole).toBe('judge');
  });

  it('keeps a judge a judge while assignments cannot be known (offline cold boot)', () => {
    mocks.roles = [UserRole.SECRETARY, UserRole.JUDGE];
    mocks.scopes = [clubScope(UserRole.SECRETARY, 'club-elsewhere')];
    mocks.assignments.isUnknown = true;
    expect(render().ringsideRole).toBe('judge');
  });

  it('counts a steward grant only for this club', () => {
    mocks.roles = [UserRole.STEWARD];
    mocks.scopes = [clubScope(UserRole.STEWARD, 'club-elsewhere')];
    expect(render().ringsideRole).toBe('exhibitor');
    mocks.scopes = [clubScope(UserRole.STEWARD, CLUB)];
    expect(render().ringsideRole).toBe('steward');
  });

  it('falls back to the account role when this device cannot name the club', () => {
    mocks.roles = [UserRole.SECRETARY];
    mocks.scopes = [clubScope(UserRole.SECRETARY, CLUB)];
    mocks.shows = [];
    expect(render().ringsideRole).toBe('admin');
  });

  it('reads the show to scope a steward who opens it cold', () => {
    mocks.roles = [UserRole.STEWARD];
    mocks.scopes = [clubScope(UserRole.STEWARD, 'club-elsewhere')];
    mocks.shows = [];
    mocks.showRead.data = { id: SHOW, clubId: CLUB };
    expect(render().ringsideRole).toBe('exhibitor');
  });

  it('gives no staff controls while the show is still being read', () => {
    mocks.roles = [UserRole.SECRETARY];
    mocks.scopes = [clubScope(UserRole.SECRETARY, 'club-elsewhere')];
    mocks.shows = [];
    mocks.showRead.isLoading = true;
    const access = render();
    expect(access.resolving).toBe(true);
    expect(access.ringsideRole).toBeNull();
    expect(access.hasPermission('canCheckInDogs')).toBe(false);
  });

  it('keeps a passcode grant while the show is still being read', () => {
    mocks.roles = [UserRole.SECRETARY];
    mocks.shows = [];
    mocks.showRead.isLoading = true;
    useRingsideGrantStore.getState().setGrant({ showId: SHOW, role: 'judge', source: 'passcode' });
    expect(render().ringsideRole).toBe('judge');
  });

  it('keeps a judge who also stewards able to score when assignments are unknown', () => {
    mocks.roles = [UserRole.JUDGE, UserRole.STEWARD];
    mocks.scopes = [clubScope(UserRole.STEWARD, CLUB)];
    mocks.assignments.isUnknown = true;
    expect(render().hasPermission('canScore')).toBe(true);
  });
});
