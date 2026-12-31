import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useLauncherRows } from '../useLauncherRows';

const viewer = vi.hoisted(() => ({
  canOperate: true,
  scopeStatus: 'resolved' as 'resolved' | 'resolving' | 'unavailable',
}));
const read = vi.hoisted(() => ({ getEntriesForShow: vi.fn() }));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'user-1' },
    hasRole: () => true,
    hasPermission: () => true,
    userWithRoles: null,
  }),
}));

vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({
    status: viewer.scopeStatus,
    canManage: true,
    canOperate: viewer.canOperate && viewer.scopeStatus === 'resolved',
    hasOperationalStaffRole: true,
    clubId: 'club-1',
  }),
}));

vi.mock('@/services/database/entries/secretary', () => ({
  getEntriesForShow: read.getEntriesForShow,
}));

vi.mock('@/components/common/useCommandPaletteData', () => ({
  useCommandPaletteData: () => [
    {
      id: 'dog-1',
      title: 'Willow',
      subtitle: 'Mixed · Go to dog profile',
      icon: null,
      action: vi.fn(),
      keywords: ['Willow'],
      category: 'data',
    },
  ],
}));

const entry = (id: string, dog: string, armband: string | null, className: string) => ({
  id,
  armband,
  dog: { id: `dog-${id}`, name: dog, call_name: null },
  class: { id: `class-${id}`, name: className },
});

beforeEach(() => {
  viewer.canOperate = true;
  viewer.scopeStatus = 'resolved';
  read.getEntriesForShow.mockReset();
  read.getEntriesForShow.mockResolvedValue({
    data: [
      entry('e1', 'Willow', '200', 'Container Novice A'),
      entry('e2', 'Hazel', '201', 'Interior Novice A'),
    ],
    error: null,
  });
});

function wrapperAt(route: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>
      </QueryClientProvider>
    );
  };
}

describe('the launcher offers a dog’s entry in the open show (MYK9-2876)', () => {
  it('lists the entry above the dog profile and opens Entry Forms with the search applied', async () => {
    const onOpenChange = vi.fn();
    const { result } = renderHook(
      () => ({ rows: useLauncherRows('Willow', onOpenChange), location: useLocation() }),
      { wrapper: wrapperAt('/shows/show-1') }
    );

    // The entry leads, then the dog; rows that only hold w-i-l-l-o-w in order across their
    // words (cmdk's matching) follow.
    await waitFor(() =>
      expect(
        result.current.rows.results.flatMap(group => group.rows.map(row => row.label)).slice(0, 2)
      ).toEqual(['Willow · armband 200 · Container Novice A', 'Willow'])
    );
    const entries = result.current.rows.results.find(
      group => group.heading === 'Entries in this show'
    );
    expect(entries?.rows).toHaveLength(1);
    expect(entries?.rows[0]?.id).toBe('launcher-entry-e1');
    expect(result.current.rows.results[0]?.id).toBe('show-entries');

    entries?.rows[0]?.select?.();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    await waitFor(() => expect(result.current.location.pathname).toBe('/shows/show-1/entries'));
    expect(result.current.location.search).toBe('?entry=e1');
    expect(read.getEntriesForShow).toHaveBeenCalledWith('show-1', expect.any(Object));
  });

  it('reports incomplete until the roster loads, so an empty list is never read as "no match"', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    read.getEntriesForShow.mockReturnValue(new Promise(r => (resolve = r)));
    const { result } = renderHook(() => useLauncherRows('Willow', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });
    await waitFor(() => expect(result.current.entriesStatus).toBe('incomplete'));
    resolve({ data: [entry('e1', 'Willow', '200', 'Container Novice A')], error: null });
    await waitFor(() => expect(result.current.entriesStatus).toBe('ready'));
  });

  it('reports an unreadable roster as incomplete, with the other results still listed', async () => {
    read.getEntriesForShow.mockResolvedValue({ data: null, error: new Error('read failed') });
    const { result } = renderHook(() => useLauncherRows('Willow', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });
    // The initial loading render is also 'incomplete': wait for the read to have failed first.
    await waitFor(() =>
      expect(read.getEntriesForShow).toHaveBeenCalledWith('show-1', expect.any(Object))
    );
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(result.current.entriesStatus).toBe('incomplete');
    expect(result.current.results.flatMap(group => group.rows.map(row => row.label))).toContain(
      'Willow'
    );
  });

  it.each(['resolving', 'unavailable'] as const)(
    'reports incomplete, and reads nothing, while show access is %s for staff',
    async scopeStatus => {
      viewer.scopeStatus = scopeStatus;
      const { result } = renderHook(() => useLauncherRows('Willow', vi.fn()), {
        wrapper: wrapperAt('/shows/show-1'),
      });
      await waitFor(() => expect(result.current.entriesStatus).toBe('incomplete'));
      expect(read.getEntriesForShow).not.toHaveBeenCalled();
    }
  );

  it('offers no entry results without staff access to the show, and never reads them', async () => {
    viewer.canOperate = false;
    const { result } = renderHook(() => useLauncherRows('Willow', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });

    await waitFor(() =>
      expect(
        result.current.results.flatMap(group => group.rows.map(row => row.label)).slice(0, 1)
      ).toEqual(['Willow'])
    );
    // No entry row: the only "Willow" is the dog's profile.
    expect(
      result.current.results.flatMap(group => group.rows.map(row => row.label)).join('|')
    ).not.toContain('armband');
    expect(read.getEntriesForShow).not.toHaveBeenCalled();
    // Settled access that is not operational is "not applicable", never "could not be searched".
    expect(result.current.entriesStatus).toBe('idle');
  });

  it('is idle with nothing typed, so the launcher reads no roster and shows no note', async () => {
    const { result } = renderHook(() => useLauncherRows('', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });
    await waitFor(() => expect(result.current.groups.length).toBeGreaterThan(0));
    expect(result.current.entriesStatus).toBe('idle');
    expect(read.getEntriesForShow).not.toHaveBeenCalled();
  });

  it('ranks every match before cutting, so an exact name is not crowded out by loose ones', async () => {
    read.getEntriesForShow.mockResolvedValue({
      data: [
        entry('a', 'Bowie', '1', 'Container Novice A'),
        entry('b', 'Rowie', '2', 'Container Novice A'),
        entry('c', 'Zowie', '3', 'Container Novice A'),
        entry('d', 'Owie', '4', 'Container Novice A'),
      ],
      error: null,
    });
    const { result } = renderHook(() => useLauncherRows('Owie', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });

    await waitFor(() =>
      expect(result.current.results.find(group => group.id === 'show-entries')).toBeDefined()
    );
    const rows = result.current.results.find(group => group.id === 'show-entries')?.rows ?? [];
    expect(rows[0]?.label.startsWith('Owie')).toBe(true);
  });

  it('keeps an exact name above longer names that start with it', async () => {
    read.getEntriesForShow.mockResolvedValue({
      data: [
        entry('a', 'Willowbrook', '1', 'Container Novice A'),
        entry('b', 'Willowbrook', '2', 'Interior Novice A'),
        entry('c', 'Willowbrook', '3', 'Exterior Novice A'),
        entry('d', 'Willow', '4', 'Container Novice A'),
      ],
      error: null,
    });
    const { result } = renderHook(() => useLauncherRows('Willow', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });

    await waitFor(() =>
      expect(result.current.results.find(group => group.id === 'show-entries')).toBeDefined()
    );
    const rows = result.current.results.find(group => group.id === 'show-entries')?.rows ?? [];
    expect(rows).toHaveLength(3);
    expect(rows[0]?.id).toBe('launcher-entry-d');
  });

  it('links each class entry of one dog, sharing an armband, to its own entry', async () => {
    read.getEntriesForShow.mockResolvedValue({
      data: [
        entry('a', 'Willow', '200', 'Container Novice A'),
        entry('b', 'Willow', '200', 'Interior Novice A'),
      ],
      error: null,
    });
    const { result } = renderHook(() => useLauncherRows('Willow', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });

    await waitFor(() =>
      expect(result.current.results.find(group => group.id === 'show-entries')).toBeDefined()
    );
    const rows = result.current.results.find(group => group.id === 'show-entries')?.rows ?? [];
    expect(rows.map(row => row.id)).toEqual(['launcher-entry-a', 'launcher-entry-b']);
  });

  it('says which trial when one class is entered in two', async () => {
    const withTrial = (id: string, trialNumber: string) => ({
      ...entry(id, 'Willow', '200', 'Container Novice A'),
      trial: { trial_number: trialNumber, trial_date: null },
    });
    read.getEntriesForShow.mockResolvedValue({
      data: [
        withTrial('a', '1'),
        withTrial('b', '2'),
        entry('c', 'Willow', '200', 'Interior Novice A'),
      ],
      error: null,
    });
    const { result } = renderHook(() => useLauncherRows('Willow', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });

    await waitFor(() =>
      expect(result.current.results.find(group => group.id === 'show-entries')).toBeDefined()
    );
    const rows = result.current.results.find(group => group.id === 'show-entries')?.rows ?? [];
    expect(rows.map(row => row.label)).toEqual([
      'Willow · armband 200 · Container Novice A · Trial 1',
      'Willow · armband 200 · Container Novice A · Trial 2',
      'Willow · armband 200 · Interior Novice A',
    ]);
  });

  it('keeps the dog profile when the dog has more entries than the entry limit', async () => {
    read.getEntriesForShow.mockResolvedValue({
      data: ['a', 'b', 'c', 'd', 'e'].map(id => entry(id, 'Willow', '200', `Class ${id}`)),
      error: null,
    });
    const { result } = renderHook(() => useLauncherRows('Willow', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });

    await waitFor(() =>
      expect(result.current.results.find(group => group.id === 'show-entries')).toBeDefined()
    );
    const rows = result.current.results.flatMap(group => group.rows);
    expect(rows.filter(row => row.id.startsWith('launcher-entry-'))).toHaveLength(3);
    expect(rows.some(row => row.label === 'Willow')).toBe(true);
  });

  it('keeps an exact armband above longer armbands that start with it', async () => {
    read.getEntriesForShow.mockResolvedValue({
      data: [
        entry('a', 'Bowie', '200', 'Container Novice A'),
        entry('b', 'Rowie', '201', 'Container Novice A'),
        entry('c', 'Zowie', '202', 'Container Novice A'),
        entry('d', 'Owie', '20', 'Container Novice A'),
      ],
      error: null,
    });
    const { result } = renderHook(() => useLauncherRows('20', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });

    await waitFor(() =>
      expect(result.current.results.some(group => group.id.startsWith('show-entries'))).toBe(true)
    );
    const rows = result.current.results
      .filter(group => group.id.startsWith('show-entries'))
      .flatMap(group => group.rows);
    expect(rows.map(row => row.id)).toContain('launcher-entry-d');
  });

  it('adds the date when two trials share a number', async () => {
    const onDay = (id: string, date: string) => ({
      ...entry(id, 'Willow', '200', 'Container Novice A'),
      trial: { trial_number: '1', trial_date: date },
    });
    read.getEntriesForShow.mockResolvedValue({
      data: [onDay('a', '2026-12-12'), onDay('b', '2026-12-13')],
      error: null,
    });
    const { result } = renderHook(() => useLauncherRows('Willow', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });

    await waitFor(() =>
      expect(result.current.results.some(group => group.id.startsWith('show-entries'))).toBe(true)
    );
    const labels = result.current.results
      .filter(group => group.id.startsWith('show-entries'))
      .flatMap(group => group.rows.map(row => row.label));
    expect(labels).toEqual([
      'Willow · armband 200 · Container Novice A · Trial 1 2026-12-12',
      'Willow · armband 200 · Container Novice A · Trial 1 2026-12-13',
    ]);
  });

  it('offers none off a show page', () => {
    const { result } = renderHook(() => useLauncherRows('Willow', vi.fn()), {
      wrapper: wrapperAt('/dogs'),
    });

    expect(result.current.results.some(group => group.id === 'show-entries')).toBe(false);
    expect(read.getEntriesForShow).not.toHaveBeenCalled();
  });
});
