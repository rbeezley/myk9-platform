import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { showFactory } from '@/test/utils/factories';
import type { Show } from '@/types/show-types';
import { ScopeType } from '@/types/auth-types';
import { useCurrentShow } from '../useCurrentShow';
import { resetPinSyncForTests, useCurrentShowPinStore } from '../currentShowPinStore';

const data = { shows: [] as Show[] };
const auth = { user: null as unknown, userWithRoles: null as unknown, isAdmin: false };

vi.mock('@/store/showStore', () => ({
  useShowStore: (select: (state: { shows: Show[] }) => unknown) => select({ shows: data.shows }),
}));
vi.mock('@/store/trialStore', () => ({
  useTrialStore: (select: (state: { trials: unknown[] }) => unknown) => select({ trials: [] }),
}));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => auth }));
const service = vi.hoisted(() => ({ loadPreferences: vi.fn(), updatePreferences: vi.fn() }));
vi.mock('@/services/preferences/userPreferencesService', () => ({
  userPreferencesService: service,
}));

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
    useCurrentShowPinStore.setState(useCurrentShowPinStore.getInitialState());
    resetPinSyncForTests();
    service.loadPreferences.mockReset().mockResolvedValue({ data: {} });
    service.updatePreferences.mockReset().mockResolvedValue({});
  });

  const savedPins = (userId = 'user-1') =>
    (
      JSON.parse(localStorage.getItem(`myk9-pinned-shows:${userId}`) ?? 'null') as {
        ids: string[];
      } | null
    )?.ids;
  const accountHolds = (ids: string[], changedAt = 1) =>
    service.loadPreferences.mockResolvedValue({ data: { pinnedShows: { ids, changedAt } } });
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
    expect(savedPins()).toEqual(['mine-soon']);
  });

  it('adds a second pin without replacing the first, and refuses a third', () => {
    renderCurrent();
    const open = ['mine', 'mine-soon', 'third'];
    const press = (id: string) => useCurrentShowPinStore.getState().pin(id, open);
    act(() => press('mine-soon'));
    act(() => press('mine'));
    act(() => press('third'));

    expect(useCurrentShowPinStore.getState().pinnedIds).toEqual(['mine-soon', 'mine']);
    expect(savedPins()).toEqual(['mine-soon', 'mine']);
  });

  it('unpins one show and forgets it', () => {
    const { result } = renderCurrent();
    act(() => pin('mine-soon'));
    act(() => useCurrentShowPinStore.getState().unpin('mine-soon'));

    expect(result.current.pinnedShowIds).toEqual([]);
    expect(savedPins()).toEqual([]);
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
    localStorage.setItem(
      'myk9-pinned-shows:user-1',
      JSON.stringify({ ids: ['closed', 'mine'], changedAt: 5, pending: false, starredOnce: true })
    );
    const { result } = renderCurrent();
    expect(result.current.pinnedShowIds).toEqual(['mine']);

    act(() => pin('mine-soon'));
    expect(result.current.pinnedShowIds).toEqual(['mine', 'mine-soon']);
  });

  it('follows a pin made in another tab (the storage event)', () => {
    const { result } = renderCurrent();
    act(() => {
      localStorage.setItem(
        'myk9-pinned-shows:user-1',
        JSON.stringify({ ids: ['mine-soon'], changedAt: Date.now(), starredOnce: true })
      );
      window.dispatchEvent(new StorageEvent('storage', { key: 'myk9-pinned-shows:user-1' }));
    });
    expect(listed(result)).toEqual(['today:mine', 'pinned:mine-soon']);
  });

  // MYK9-3563: pins follow the account.
  it('shows the pins the account holds on a device that has none', async () => {
    accountHolds(['mine-soon']);
    const { result } = renderCurrent();
    await waitFor(() => expect(result.current.pinnedShowIds).toEqual(['mine-soon']));
    expect(savedPins()).toEqual(['mine-soon']);
    expect(service.updatePreferences).not.toHaveBeenCalled();
  });

  it('sends a new pin to the account', async () => {
    renderCurrent();
    await waitFor(() => expect(service.loadPreferences).toHaveBeenCalled());
    act(() => pin('mine-soon'));
    await waitFor(() =>
      expect(service.updatePreferences).toHaveBeenCalledWith('user-1', {
        data: { pinnedShows: { ids: ['mine-soon'], changedAt: expect.any(Number) } },
      })
    );
  });

  it("carries this device's old pins into the account and forgets the old copy", async () => {
    localStorage.setItem('myk9:current-show-choice', 'mine-soon');
    const { result } = renderCurrent();
    await waitFor(() =>
      expect(service.updatePreferences).toHaveBeenCalledWith('user-1', {
        data: { pinnedShows: { ids: ['mine-soon'], changedAt: expect.any(Number) } },
      })
    );
    expect(result.current.pinnedShowIds).toEqual(['mine-soon']);
    expect(localStorage.getItem('myk9:current-show-choice')).toBeNull();
  });

  it("keeps the account's pins first and never more than two when carrying over", async () => {
    data.shows = [mine, mineSoon, show({ id: 'third', name: 'Third', clubId: 'club-mine' })];
    localStorage.setItem('myk9:current-show-choice', 'mine,mine-soon');
    accountHolds(['third']);
    const { result } = renderCurrent();
    await waitFor(() => expect(result.current.pinnedShowIds).toEqual(['third', 'mine']));
    expect(service.updatePreferences).toHaveBeenCalledWith('user-1', {
      data: { pinnedShows: { ids: ['third', 'mine'], changedAt: expect.any(Number) } },
    });
  });

  it('carries nothing over until the account has answered', async () => {
    localStorage.setItem('myk9:current-show-choice', 'mine-soon');
    service.loadPreferences.mockRejectedValue(new Error('offline'));
    const { result } = renderCurrent();
    await waitFor(() => expect(service.loadPreferences).toHaveBeenCalled());
    expect(result.current.pinnedShowIds).toEqual([]);
    expect(localStorage.getItem('myk9:current-show-choice')).toBe('mine-soon');
  });

  it('does not bring back a pin removed before the account answered', async () => {
    let answer: (value: unknown) => void = () => undefined;
    service.loadPreferences.mockReturnValue(new Promise(resolve => (answer = resolve)));
    renderCurrent();
    act(() => pin('mine-soon'));
    act(() => useCurrentShowPinStore.getState().unpin('mine-soon'));
    await act(async () => answer({ data: { pinnedShows: { ids: ['mine-soon'], changedAt: 1 } } }));
    await waitFor(() => expect(service.updatePreferences).toHaveBeenCalled());
    expect(savedPins()).toEqual([]);
  });

  it('keeps a pin made before the account answered, even when the account holds two', async () => {
    let answer: (value: unknown) => void = () => undefined;
    service.loadPreferences.mockReturnValue(new Promise(resolve => (answer = resolve)));
    renderCurrent();
    act(() => pin('mine-soon'));
    await act(async () => answer({ data: { pinnedShows: { ids: ['a', 'b'], changedAt: 1 } } }));
    await waitFor(() => expect(savedPins()).toEqual(['mine-soon', 'a']));
  });

  it('keeps a pin for a show not yet on this device when there is room', () => {
    localStorage.setItem(
      'myk9-pinned-shows:user-1',
      JSON.stringify({ ids: ['unseen'], changedAt: 5, starredOnce: true })
    );
    renderCurrent();
    act(() => useCurrentShowPinStore.getState().pin('mine', []));
    expect(savedPins()).toEqual(['mine', 'unseen']);
  });

  it("leaves another person's old device pins alone", () => {
    localStorage.setItem('myk9:current-show-choice', 'other');
    const { result } = renderCurrent();
    expect(result.current.pinnedShowIds).toEqual([]);
    expect(localStorage.getItem('myk9:current-show-choice')).toBe('other');
  });

  it("never shows one person's pins to the next on a shared computer", () => {
    const { result, rerender } = renderCurrent();
    act(() => pin('mine-soon'));
    auth.user = { id: 'user-2' };
    rerender();
    expect(result.current.pinnedShowIds).toEqual([]);
    expect(savedPins('user-1')).toEqual(['mine-soon']);
  });

  it('still pins when device storage throws', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    const spies = (['getItem', 'setItem', 'removeItem'] as const).map(method =>
      vi.spyOn(Storage.prototype, method).mockImplementation(blocked)
    );
    try {
      const { result } = renderCurrent();
      act(() => pin('mine-soon'));
      expect(result.current.pinnedShowIds).toEqual(['mine-soon']);
    } finally {
      spies.forEach(spy => spy.mockRestore());
    }
  });

  it('asks the account nothing for a viewer with no show to pin', () => {
    auth.userWithRoles = secretaryOf('club-nobody');
    renderCurrent();
    expect(service.loadPreferences).not.toHaveBeenCalled();
  });
});
