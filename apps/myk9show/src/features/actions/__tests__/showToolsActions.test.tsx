import type { ReactNode } from 'react';
import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionsLauncher } from '@/test/utils/actionsLauncher';
import { groupActions } from '@/features/actions/actionGroups';
import {
  ACTION_GROUP_ORDER,
  resolveActions,
  type ActionViewer,
} from '@/features/actions/actionRegistry';
import type { ShowToolItem } from '@/features/actions/showToolActions';
import { SHOW_CATALOGUE_GROUPS } from '@/features/actions/showToolsCatalogue';
import { useCurrentActions } from '@/features/actions/useCurrentActions';
import {
  usePageEditTargetStore,
  useShowDeskToolsRegistration,
} from '@/features/actions/pageEditTarget';
import type { ShowManageScopeStatus } from '@/hooks/useShowManageScope';

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';

const scope = vi.hoisted(() => ({
  status: 'resolved' as ShowManageScopeStatus,
  canManage: true,
  canOperate: true,
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ hasRole: () => true, hasPermission: () => true, rbacLoading: false }),
}));
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({
    status: scope.status,
    canManage: scope.canManage,
    canOperate: scope.canOperate,
    hasOperationalStaffRole: true,
    clubId: 'club-1',
  }),
}));
// The launcher's record search reads the replicas; this file is about the show tools rows.
vi.mock('@/components/common/useCommandPaletteData', () => ({
  useCommandPaletteData: () => [],
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: vi.fn(() => ({ select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle: vi.fn() })) })) })),
  },
}));

const TOOLS: ShowToolItem[] = [
  { id: 'self-checkin', group: 'show-day', title: 'Self check-in' },
  { id: 'access-codes', group: 'show-day', title: 'Access codes' },
  {
    id: 'volunteers',
    group: 'show-logistics',
    title: 'Volunteers',
    href: `/secretary/volunteers?showId=${SHOW_ID}`,
  },
  {
    id: 'incident-log',
    group: 'show-logistics',
    title: 'Incident log',
    attentionLabel: '2 urgent',
  },
];
const IDLE = { count: 0, tone: 'routine', incomplete: false } as const;

const viewer: ActionViewer = {
  canManageShow: true,
  canOperateShow: true,
  canCreateShows: false,
  canCreateDogs: false,
  canCreatePeople: false,
  canCreateClubs: false,
  showTools: TOOLS,
};
const route = { kind: 'show', showId: SHOW_ID, shellMounted: true } as const;

function wrapperAt(entry: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter>
      </QueryClientProvider>
    );
  };
}

const wrapper = wrapperAt(`/shows/${SHOW_ID}?trial=t1`);

function Probe() {
  const { pathname, search } = useLocation();
  return <output data-testid="probe">{pathname + search}</output>;
}

beforeEach(() => {
  usePageEditTargetStore.setState({
    target: null,
    owner: null,
    showTools: null,
    showToolsOwner: null,
    exports: [],
  });
  scope.status = 'resolved';
  scope.canManage = true;
  scope.canOperate = true;
});

describe('show tool icons (MYK9-1727)', () => {
  it('gives each Show Desk tool its own icon, not the shared wrench', () => {
    const rows = resolveActions(route, viewer).filter(action => action.id.startsWith('show-tool-'));
    const iconOf = (id: string) => rows.find(row => row.id === `show-tool-${id}`)?.icon;
    const deskTools = [
      'check-in-desk',
      'self-checkin',
      'access-codes',
      'message-exhibitors',
      'email-delivery',
      'volunteers',
      'lunch-orders',
      'tasks-notes',
      'incident-log',
    ];
    expect(deskTools.map(iconOf)).not.toContain('tool');
    expect(new Set(deskTools.map(iconOf)).size).toBe(deskTools.length);
  });

  it('adds no row for a page tool the catalogue does not hold', () => {
    const rows = resolveActions(route, {
      ...viewer,
      showTools: [{ id: 'some-new-tool', group: 'show-day', title: 'New tool' }],
    });
    expect(rows.some(row => row.id === 'show-tool-some-new-tool')).toBe(false);
  });
});

describe('show tool groups', () => {
  it('places the catalogue groups between the page and list sections, in the order a secretary reaches for them', () => {
    expect(ACTION_GROUP_ORDER).toEqual([
      'page',
      'tools-entries',
      'tools-show-day',
      'tools-messages',
      'tools-setup',
      'tools-reports',
      'tools-logistics',
      'tools-close',
      'list',
      'create',
    ]);
    expect(SHOW_CATALOGUE_GROUPS.map(group => group.label)).toEqual([
      'Entries and payments',
      'Show day',
      'Messages',
      'Show setup',
      'Printing and reports',
      'Logistics',
      'End of show',
    ]);
  });
});

describe('resolveActions with registered show tools', () => {
  const toolRows = (actions: ReturnType<typeof resolveActions>) =>
    actions.filter(a => a.id.startsWith('show-tool-'));

  it('links each Show Desk tool to its own ?tool= address, so every tab can reach it', () => {
    const rows = toolRows(resolveActions(route, viewer));
    const rowOf = (id: string) => rows.find(a => a.id === `show-tool-${id}`);
    expect(rowOf('self-checkin')?.href).toBe(`/shows/${SHOW_ID}?tool=self-checkin`);
    expect(rowOf('access-codes')?.href).toBe(`/shows/${SHOW_ID}?tool=access-codes`);
    expect(rowOf('volunteers')?.href).toBe(`/secretary/volunteers?showId=${SHOW_ID}`);
    expect(rowOf('incident-log')?.href).toBe(`/shows/${SHOW_ID}?tool=incident-log`);
  });

  it("takes the page's attention label as the row's badge", () => {
    const rows = toolRows(resolveActions(route, viewer));
    expect(rows.find(a => a.id === 'show-tool-incident-log')?.badge).toBe('2 urgent');
    expect(rows.find(a => a.id === 'show-tool-self-checkin')?.badge).toBeUndefined();
  });

  it('greys a tool the viewer cannot use, with its reason', () => {
    const actions = resolveActions(route, {
      ...viewer,
      showTools: [{ ...TOOLS[2]!, disabledReason: 'Trial secretary access only' }],
    });
    expect(actions.find(a => a.id === 'show-tool-volunteers')?.disabledReason).toBe(
      'Trial secretary access only'
    );
  });

  it('offers nothing to a viewer who cannot manage the show, or off a show route', () => {
    expect(toolRows(resolveActions(route, { ...viewer, canManageShow: false }))).toHaveLength(0);
    expect(toolRows(resolveActions({ kind: 'global' }, viewer))).toHaveLength(0);
  });

  it('groups the rows under the catalogue headings', () => {
    const groups = groupActions(resolveActions(route, viewer), {
      page: 'p',
      'tools-entries': 'Entries and payments',
      'tools-show-day': 'Show day',
      'tools-messages': 'Messages',
      'tools-setup': 'Show setup',
      'tools-reports': 'Printing and reports',
      'tools-logistics': 'Logistics',
      'tools-close': 'End of show',
      list: 'l',
      create: 'c',
    });
    expect(groups.map(group => group.heading)).toEqual([
      'Entries and payments',
      'Show day',
      'Messages',
      'Show setup',
      'Printing and reports',
      'Logistics',
      'End of show',
    ]);
  });
});

describe('useShowDeskToolsRegistration', () => {
  it('registers the tools and the page-computed attention while mounted', () => {
    const attention = { count: 3, tone: 'urgent', incomplete: true } as const;
    const { unmount } = renderHook(() =>
      useShowDeskToolsRegistration(TOOLS, attention, true, SHOW_ID)
    );
    const registered = usePageEditTargetStore.getState().showTools;
    expect(registered?.attention).toEqual(attention);
    expect(registered?.tools.map(tool => tool.id)).toEqual(TOOLS.map(tool => tool.id));
    expect(registered?.tools[3]).toEqual({
      id: 'incident-log',
      group: 'show-logistics',
      title: 'Incident log',
      attentionLabel: '2 urgent',
    });
    unmount();
    expect(usePageEditTargetStore.getState().showTools).toBeNull();
  });

  it('registers nothing until the viewer is resolved and manages the show', () => {
    const { rerender } = renderHook(
      ({ enabled }) => useShowDeskToolsRegistration(TOOLS, IDLE, enabled, SHOW_ID),
      { initialProps: { enabled: false } }
    );
    expect(usePageEditTargetStore.getState().showTools).toBeNull();
    rerender({ enabled: true });
    expect(usePageEditTargetStore.getState().showTools).not.toBeNull();
  });

  it('does not let a stale cleanup wipe a newer registration', () => {
    const first = renderHook(() => useShowDeskToolsRegistration(TOOLS, IDLE, true, SHOW_ID));
    const second = renderHook(() =>
      useShowDeskToolsRegistration(TOOLS.slice(0, 1), { ...IDLE, count: 1 }, true, SHOW_ID)
    );
    first.unmount();
    expect(usePageEditTargetStore.getState().showTools?.tools).toHaveLength(1);
    second.unmount();
    expect(usePageEditTargetStore.getState().showTools).toBeNull();
  });

  it('keeps the registration across re-renders that change only tool content', () => {
    const { rerender } = renderHook(
      ({ tools }) => useShowDeskToolsRegistration(tools, IDLE, true, SHOW_ID),
      { initialProps: { tools: TOOLS.map(tool => ({ ...tool })) } }
    );
    const before = usePageEditTargetStore.getState().showTools;
    rerender({ tools: TOOLS.map(tool => ({ ...tool })) });
    expect(usePageEditTargetStore.getState().showTools).toBe(before);
  });
});

describe('useCurrentActions with registered show tools', () => {
  it('keeps the current params on a tool link, in the headed sections', () => {
    act(() => {
      usePageEditTargetStore
        .getState()
        .registerShowTools(Symbol('t'), { showId: SHOW_ID, tools: TOOLS, attention: IDLE });
    });
    const { result } = renderHook(() => useCurrentActions(), { wrapper });
    const row = result.current.actions.find(a => a.id === 'show-tool-access-codes');
    // On the show home the link is search-only, so ?trial=t1 survives.
    expect(row?.href).toBe('?trial=t1&tool=access-codes');
    expect(result.current.groups.map(g => g.heading)).toEqual(
      expect.arrayContaining(['Show day', 'Logistics'])
    );
    expect(result.current.showToolsAttention).toEqual(IDLE);
  });

  it('hides rows and attention for a viewer who does not manage the show', () => {
    scope.canManage = false;
    act(() => {
      usePageEditTargetStore
        .getState()
        .registerShowTools(Symbol('t'), { showId: SHOW_ID, tools: TOOLS, attention: IDLE });
    });
    const { result } = renderHook(() => useCurrentActions(), { wrapper });
    expect(result.current.actions.some(a => a.id.startsWith('show-tool-'))).toBe(false);
    expect(result.current.showToolsAttention).toBeNull();
  });

  it('ignores a registration for another show: the rows stay, with no badge and no attention', () => {
    act(() => {
      usePageEditTargetStore.getState().registerShowTools(Symbol('t'), {
        showId: 'some-other-show',
        tools: TOOLS,
        attention: { count: 4, tone: 'urgent', incomplete: false },
      });
    });
    const { result } = renderHook(() => useCurrentActions(), { wrapper });
    expect(result.current.actions.some(a => a.id.startsWith('show-tool-'))).toBe(true);
    expect(
      result.current.actions.find(a => a.id === 'show-tool-incident-log')?.badge
    ).toBeUndefined();
    expect(result.current.showToolsAttention).toBeNull();
  });

  it('keeps the rows but drops their badges when the show page unmounts', () => {
    const page = renderHook(() => useShowDeskToolsRegistration(TOOLS, IDLE, true, SHOW_ID));
    const { result } = renderHook(() => useCurrentActions(), { wrapper });
    expect(result.current.actions.find(a => a.id === 'show-tool-incident-log')?.badge).toBe(
      '2 urgent'
    );
    page.unmount();
    expect(result.current.actions.some(a => a.id === 'show-tool-volunteers')).toBe(true);
    expect(
      result.current.actions.find(a => a.id === 'show-tool-incident-log')?.badge
    ).toBeUndefined();
  });
});

describe('HeaderActions trigger badge', () => {
  function register(
    attention: { count: number; tone: 'urgent' | 'routine'; incomplete: boolean },
    withProbe = false
  ) {
    act(() => {
      usePageEditTargetStore
        .getState()
        .registerShowTools(Symbol('t'), { showId: SHOW_ID, tools: TOOLS, attention });
    });
    render(
      <>
        <ActionsLauncher />
        {withProbe && <Probe />}
      </>,
      { wrapper }
    );
  }

  it('shows an urgent count with screen-reader text', () => {
    register({ count: 2, tone: 'urgent', incomplete: false });
    const badge = screen.getByTestId('header-actions-badge');
    expect(badge).toHaveAttribute('data-tone', 'urgent');
    expect(badge).toHaveTextContent('2 items need attention');
  });

  it('shows a routine count as a floor when a source is unreadable', () => {
    register({ count: 1, tone: 'routine', incomplete: true });
    const badge = screen.getByTestId('header-actions-badge');
    expect(badge).toHaveAttribute('data-tone', 'routine');
    expect(badge).toHaveTextContent('1 item needs attention, and some could not be checked');
  });

  it('says it cannot check, rather than reading as idle', () => {
    register({ count: 0, tone: 'routine', incomplete: true });
    const badge = screen.getByTestId('header-actions-badge');
    expect(badge).toHaveAttribute('data-tone', 'unknown');
    expect(badge).toHaveTextContent('?');
    expect(badge).toHaveTextContent(/cannot check/i);
  });

  it('shows no badge when nothing is waiting', () => {
    register(IDLE);
    expect(screen.queryByTestId('header-actions-badge')).not.toBeInTheDocument();
  });

  it('lists the tool rows with their attention badge, each taking the viewer to its tool', async () => {
    register(IDLE, true);
    await userEvent.click(screen.getByTestId('header-actions-trigger'));
    const row = await screen.findByTestId('launcher-action-show-tool-incident-log');
    expect(row).toHaveTextContent('2 urgent');

    await userEvent.click(row);
    expect(await screen.findByTestId('probe')).toHaveTextContent(
      `/shows/${SHOW_ID}?trial=t1&tool=incident-log`
    );
  });

  it('takes a door-only tool to its own page', async () => {
    register(IDLE, true);
    await userEvent.click(screen.getByTestId('header-actions-trigger'));
    await userEvent.click(await screen.findByTestId('launcher-action-show-tool-volunteers'));
    expect(await screen.findByTestId('probe')).toHaveTextContent(
      `/secretary/volunteers?showId=${SHOW_ID}`
    );
  });

  it('lists the entry lists under Entries and payments, each row badged when it has a count (MYK9-1594)', async () => {
    const lists: ShowToolItem[] = [
      {
        id: 'entry-list-pulls',
        group: 'entry-lists',
        title: 'Pulls',
        href: `/shows/${SHOW_ID}/entries?tab=exceptions&exception=pulls`,
        attentionLabel: '1',
      },
      {
        id: 'entry-list-waitlist',
        group: 'entry-lists',
        title: 'Waitlist',
        href: `/shows/${SHOW_ID}/entries?tab=exceptions&exception=waitlist`,
      },
    ];
    act(() => {
      usePageEditTargetStore.getState().registerShowTools(Symbol('t'), {
        showId: SHOW_ID,
        tools: lists,
        attention: { count: 1, tone: 'routine', incomplete: false },
      });
    });
    render(
      <>
        <ActionsLauncher />
        <Probe />
      </>,
      { wrapper }
    );

    expect(screen.getByTestId('header-actions-badge')).toHaveTextContent('1 item needs attention');
    await userEvent.click(screen.getByTestId('header-actions-trigger'));
    const group = await screen.findByTestId('header-action-group-tools-entries');
    expect(group).toHaveTextContent('Entries and payments');
    const pulls = within(group).getByTestId('launcher-action-show-tool-entry-list-pulls');
    expect(pulls).toHaveTextContent('1');
    // Waitlist has no count today, so no badge.
    expect(
      within(group).getByTestId('launcher-action-show-tool-entry-list-waitlist')
    ).not.toHaveTextContent(/\d/);
    await userEvent.click(pulls);
    expect(await screen.findByTestId('probe')).toHaveTextContent(
      `/shows/${SHOW_ID}/entries?tab=exceptions&exception=pulls`
    );
  });

  it('draws every row, including a greyed two-line one, at the 48px row height (MYK9-2754)', async () => {
    act(() => {
      usePageEditTargetStore.getState().registerShowTools(Symbol('t'), {
        showId: SHOW_ID,
        tools: [
          ...TOOLS,
          {
            id: 'late-entry',
            group: 'show-day',
            title: 'Add late entry',
            disabledReason: 'No classes with space',
          },
        ],
        attention: IDLE,
      });
    });
    render(<ActionsLauncher />, { wrapper });
    await userEvent.click(screen.getByTestId('header-actions-trigger'));

    const link = await screen.findByTestId('launcher-action-show-tool-self-checkin');
    const greyed = screen.getByTestId('launcher-action-show-tool-late-entry');
    expect(link).toHaveClass('min-h-12');
    expect(greyed).toHaveClass('min-h-12');
  });

  it('names the trigger Show tools with the badge text inside it', () => {
    register({ count: 2, tone: 'urgent', incomplete: false });
    const trigger = screen.getByRole('button', { name: /^Show tools and search/ });
    expect(trigger).toBe(screen.getByTestId('header-actions-trigger'));
    expect(trigger).toContainElement(screen.getByTestId('header-actions-badge'));
    expect(trigger).toHaveAccessibleName(/Show tools.*2 items need attention/);
  });

  it('shows no badge off a show route, even with a registration in the store', () => {
    act(() => {
      usePageEditTargetStore.getState().registerShowTools(Symbol('t'), {
        showId: SHOW_ID,
        tools: TOOLS,
        attention: { count: 2, tone: 'urgent', incomplete: false },
      });
    });
    render(<ActionsLauncher />, { wrapper: wrapperAt('/dogs') });
    // Positive control: the trigger offers actions here, so the badge could have shown.
    expect(screen.getByTestId('header-actions-trigger')).toHaveTextContent(/^Actions/);
    expect(screen.queryByTestId('header-actions-badge')).not.toBeInTheDocument();
  });

  it('shows no badge while the viewer scope is unresolved', () => {
    scope.status = 'resolving';
    act(() => {
      usePageEditTargetStore.getState().registerShowTools(Symbol('t'), {
        showId: SHOW_ID,
        tools: TOOLS,
        attention: { count: 2, tone: 'urgent', incomplete: false },
      });
    });
    render(<ActionsLauncher />, { wrapper });
    expect(screen.queryByTestId('header-actions-badge')).not.toBeInTheDocument();
  });

  it('greys a tool the viewer cannot use, with its reason', async () => {
    act(() => {
      usePageEditTargetStore.getState().registerShowTools(Symbol('t'), {
        showId: SHOW_ID,
        tools: [{ ...TOOLS[2]!, disabledReason: 'Trial secretary access only' }],
        attention: IDLE,
      });
    });
    render(<ActionsLauncher />, { wrapper });
    await userEvent.click(screen.getByTestId('header-actions-trigger'));
    const row = await screen.findByTestId('launcher-action-show-tool-volunteers');
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).toHaveTextContent('Trial secretary access only');
    expect(row).not.toHaveAttribute('href');
  });
});
