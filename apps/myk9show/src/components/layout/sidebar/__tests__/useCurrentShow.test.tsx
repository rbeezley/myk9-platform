import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { showFactory } from '@/test/utils/factories';
import type { Show } from '@/types/show-types';
import { ScopeType } from '@/types/auth-types';
import { useCurrentShow } from '../useCurrentShow';
import { useCurrentShowPinStore } from '../currentShowPinStore';

const data = { shows: [] as Show[] };
const auth = { user: null as unknown, userWithRoles: null as unknown, isAdmin: false };

vi.mock('@/store/showStore', () => ({
  useShowStore: (select: (state: { shows: Show[] }) => unknown) => select({ shows: data.shows }),
}));
vi.mock('@/store/trialStore', () => ({
  useTrialStore: (select: (state: { trials: unknown[] }) => unknown) => select({ trials: [] }),
}));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => auth }));

const secretaryOf = (clubId: string) => ({
  id: 'user-1',
  roles: ['secretary'],
  scopes: [{ scopeType: ScopeType.CLUB, scopeId: clubId, roleId: 'secretary' }],
});
const show = (overrides: Partial<Show>) =>
  showFactory.build({ status: 'published', entryWindowTimeZone: 'America/Chicago', ...overrides });

const mine = show({
  id: 'mine',
  name: 'Mine',
  clubId: 'club-mine',
  startDate: '2026-10-14',
  endDate: '2026-10-16',
});
const mineSoon = show({
  id: 'mine-soon',
  name: 'Mine Soon',
  clubId: 'club-mine',
  startDate: '2026-10-20',
  endDate: '2026-10-21',
});
const other = show({
  id: 'other',
  name: 'Other',
  clubId: 'club-x',
  startDate: '2026-10-15',
  endDate: '2026-10-15',
});

function renderCurrent(route = '/shows') {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>
  );
  return renderHook(() => useCurrentShow(), { wrapper });
}

describe('useCurrentShow', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-15T16:00:00Z'));
    data.shows = [other, mineSoon, mine];
    auth.user = { id: 'user-1' };
    auth.userWithRoles = secretaryOf('club-mine');
    auth.isAdmin = false;
    localStorage.clear();
    useCurrentShowPinStore.setState({ pinnedIds: [] });
  });

  const listed = (result: { current: ReturnType<typeof useCurrentShow> }) =>
    result.current.railShows.map(pick => `${pick.reason}:${pick.show.id}`);
  const pin = (id: string) => useCurrentShowPinStore.getState().pin(id, ['mine', 'mine-soon']);

  it("lists the managed show happening today, never someone else's show", () => {
    const { result } = renderCurrent();
    expect(listed(result)).toEqual(['today:mine']);
    expect(result.current.openShows.map(s => s.id).sort()).toEqual(['mine', 'mine-soon']);
  });

  it('lists none for a site admin, who manages every show', () => {
    auth.isAdmin = true;
    expect(renderCurrent().result.current.railShows).toEqual([]);
  });

  it.each([
    ['signed out', null],
    ['a ringside passcode session', { id: 'anon-1', is_anonymous: true }],
  ])('reads no shows for %s, even when the store holds some', (_label, user) => {
    auth.user = user;
    const { result } = renderCurrent();
    expect(result.current.railShows).toEqual([]);
    expect(result.current.openShows).toEqual([]);
  });

  it('lists none for a viewer who manages no show', () => {
    auth.userWithRoles = secretaryOf('club-nobody');
    expect(renderCurrent().result.current.railShows).toEqual([]);
  });

  // MYK9-1490: the pins live on the Home show cards.
  it('follows a pin at once, in the rail and on the card, and remembers it', () => {
    const rail = renderCurrent('/shows').result;
    const card = renderCurrent('/secretary/dashboard').result;

    act(() => pin('mine-soon'));

    expect(listed(rail)).toEqual(['today:mine', 'pinned:mine-soon']);
    expect(card.current.pinnedShowIds).toEqual(['mine-soon']);
    expect(localStorage.getItem('myk9:current-show-choice')).toBe('mine-soon');
  });

  it('adds a second pin without replacing the first, and refuses a third', () => {
    const open = ['mine', 'mine-soon', 'third'];
    const press = (id: string) => useCurrentShowPinStore.getState().pin(id, open);
    act(() => press('mine-soon'));
    act(() => press('mine'));
    act(() => press('third'));

    expect(useCurrentShowPinStore.getState().pinnedIds).toEqual(['mine-soon', 'mine']);
    expect(localStorage.getItem('myk9:current-show-choice')).toBe('mine-soon,mine');
  });

  it('unpins one show and forgets it', () => {
    const { result } = renderCurrent();
    act(() => pin('mine-soon'));
    act(() => useCurrentShowPinStore.getState().unpin('mine-soon'));

    expect(result.current.pinnedShowIds).toEqual([]);
    expect(localStorage.getItem('myk9:current-show-choice')).toBeNull();
  });

  it("ignores a closed show's pin, which holds no slot", () => {
    const closed = show({
      id: 'closed',
      name: 'Closed',
      clubId: 'club-mine',
      status: 'completed',
      startDate: '2026-10-01',
      endDate: '2026-10-02',
    });
    data.shows = [closed, mineSoon, mine];
    useCurrentShowPinStore.setState({ pinnedIds: ['closed', 'mine'] });
    const { result } = renderCurrent();
    expect(result.current.pinnedShowIds).toEqual(['mine']);

    act(() => pin('mine-soon'));
    expect(result.current.pinnedShowIds).toEqual(['mine', 'mine-soon']);
  });

  it('follows a pin made in another tab (the storage event)', () => {
    const { result } = renderCurrent();
    act(() => {
      localStorage.setItem('myk9:current-show-choice', 'mine-soon');
      window.dispatchEvent(new StorageEvent('storage', { key: 'myk9:current-show-choice' }));
    });
    expect(listed(result)).toEqual(['today:mine', 'pinned:mine-soon']);
  });
});
