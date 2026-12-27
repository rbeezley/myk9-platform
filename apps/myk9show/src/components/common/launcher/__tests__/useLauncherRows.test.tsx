import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useLauncherRows } from '../useLauncherRows';
import { resolveActions } from '@/features/actions/actionRegistry';
import { usePageEditAction, usePageEditTargetStore } from '@/features/actions/pageEditTarget';

const viewer = vi.hoisted(() => ({ canOperate: true }));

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
    status: 'resolved',
    canManage: true,
    canOperate: viewer.canOperate,
    hasOperationalStaffRole: true,
    clubId: 'club-1',
  }),
}));

// Records are their own concern (CommandPalette.test.tsx); this file is the registry contract.
vi.mock('@/components/common/useCommandPaletteData', () => ({
  useCommandPaletteData: () => [],
}));

beforeEach(() => {
  usePageEditTargetStore.setState({ target: null, owner: null });
  viewer.canOperate = true;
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

const labels = (rows: { label: string }[]) => rows.map(row => row.label);

describe('the launcher lists exactly the action registry (MYK9-630, MYK9-2754)', () => {
  it('finds a search-only setup job by typing, though the menu does not list it (MYK9-3656)', () => {
    const at = (query: string) =>
      renderHook(() => useLauncherRows(query, vi.fn()), { wrapper: wrapperAt('/shows/show-1') })
        .result.current;

    expect(labels(at('').groups.flatMap(group => group.rows))).not.toContain('Premium list');
    expect(labels(at('premium').results.flatMap(group => group.rows))).toContain('Premium list');
    expect(labels(at('entry limit').results.flatMap(group => group.rows))).toContain(
      'Show entry limit'
    );
  });

  it('offers the registry list for the current show, in registry order, Create new included', () => {
    const { result } = renderHook(() => useLauncherRows('', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });

    const expected = resolveActions(
      { kind: 'show', showId: 'show-1', shellMounted: true, showHome: true },
      {
        canManageShow: true,
        canOperateShow: true,
        canCreateShows: true,
        canCreateDogs: true,
        canCreatePeople: true,
        canCreateClubs: true,
      }
    );

    const rows = result.current.groups.flatMap(group => group.rows);
    // The browse view leaves out the search-only rows (MYK9-3656).
    expect(labels(rows)).toEqual(labels(expected.filter(action => !action.typedOnly)));
    expect(result.current.groups.map(group => group.id)).toEqual([
      'tools-entries',
      'tools-show-day',
      'tools-messages',
      'tools-setup',
      'tools-reports',
      'tools-logistics',
      'tools-close',
      'create',
    ]);
    expect(result.current.groups.at(-1)?.heading).toBe('Create new');
    // There is no premium publish row anywhere: the details-panel card is the one verb.
    expect(rows.some(row => /publish premium/i.test(row.label))).toBe(false);
  });

  it.each(['release', 'post', 'publish results'])(
    'finds Post results when a secretary types "%s", and opens Show Desk (MYK9-2877)',
    term => {
      const onOpenChange = vi.fn();
      const { result } = renderHook(
        () => ({ rows: useLauncherRows(term, onOpenChange), location: useLocation() }),
        { wrapper: wrapperAt('/shows/show-1/results') }
      );

      const rows = result.current.rows.results.flatMap(group => group.rows);
      const post = rows.find(row => row.id === 'show-tool-post-results');
      expect(post?.label).toBe('Post results');
      act(() => post?.select?.());
      expect(result.current.location.pathname).toBe('/shows/show-1');
      expect(onOpenChange).toHaveBeenCalledWith(false);
    }
  );

  it('greys Post results for someone who cannot operate the show, and omits it off a show', () => {
    viewer.canOperate = false;
    const denied = renderHook(() => useLauncherRows('release', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });
    const post = denied.result.current.results
      .flatMap(g => g.rows)
      .find(r => r.id === 'show-tool-post-results');
    expect(post?.disabledReason).toBe('Trial secretary access only');
    expect(post?.select).toBeUndefined();
    viewer.canOperate = true;
    const off = renderHook(() => useLauncherRows('release', vi.fn()), {
      wrapper: wrapperAt('/dogs'),
    });
    expect(off.result.current.results.flatMap(g => g.rows).map(r => r.id)).not.toContain(
      'show-tool-post-results'
    );
  });

  it('keeps an item the registry greys out, with its reason and nothing to run', () => {
    viewer.canOperate = false;
    const { result } = renderHook(() => useLauncherRows('', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });

    const rows = result.current.groups.flatMap(group => group.rows);
    const addEntry = rows.find(row => row.id === 'show-add-mail-in-entry');
    expect(addEntry?.disabledReason).toBe('Trial secretary access only');
    expect(addEntry?.select).toBeUndefined();
    // Positive control: an enabled item can be chosen.
    expect(rows.find(row => row.label === 'Add classes')?.select).toBeTypeOf('function');
  });

  it('offers only Create new off a show route, and lists no places before typing', () => {
    const { result } = renderHook(() => useLauncherRows('', vi.fn()), {
      wrapper: wrapperAt('/dogs'),
    });

    expect(result.current.groups.map(group => group.id)).toEqual(['create']);
    expect(result.current.results).toEqual([]);
  });

  it('finds Edit dog on a dog page and runs it, closing the launcher', () => {
    const run = vi.fn();
    const onOpenChange = vi.fn();
    const { result } = renderHook(
      () => {
        usePageEditAction({ kind: 'dog', enabled: true, run });
        return useLauncherRows('', onOpenChange);
      },
      { wrapper: wrapperAt('/dogs/dog-1') }
    );

    const edit = result.current.groups[0]?.rows.find(row => row.label === 'Edit dog');
    edit?.select?.();
    expect(run).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('offers a trial page its own Add classes too', () => {
    const { result } = renderHook(
      () => {
        usePageEditAction({
          kind: 'trial',
          enabled: true,
          run: vi.fn(),
          addClassesHref: '/wizard?trialId=t1',
        });
        return useLauncherRows('', vi.fn());
      },
      { wrapper: wrapperAt('/trials/t1') }
    );
    expect(labels(result.current.groups[0]?.rows ?? [])).toEqual(['Edit trial', 'Add classes']);
  });

  it.each(['/shows/show-1', '/dogs'])(
    'takes each Create new row to its create panel, on %s',
    route => {
      const { result } = renderHook(
        () => ({ rows: useLauncherRows('', vi.fn()), location: useLocation() }),
        { wrapper: wrapperAt(route) }
      );
      const create = result.current.rows.groups.find(group => group.id === 'create')?.rows ?? [];
      const destinations = create
        .filter(row => row.select)
        .map(row => {
          act(() => row.select?.());
          const { pathname, search } = result.current.location;
          return [row.label, pathname + search];
        });

      expect(destinations).toEqual([
        ['Add show', '/?wizard=true'],
        ['Add dog', '/dogs?add=true'],
        ['Add person', '/people?add=true'],
        ['Add club', '/clubs?create=true'],
      ]);
    }
  );

  it('takes the show page actions to their routes', () => {
    const { result } = renderHook(
      () => ({ rows: useLauncherRows('', vi.fn()), location: useLocation() }),
      { wrapper: wrapperAt('/shows/show-1') }
    );
    const rows = result.current.rows.groups.flatMap(group => group.rows);
    const go = (id: string) => {
      act(() => rows.find(row => row.id === id)?.select?.());
      const { pathname, search } = result.current.location;
      return pathname + search;
    };

    expect(go('show-add-mail-in-entry')).toBe('/secretary/register/show-1');
    expect(go('show-add-new-trial')).toBe(
      '/secretary/create-show/wizard?showId=show-1&mode=add-trials'
    );
  });

  it('ranks typed matches under their headings, a label starting with the query first', () => {
    const { result } = renderHook(() => useLauncherRows('dog', vi.fn()), {
      wrapper: wrapperAt('/shows/show-1'),
    });
    const groups = result.current.results.map(group => [
      group.heading,
      group.rows.map(row => [row.kind, row.label]),
    ]);
    // "Dogs" starts with the query (MYK9-2764), so Go to leads, then the other label match.
    // Rows that only hold d-o-g in order across their words (cmdk's matching) rank below.
    expect(groups.slice(0, 2)).toEqual([
      ['Go to', [['navigation', 'Dogs']]],
      ['Create new', [['action', 'Add dog']]],
    ]);
  });
});
