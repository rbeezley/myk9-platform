import { beforeEach, describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDiscoverableShows } from './useDiscoverableShows';
import { useAccountEnteredShowIds } from '@/hooks/queries/useAccountEnteredShowIds';
import { useMyMemberClubIds } from '@/hooks/queries/useMyMemberClubIds';
import { usePracticeClubIds } from '@/hooks/queries/usePracticeClubIds';
import { useAuthContext } from '@/hooks/useAuthContext';
import { ScopeType, UserRole } from '@/types/auth-types';

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: vi.fn() }));
vi.mock('@/hooks/useEntriesPersonId', () => ({ useEntriesPersonId: () => 'person-1' }));
vi.mock('@/hooks/queries/useAccountEnteredShowIds', () => ({ useAccountEnteredShowIds: vi.fn() }));
vi.mock('@/hooks/queries/useMyMemberClubIds', () => ({ useMyMemberClubIds: vi.fn() }));
vi.mock('@/hooks/queries/usePracticeClubIds', () => ({ usePracticeClubIds: vi.fn() }));

function inMyHistory({ entered = [] as string[], memberOf = [] as string[] } = {}) {
  vi.mocked(useAccountEnteredShowIds).mockReturnValue({
    all: entered,
    active: entered,
    isLoading: false,
    isError: false,
  });
  vi.mocked(useMyMemberClubIds).mockReturnValue(memberOf);
}

beforeEach(() => {
  inMyHistory();
  vi.mocked(usePracticeClubIds).mockReturnValue({ ids: [], isLoading: false });
});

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

describe('useDiscoverableShows: practice shows (MYK9-3675)', () => {
  const practiceShows = [
    { id: 'real', clubId: 'club-1', status: 'published' as const },
    { id: 'practice', clubId: 'practice-club', status: 'published' as const, isPractice: true },
  ];

  function listed(scopes: unknown[] = [], isAdmin = false) {
    vi.mocked(useAuthContext).mockReturnValue({
      userWithRoles: { scopes },
      isSecretary: false,
      isAdmin,
      hasRole: () => false,
    } as unknown as ReturnType<typeof useAuthContext>);
    return renderHook(() => useDiscoverableShows(practiceShows)).result.current.map(s => s.id);
  }

  it('leaves a practice show out for someone outside the club', () => {
    expect(listed()).toEqual(['real']);
  });

  it.each([
    ['club role', { scopeType: ScopeType.CLUB, scopeId: 'practice-club' }],
    ['role on the show', { scopeType: ScopeType.SHOW, scopeId: 'practice' }],
    [
      'show role carrying the club',
      { scopeType: ScopeType.SHOW, scopeId: 'other', clubId: 'practice-club' },
    ],
  ])('lists it for a %s', (_name, scope) => {
    expect(listed([scope])).toEqual(['real', 'practice']);
  });

  it('lists it for a club member, someone who entered it, and a site admin', () => {
    inMyHistory({ memberOf: ['practice-club'] });
    expect(listed()).toEqual(['real', 'practice']);
    inMyHistory({ entered: ['practice'] });
    expect(listed()).toEqual(['real', 'practice']);
    inMyHistory();
    expect(listed([], true)).toEqual(['real', 'practice']);
  });

  it.each([
    ['while the club is still being asked about', [], true, ['real']],
    ['once the answer says practice club', ['practice-club'], false, ['real']],
    ['as saved when the answer cannot be had', [], false, ['real', 'unsaved']],
  ])('handles a show with no saved club row %s', (_name, ids, isLoading, expected) => {
    vi.mocked(usePracticeClubIds).mockReturnValue({ ids, isLoading });
    vi.mocked(useAuthContext).mockReturnValue({
      userWithRoles: { scopes: [] },
      isSecretary: false,
      isAdmin: false,
      hasRole: () => false,
    } as unknown as ReturnType<typeof useAuthContext>);
    const saved = [
      { id: 'real', clubId: 'club-1', status: 'published' as const, isPractice: false },
      { id: 'unsaved', clubId: 'practice-club', status: 'published' as const },
    ];
    const { result } = renderHook(() => useDiscoverableShows(saved));
    expect(result.current.map(show => show.id)).toEqual(expected);
  });
});
