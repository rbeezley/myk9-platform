import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDiscoverableShows } from './useDiscoverableShows';
import { useAuthContext } from '@/hooks/useAuthContext';
import { ScopeType, UserRole } from '@/types/auth-types';

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: vi.fn() }));

const shows = [
  { id: 'live', clubId: 'club-1', status: 'published' as const },
  { id: 'hidden-mine', clubId: 'club-1', status: 'draft' as const },
  { id: 'hidden-other', clubId: 'club-2', status: 'draft' as const },
];

function idsFor(roles: UserRole[], scopes: unknown[], isAdmin = false) {
  vi.mocked(useAuthContext).mockReturnValue({
    userWithRoles: { scopes },
    isSecretary: roles.includes(UserRole.SECRETARY),
    isAdmin,
    hasRole: (role: UserRole) => roles.includes(role),
  } as unknown as ReturnType<typeof useAuthContext>);
  return renderHook(() => useDiscoverableShows(shows)).result.current.map(show => show.id);
}

describe('useDiscoverableShows (MYK9-3434)', () => {
  it('lists no draft to an exhibitor, though they may read one they entered', () => {
    expect(idsFor([UserRole.EXHIBITOR], [])).toEqual(['live']);
  });

  it('keeps the drafts of the club a secretary manages', () => {
    const scope = { scopeType: ScopeType.CLUB, scopeId: 'club-1', roleId: UserRole.SECRETARY };
    expect(idsFor([UserRole.SECRETARY], [scope])).toEqual(['live', 'hidden-mine']);
  });

  it('lists no draft while roles are unresolved', () => {
    vi.mocked(useAuthContext).mockReturnValue({
      userWithRoles: null,
      isSecretary: false,
      isAdmin: false,
      hasRole: () => false,
    } as unknown as ReturnType<typeof useAuthContext>);
    const { result } = renderHook(() => useDiscoverableShows(shows));
    expect(result.current.map(show => show.id)).toEqual(['live']);
  });

  it('keeps every draft for a site admin', () => {
    expect(idsFor([], [], true)).toEqual(['live', 'hidden-mine', 'hidden-other']);
  });
});
