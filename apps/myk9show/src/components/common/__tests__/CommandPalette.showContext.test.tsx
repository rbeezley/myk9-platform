import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Calendar } from 'lucide-react';
import { render } from '@/test/utils/testUtils';
import { CommandPalette } from '@/components/common/CommandPalette';
import { groupActions } from '@/features/actions/actionGroups';
import {
  resolveActions,
  type ActionViewer,
  type AppAction,
} from '@/features/actions/actionRegistry';
import type { CommandAction } from '@/features/command-menu/commandPaletteAdapter';

const state = vi.hoisted(() => ({ actions: [] as unknown[], records: [] as unknown[] }));

vi.mock('@/components/common/launcher/useLauncherEntryRows', () => ({
  ENTRY_ROW_PREFIX: 'launcher-entry-',
  useLauncherEntryRows: () => ({ rows: [], status: 'idle' }),
}));

vi.mock('@/features/actions/useCurrentActions', () => ({
  useCurrentActions: () => {
    const actions = state.actions as AppAction[];
    return {
      route: { kind: 'show', showId: 'show-1', shellMounted: true },
      actions,
      groups: groupActions(actions, {
        page: 'This page',
        'tools-entries': 'Entries and payments',
        'tools-show-day': 'Show day',
        'tools-messages': 'Messages',
        'tools-setup': 'Show setup',
        'tools-reports': 'Printing and reports',
        'tools-logistics': 'Logistics',
        'tools-close': 'End of show',
        list: 'This list',
        create: 'Create new',
      }),
      showToolsAttention: null,
      showName: 'Fall Scent Weekend',
      showDates: 'May 15-17, 2027',
      isShowToolsMenu: true,
    };
  },
}));

vi.mock('@/components/common/useCommandPaletteData', () => ({
  useCommandPaletteData: () => state.records,
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'viewer' },
    userWithRoles: { roles: ['secretary'] },
    hasRole: () => true,
    hasPermission: () => true,
  }),
}));

vi.mock('@/lib/networkUtils', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/networkUtils')>()),
  useOnlineStatus: () => false,
}));

const SECRETARY: ActionViewer = {
  canManageShow: true,
  canOperateShow: true,
  canCreateShows: true,
  canCreateDogs: true,
  canCreatePeople: true,
  canCreateClubs: true,
};

function record(id: string, title: string): CommandAction {
  return {
    id,
    title,
    subtitle: 'Go to show',
    icon: <Calendar />,
    action: vi.fn(),
    keywords: [title],
    category: 'data',
  };
}

const searchInput = () => screen.getByPlaceholderText(/search dogs, people, shows/i);
const type = (value: string) => fireEvent.change(searchInput(), { target: { value } });
const selected = () => document.querySelector('[cmdk-item][aria-selected="true"]');

beforeEach(() => {
  state.records = [];
  state.actions = resolveActions(
    { kind: 'show', showId: 'show-1', shellMounted: true, showHome: true },
    { ...SECRETARY, showTools: [] }
  );
  Element.prototype.scrollIntoView = vi.fn();
});

describe('Show tools search keeps the open show in view (MYK9-3316)', () => {
  it('names the show, with its dates, above the show tools a search finds', () => {
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    type('edit show');

    const name = screen.getByTestId('launcher-result-show-name');
    expect(within(name).getByText('Fall Scent Weekend')).toBeInTheDocument();
    expect(within(name).getByText('May 15-17, 2027')).toBeInTheDocument();
    // It heads the first group, so the group's own heading and its first row follow it.
    const group = screen.getByTestId('launcher-result-group-tools-setup');
    expect(group).toContainElement(name);
    expect(selected()).toHaveTextContent('Edit show details');
    expect(group).toContainElement(selected() as HTMLElement);
  });

  it('names the show once for a run of its groups, not on every heading', () => {
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    type('entr');

    expect(screen.getAllByTestId('launcher-result-show-name')).toHaveLength(1);
  });

  it('does not put the show on global results: places, records and Create new', () => {
    state.records = [record('show-fall', 'Fall Scent Weekend Club Show')];
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    const globalGroups = () =>
      ['go-to', 'records', 'create'].flatMap(id => {
        const group = screen.queryByTestId(`launcher-result-group-${id}`);
        return group ? [{ id, group }] : [];
      });

    // A query may also match show tools; the show is named there, never on the global groups.
    for (const query of ['dogs', 'add dog', 'fall scent']) {
      type(query);
      const found = globalGroups();
      expect(found.length, query).toBeGreaterThan(0);
      for (const { group } of found) {
        expect(within(group).queryByTestId('launcher-result-show-name')).toBeNull();
      }
    }
  });

  it('restarts the list at its top when the query changes', async () => {
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    const list = document.querySelector('[cmdk-list]') as HTMLElement;
    list.scrollTop = 120;
    type('edit show');

    await waitFor(() => expect(list.scrollTop).toBe(0));
  });
});

describe('the phone close block reserves its height in the list (MYK9-3314)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("publishes the block's own height plus the list's bottom padding for scroll padding", () => {
    state.actions = resolveActions(
      { kind: 'show', showId: 'show-1', shellMounted: true, showHome: true },
      { ...SECRETARY, showTools: [] }
    );
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(85);
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    const list = document.querySelector('[cmdk-list]') as HTMLElement;
    // jsdom resolves the list's `pb-4` to no pixels, so the gap term is 0 here.
    expect(list.style.getPropertyValue('--launcher-close-h')).toBe('85px');
  });

  it('stops reserving once the close block is gone (typing replaces the browse view)', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(85);
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    const list = document.querySelector('[cmdk-list]') as HTMLElement;
    expect(list.style.getPropertyValue('--launcher-close-h')).toBe('85px');

    type('edit show');

    expect(list.style.getPropertyValue('--launcher-close-h')).toBe('');
  });
});
