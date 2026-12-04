import { describe, expect, it, vi, beforeEach, onTestFinished } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { Calendar } from 'lucide-react';
import { render } from '@/test/utils/testUtils';
import { CommandPalette } from '@/components/common/CommandPalette';
import { launcherRowLabels } from '@/test/utils/actionsLauncher';
import { groupActions } from '@/features/actions/actionGroups';
import {
  resolveActions,
  type ActionViewer,
  type AppAction,
} from '@/features/actions/actionRegistry';
import type { ShowToolItem } from '@/features/actions/showToolActions';
import type { CommandAction } from '@/features/command-menu/commandPaletteAdapter';

const state = vi.hoisted(() => ({ actions: [] as unknown[], records: [] as unknown[] }));

vi.mock('@/features/actions/useCurrentActions', () => ({
  useCurrentActions: () => {
    const actions = state.actions as AppAction[];
    return {
      route: { kind: 'show', showId: 'show-1', shellMounted: true },
      actions,
      groups: groupActions(actions, {
        page: 'This page',
        show: 'Fall Scent Weekend',
        'entry-lists': 'Entry lists',
        'show-day': 'Show day',
        'show-logistics': 'Show logistics',
        list: 'This list',
        create: 'Create new',
      }),
      showToolsAttention: null,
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

const TOOLS: ShowToolItem[] = [
  { id: 'check-in-desk', group: 'show-day', title: 'Check-in desk', href: '/desk' },
  { id: 'access-codes', group: 'show-day', title: 'Access codes' },
  { id: 'volunteers', group: 'show-logistics', title: 'Volunteers', href: '/volunteers' },
  {
    id: 'incident-log',
    group: 'show-logistics',
    title: 'Incident log',
    attentionLabel: '2 urgent',
  },
];

const SECRETARY: ActionViewer = {
  canManageShow: true,
  canOperateShow: true,
  canCreateShows: true,
  canCreateDogs: true,
  canCreatePeople: true,
  canCreateClubs: true,
};

function showPage(viewer: Partial<ActionViewer> = {}) {
  state.actions = resolveActions(
    { kind: 'show', showId: 'show-1', shellMounted: true, showHome: true },
    { ...SECRETARY, showTools: TOOLS, ...viewer }
  );
}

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

function Probe() {
  const { pathname, search } = useLocation();
  return <output data-testid="probe">{pathname + search}</output>;
}

beforeEach(() => {
  state.actions = [];
  state.records = [];
  Element.prototype.scrollIntoView = vi.fn();
});

const option = (testId: string) => screen.getByTestId(`launcher-action-${testId}`);

describe('the launcher browse view (MYK9-2754)', () => {
  it("lays a show page's three show groups out as three columns, with Create new below", () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" />);

    const columns = screen.getByTestId('launcher-columns');
    expect(columns).toHaveAttribute('data-columns', '3');
    const [show, day, logistics] = Array.from(columns.children) as HTMLElement[];
    expect(within(show!).getByText('Fall Scent Weekend')).toBeInTheDocument();
    expect(within(day!).getByText('Show day')).toBeInTheDocument();
    expect(within(logistics!).getByText('Show logistics')).toBeInTheDocument();
    expect(launcherRowLabels(show!)).toEqual([
      'Edit show',
      'Add entry',
      'Add trial',
      'Add classes',
      'Select classes',
      'Close the show',
    ]);
    // Add entry, Add trial and Add classes stay in the show's own group, not Create new.
    const create = screen.getByTestId('header-action-group-create');
    expect(columns).not.toContainElement(create);
    expect(launcherRowLabels(create)).toEqual(['Add show', 'Add dog', 'Add person', 'Add club']);
  });

  it('gives a page with one short group a single column', () => {
    // useCurrentActions binds each command item's callback; the stub does it here.
    state.actions = resolveActions(
      { kind: 'global' },
      { ...SECRETARY, canCreateShows: false, pageObject: { kind: 'dog' } }
    ).map(action => (action.command ? { ...action, run: vi.fn() } : action));
    render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" />);

    expect(screen.getByTestId('launcher-columns')).toHaveAttribute('data-columns', '1');
    expect(screen.getByTestId('launcher').className).toContain('sm:max-w-md');
  });

  it('draws each action with its own icon, not one generic arrow', () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" />);

    expect(option('show-add-mail-in-entry').querySelector('svg.lucide-ticket')).not.toBeNull();
    expect(option('show-tool-access-codes').querySelector('svg.lucide-key-round')).not.toBeNull();
    expect(option('show-settings').querySelector('svg.lucide-pencil')).not.toBeNull();
  });

  it('gives Access codes and Select classes their second line, and nothing else one', () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" />);

    expect(option('show-tool-access-codes')).toHaveTextContent('Judge and ringside entry codes');
    expect(option('show-select-classes')).toHaveTextContent('Change several classes at once');
    expect(option('show-settings')).toHaveTextContent(/^Edit show$/);
  });

  it('ends a row with its registry badge', () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" />);

    expect(screen.getByTestId('launcher-action-show-tool-incident-log-badge')).toHaveTextContent(
      '2 urgent'
    );
  });

  it('shows a greyed item with its reason and no badge, and choosing it does nothing', () => {
    const onOpenChange = vi.fn();
    showPage({
      showTools: [
        { ...TOOLS[3]!, disabledReason: 'Trial secretary access only' },
        ...TOOLS.slice(0, 3),
      ],
    });
    render(
      <>
        <CommandPalette open onOpenChange={onOpenChange} mode="browse" />
        <Probe />
      </>,
      { initialRoute: '/shows/show-1' }
    );

    const row = option('show-tool-incident-log');
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).toHaveTextContent('Trial secretary access only');
    expect(screen.queryByTestId('launcher-action-show-tool-incident-log-badge')).toBeNull();
    fireEvent.click(row);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('probe')).toHaveTextContent(/^\/shows\/show-1$/);
  });

  it('opens with the cursor in the list for Actions, and in the search field for Search', async () => {
    showPage();
    const { unmount } = render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" />);
    const input = screen.getByPlaceholderText(/search dogs, people, shows/i);
    await waitFor(() => expect(document.activeElement).toHaveAttribute('cmdk-list'));
    expect(input).not.toHaveFocus();
    unmount();

    render(<CommandPalette open onOpenChange={vi.fn()} mode="search" />);
    await waitFor(() =>
      expect(screen.getByPlaceholderText(/search dogs, people, shows/i)).toHaveFocus()
    );
  });

  it('moves across columns with Left and Right, and Enter chooses the selected row', async () => {
    showPage();
    const onOpenChange = vi.fn();
    const { user } = render(
      <>
        <CommandPalette open onOpenChange={onOpenChange} mode="browse" />
        <Probe />
      </>,
      { initialRoute: '/shows/show-1' }
    );
    await waitFor(() => expect(document.activeElement).toHaveAttribute('cmdk-list'));
    expect(option('show-settings')).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowDown}{ArrowRight}');
    expect(option('show-tool-access-codes')).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowRight}');
    expect(option('show-tool-incident-log')).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowLeft}{ArrowUp}');
    expect(option('show-tool-check-in-desk')).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent('/desk'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('starts a search when the viewer types in the browse view', async () => {
    showPage();
    const { user } = render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" />);
    await waitFor(() => expect(document.activeElement).toHaveAttribute('cmdk-list'));

    await user.keyboard('vol');

    const input = screen.getByPlaceholderText(/search dogs, people, shows/i);
    expect(input).toHaveValue('vol');
    expect(input).toHaveFocus();
    expect(launcherRowLabels(screen.getByTestId('launcher-results'))).toEqual(['Volunteers']);
  });
});

describe('the launcher keyboard (MYK9-2754 review)', () => {
  const searchField = () => screen.getByPlaceholderText(/search dogs, people, shows/i);
  const closedWith = (onOpenChange: ReturnType<typeof vi.fn>) =>
    onOpenChange.mock.calls.some(call => call[0] === false);

  it.each(['{Enter}', ' '])(
    'lets the focused Close button handle %j itself, choosing no row',
    async key => {
      showPage();
      const onOpenChange = vi.fn();
      const { user } = render(
        <>
          <CommandPalette open onOpenChange={onOpenChange} mode="browse" />
          <Probe />
        </>,
        { initialRoute: '/shows/show-1' }
      );
      await waitFor(() => expect(document.activeElement).toHaveAttribute('cmdk-list'));
      expect(option('show-settings')).toHaveAttribute('aria-selected', 'true');

      screen.getByRole('button', { name: 'Close' }).focus();
      await user.keyboard(key);

      expect(closedWith(onOpenChange)).toBe(true);
      expect(searchField()).toHaveValue('');
      expect(screen.getByTestId('probe')).toHaveTextContent(/^\/shows\/show-1$/);
    }
  );

  it.each(['{Enter}', ' '])(
    'lets the focused All shortcuts button handle %j itself, choosing no row',
    async key => {
      showPage();
      const onOpenChange = vi.fn();
      const onShowShortcuts = vi.fn();
      const { user } = render(
        <>
          <CommandPalette
            open
            onOpenChange={onOpenChange}
            mode="browse"
            onShowShortcuts={onShowShortcuts}
          />
          <Probe />
        </>,
        { initialRoute: '/shows/show-1' }
      );
      await waitFor(() => expect(document.activeElement).toHaveAttribute('cmdk-list'));

      screen.getByRole('button', { name: /all shortcuts/i }).focus();
      await user.keyboard(key);

      expect(onShowShortcuts).toHaveBeenCalledTimes(1);
      expect(searchField()).toHaveValue('');
      expect(screen.getByTestId('probe')).toHaveTextContent(/^\/shows\/show-1$/);
    }
  );

  it('points aria-activedescendant at the row Left and Right select, and scrolls it into view', async () => {
    showPage();
    const { user } = render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" />);
    await waitFor(() => expect(document.activeElement).toHaveAttribute('cmdk-list'));
    const list = document.activeElement as HTMLElement;
    const scrolled = vi.mocked(Element.prototype.scrollIntoView);

    await user.keyboard('{ArrowDown}{ArrowRight}');
    const accessCodes = option('show-tool-access-codes');
    expect(accessCodes).toHaveAttribute('aria-selected', 'true');
    expect(list).toHaveAttribute('aria-activedescendant', accessCodes.id);
    expect(searchField()).toHaveAttribute('aria-activedescendant', accessCodes.id);
    expect(scrolled.mock.contexts.at(-1)).toBe(accessCodes);

    await user.keyboard('{ArrowLeft}');
    const addEntry = option('show-add-mail-in-entry');
    expect(addEntry).toHaveAttribute('aria-selected', 'true');
    expect(list).toHaveAttribute('aria-activedescendant', addEntry.id);
    expect(scrolled.mock.contexts.at(-1)).toBe(addEntry);
  });

  it.each([
    ['{Control>}k{/Control}', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0'],
    ['{Meta>}k{/Meta}', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'],
  ])(
    'moves the cursor to the search field on %s, keeping the selection',
    async (keys, userAgent) => {
      vi.stubGlobal('navigator', { ...window.navigator, userAgent, maxTouchPoints: 0 });
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      showPage();
      const { user } = render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" />);
      await waitFor(() => expect(document.activeElement).toHaveAttribute('cmdk-list'));
      await user.keyboard('{ArrowDown}{ArrowRight}');
      expect(option('show-tool-access-codes')).toHaveAttribute('aria-selected', 'true');

      await user.keyboard(keys);

      expect(searchField()).toHaveFocus();
      expect(searchField()).toHaveValue('');
      expect(option('show-tool-access-codes')).toHaveAttribute('aria-selected', 'true');
    }
  );

  it('draws every key hint at the 14px caption size', () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" onShowShortcuts={vi.fn()} />);

    const hints = Array.from(screen.getByTestId('launcher').querySelectorAll('kbd'));
    // The footer's four hints and the Create new rows' shortcuts.
    expect(hints.length).toBeGreaterThan(4);
    for (const hint of hints) {
      expect(hint.className, hint.textContent ?? '').toContain('text-xs');
      expect(hint.className, hint.textContent ?? '').not.toContain('text-[10px]');
    }
  });
});

describe('the launcher search shortcut follows the platform (MYK9-2754 review)', () => {
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605';
  const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0';

  async function openBrowse(userAgent: string) {
    vi.stubGlobal('navigator', { ...window.navigator, userAgent, maxTouchPoints: 0 });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    showPage();
    const { user } = render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" />, {
      initialRoute: '/shows/show-1',
    });
    await waitFor(() => expect(document.activeElement).toHaveAttribute('cmdk-list'));
    return user;
  }
  const searchField = () => screen.getByPlaceholderText(/search dogs, people, shows/i);

  it('moves to the search field on Ctrl K on Windows, not on Command K', async () => {
    const user = await openBrowse(WINDOWS);

    await user.keyboard('{Meta>}k{/Meta}');
    expect(searchField()).not.toHaveFocus();

    await user.keyboard('{Control>}k{/Control}');
    expect(searchField()).toHaveFocus();
  });

  it('moves to the search field on Command K on a Mac, not on Ctrl K', async () => {
    const user = await openBrowse(MAC);

    await user.keyboard('{Control>}k{/Control}');
    expect(searchField()).not.toHaveFocus();

    await user.keyboard('{Meta>}k{/Meta}');
    expect(searchField()).toHaveFocus();
  });

  it('leaves Ctrl K, Ctrl N and Ctrl P to the Mac text field (no cmdk vim bindings)', async () => {
    const user = await openBrowse(MAC);
    await user.keyboard('{ArrowDown}{ArrowRight}');
    const selected = option('show-tool-access-codes');
    expect(selected).toHaveAttribute('aria-selected', 'true');
    searchField().focus();

    for (const key of ['k', 'n', 'p']) {
      const event = new KeyboardEvent('keydown', {
        key,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      searchField().dispatchEvent(event);
      expect(event.defaultPrevented, `Ctrl ${key}`).toBe(false);
      expect(selected, `Ctrl ${key}`).toHaveAttribute('aria-selected', 'true');
    }
  });
});

describe('the launcher while typing (MYK9-2754)', () => {
  it('collapses the columns into one list, actions ranked above records', () => {
    showPage();
    state.records = [record('show-9', 'Spring Trial'), record('show-8', 'Trial by Fire')];
    render(<CommandPalette open onOpenChange={vi.fn()} mode="browse" />);

    fireEvent.change(screen.getByPlaceholderText(/search dogs, people, shows/i), {
      target: { value: 'trial' },
    });

    expect(screen.queryByTestId('launcher-columns')).toBeNull();
    expect(screen.queryByText('Show day')).toBeNull();
    // cmdk's matching also finds Add entry, whose aliases hold t-r-i-a-l in order; it ranks lower.
    expect(launcherRowLabels(screen.getByTestId('launcher-results'))).toEqual([
      'Add trial',
      'Add entry',
      'Trial by Fire',
      'Spring Trial',
    ]);
  });

  it('keeps a greyed action greyed, with its reason, when it matches', () => {
    showPage({ canOperateShow: false });
    render(<CommandPalette open onOpenChange={vi.fn()} mode="search" />);

    fireEvent.change(screen.getByPlaceholderText(/search dogs, people, shows/i), {
      target: { value: 'mail-in' },
    });

    const row = option('show-add-mail-in-entry');
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).toHaveTextContent('Trial secretary access only');
  });
});
