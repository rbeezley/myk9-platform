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

const state = vi.hoisted(() => ({
  actions: [] as unknown[],
  records: [] as unknown[],
  showName: undefined as string | undefined,
  showDates: undefined as string | undefined,
}));

// Entry results have their own test (launcher/__tests__/useLauncherEntryRows.test.tsx).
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
      showName: state.showName,
      showDates: state.showDates,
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
  state.showName = undefined;
  state.showDates = undefined;
  Element.prototype.scrollIntoView = vi.fn();
});

const option = (testId: string) => screen.getByTestId(`launcher-action-${testId}`);
const searchInput = () => screen.getByPlaceholderText(/search dogs, people, shows/i);
const launcherList = () => document.querySelector('[cmdk-list]') as HTMLElement;

/** The launcher opens with the cursor in its search field (MYK9-2764); move it to the list. */
async function focusList() {
  await waitFor(() => expect(searchInput()).toHaveFocus());
  launcherList().focus();
}

describe('the launcher browse view (MYK9-2754)', () => {
  it("lays a show page's groups out in three columns, with Close the show and Create new apart", () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    const columns = screen.getByTestId('launcher-columns');
    expect(columns).toHaveAttribute('data-columns', '3');
    // Six groups share the three columns whole and in order.
    const headings = Array.from(columns.querySelectorAll('[cmdk-group-heading]')).map(
      heading => heading.textContent
    );
    expect(headings).toEqual([
      'Entries and payments',
      'Show day',
      'Messages',
      'Show setup',
      'Printing and reports',
      'Logistics',
    ]);
    expect(within(columns).getByText('Edit show details')).toBeInTheDocument();
    // Close the show is its own block under the columns, never a row among the routine tools.
    const close = screen.getByTestId('header-action-group-tools-close');
    expect(columns).not.toContainElement(close);
    expect(launcherRowLabels(close)).toEqual(['Close the show']);
    // Add entry, Add trial and Add classes stay in the show's own groups, not Create new.
    const create = screen.getByTestId('header-action-group-create');
    expect(columns).not.toContainElement(create);
    expect(launcherRowLabels(create)).toEqual(['Add show', 'Add dog', 'Add person', 'Add club']);
  });

  it('names the show on the sheet, so a secretary with two shows knows which one', () => {
    showPage();
    state.showName = 'Fall Scent Weekend';
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(screen.getByTestId('launcher-show-name')).toHaveTextContent('Fall Scent Weekend');
  });

  it('names the show dates beside the name (MYK9-3056)', () => {
    showPage();
    state.showName = 'Fall Scent Weekend';
    state.showDates = 'May 15-17, 2027';
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    const heading = screen.getByTestId('launcher-show-name');
    expect(within(heading).getByText('Fall Scent Weekend')).toBeInTheDocument();
    expect(within(heading).getByText('May 15-17, 2027')).not.toHaveClass('truncate');
  });

  it('gives a page with one short group a single column', () => {
    // useCurrentActions binds each command item's callback; the stub does it here.
    state.actions = resolveActions(
      { kind: 'global' },
      { ...SECRETARY, canCreateShows: false, pageObject: { kind: 'dog' } }
    ).map(action => (action.command ? { ...action, run: vi.fn() } : action));
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(screen.getByTestId('launcher-columns')).toHaveAttribute('data-columns', '1');
    expect(screen.getByTestId('launcher').className).toContain('sm:max-w-md');
  });

  it('draws each action with its own icon, not one generic arrow', () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(option('show-add-mail-in-entry').querySelector('svg.lucide-ticket')).not.toBeNull();
    expect(option('show-tool-access-codes').querySelector('svg.lucide-key-round')).not.toBeNull();
    expect(option('show-settings').querySelector('svg.lucide-pencil')).not.toBeNull();
  });

  it('gives the rows that need telling apart their second line', () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(option('show-tool-access-codes')).toHaveTextContent('Judge and ringside entry codes');
    expect(option('show-select-classes')).toHaveTextContent('Change several classes at once');
    expect(option('show-settings')).toHaveTextContent('Dates, venue, policies, and premium');
    expect(option('show-add-mail-in-entry')).toHaveTextContent(
      'Mail-in, phone or walk-up, new dogs too'
    );
    expect(option('show-tool-late-entry')).toHaveTextContent('After entries have closed');
  });

  it('ends a row with its registry badge', () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} />);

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
        <CommandPalette open onOpenChange={onOpenChange} />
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

  it("opens with the cursor in the search field and the page's actions listed (MYK9-2764)", async () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    await waitFor(() => expect(searchInput()).toHaveFocus());
    expect(screen.getByTestId('launcher-columns')).toBeInTheDocument();
    expect(option('show-add-mail-in-entry')).toHaveAttribute('aria-selected', 'true');
  });

  it('moves across columns with Left and Right, and Enter chooses the selected row', async () => {
    showPage();
    const onOpenChange = vi.fn();
    const { user } = render(
      <>
        <CommandPalette open onOpenChange={onOpenChange} />
        <Probe />
      </>,
      { initialRoute: '/shows/show-1' }
    );
    // From the search field, where the launcher opens: the arrows still move the selection.
    await waitFor(() => expect(searchInput()).toHaveFocus());
    expect(option('show-add-mail-in-entry')).toHaveAttribute('aria-selected', 'true');
    const columns = Array.from(screen.getByTestId('launcher-columns').children) as HTMLElement[];
    const rowsOf = (column: HTMLElement) => within(column).getAllByRole('option');

    // Down moves within the column; Right keeps the row position, in the next column; Left goes
    // back to the same position; Up returns to the first row.
    await user.keyboard('{ArrowDown}');
    expect(rowsOf(columns[0]!)[1]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowRight}');
    expect(rowsOf(columns[1]!)[1]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowLeft}');
    expect(rowsOf(columns[0]!)[1]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowUp}');
    expect(option('show-add-mail-in-entry')).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.getByTestId('probe')).toHaveTextContent('/secretary/register/show-1')
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('starts a search when the viewer types with the cursor on the list', async () => {
    showPage();
    const { user } = render(<CommandPalette open onOpenChange={vi.fn()} />);
    await focusList();

    await user.keyboard('vol');

    const input = screen.getByPlaceholderText(/search dogs, people, shows/i);
    expect(input).toHaveValue('vol');
    expect(input).toHaveFocus();
    // The label match leads; rows that only hold v-o-l in their words follow it.
    expect(launcherRowLabels(screen.getByTestId('launcher-results'))[0]).toBe('Volunteers');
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
          <CommandPalette open onOpenChange={onOpenChange} />
          <Probe />
        </>,
        { initialRoute: '/shows/show-1' }
      );
      await focusList();
      expect(option('show-add-mail-in-entry')).toHaveAttribute('aria-selected', 'true');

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
          <CommandPalette open onOpenChange={onOpenChange} onShowShortcuts={onShowShortcuts} />
          <Probe />
        </>,
        { initialRoute: '/shows/show-1' }
      );
      await focusList();

      screen.getByRole('button', { name: /all shortcuts/i }).focus();
      await user.keyboard(key);

      expect(onShowShortcuts).toHaveBeenCalledTimes(1);
      expect(searchField()).toHaveValue('');
      expect(screen.getByTestId('probe')).toHaveTextContent(/^\/shows\/show-1$/);
    }
  );

  it('points aria-activedescendant at the row Left and Right select, and scrolls it into view', async () => {
    showPage();
    const { user } = render(<CommandPalette open onOpenChange={vi.fn()} />);
    await focusList();
    const list = launcherList();
    const scrolled = vi.mocked(Element.prototype.scrollIntoView);

    const second = within(
      Array.from(screen.getByTestId('launcher-columns').children)[1] as HTMLElement
    ).getAllByRole('option')[0]!;
    await user.keyboard('{ArrowRight}');
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(list).toHaveAttribute('aria-activedescendant', second.id);
    expect(searchField()).toHaveAttribute('aria-activedescendant', second.id);
    expect(scrolled.mock.contexts.at(-1)).toBe(second);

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
      const { user } = render(<CommandPalette open onOpenChange={vi.fn()} />);
      await focusList();
      await user.keyboard('{ArrowDown}{ArrowRight}');
      const selectedRow = () => document.querySelector('[cmdk-item][aria-selected="true"]');
      const before = selectedRow();
      expect(before).not.toBeNull();

      await user.keyboard(keys);

      expect(searchField()).toHaveFocus();
      expect(searchField()).toHaveValue('');
      expect(selectedRow()).toBe(before);
    }
  );

  it('draws every key hint at the 14px caption size', () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} onShowShortcuts={vi.fn()} />);

    const hints = Array.from(screen.getByTestId('launcher').querySelectorAll('kbd'));
    // The footer's four hints; the rows carry none (MYK9-3119).
    expect(hints).toHaveLength(4);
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
    const { user } = render(<CommandPalette open onOpenChange={vi.fn()} />, {
      initialRoute: '/shows/show-1',
    });
    await focusList();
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
    const selected = document.querySelector('[cmdk-item][aria-selected="true"]') as HTMLElement;
    expect(selected).not.toBeNull();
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

/** The typed results as [heading, row labels] pairs, in the order they are drawn. */
function resultGroups(): [string, string[]][] {
  const results = screen.getByTestId('launcher-results');
  return Array.from(results.querySelectorAll<HTMLElement>('[cmdk-group]')).map(group => [
    group.querySelector('[cmdk-group-heading]')?.textContent?.trim() ?? '',
    launcherRowLabels(group),
  ]);
}

function typeQuery(value: string) {
  fireEvent.change(searchInput(), { target: { value } });
}

describe('the launcher while typing (MYK9-2754, MYK9-2764)', () => {
  it('collapses the columns into one ranked list that keeps its headings', () => {
    showPage();
    state.records = [record('show-9', 'Spring Trial'), record('show-8', 'Trial by Fire')];
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    typeQuery('trial');

    expect(screen.queryByTestId('launcher-columns')).toBeNull();
    // A label that starts with the query ranks first, under its own heading. The rest follow in
    // rank order, actions before records, so the records heading appears again. cmdk's matching
    // also finds Add entry, whose aliases hold t-r-i-a-l in order; it ranks below Add trial.
    const groups = resultGroups();
    expect(groups[0]).toEqual(['Dogs, people, shows and clubs', ['Trial by Fire']]);
    const setup = groups.find(([heading]) => heading === 'Show setup');
    expect(setup?.[1][0]).toBe('Add trial');
    expect(groups.at(-1)).toEqual(['Dogs, people, shows and clubs', ['Spring Trial']]);
  });

  it('tells a show action from a global one by its heading', () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    typeQuery('show');

    const groups = resultGroups();
    const headingOf = (label: string) => groups.find(([, rows]) => rows.includes(label))?.[0];
    expect(headingOf('Close the show')).toBe('End of show');
    expect(headingOf('Add show')).toBe('Create new');
    expect(headingOf('Shows')).toBe('Go to');
  });

  it('ranks first-word prefix matches first: "s" leads with every label that starts with s, Shows among them', () => {
    showPage({
      showTools: [
        ...TOOLS,
        { id: 'self-checkin', group: 'show-day', title: 'Self check-in', href: '/self' },
      ],
    });
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    typeQuery('s');

    // The drawn order, every heading included: every label starting with "s" comes before every
    // label that merely holds one, and the first three are the three the issue names.
    const drawn = resultGroups().flatMap(([, rows]) => rows);
    const firstLoose = drawn.findIndex(label => !/^s/i.test(label));
    expect(firstLoose).toBeGreaterThan(0);
    expect(drawn.slice(firstLoose).some(label => /^s/i.test(label))).toBe(false);
    expect(drawn.slice(0, firstLoose)).toEqual(
      expect.arrayContaining(['Select classes', 'Self check-in', 'Shows'])
    );
    // A show row still sits under the show's heading in the loose band.
    const groups = resultGroups();
    expect(groups.find(([, rows]) => rows.includes('Close the show'))?.[0]).toBe('End of show');
  });

  it('keeps a greyed action greyed, with its reason, when it matches', () => {
    showPage({ canOperateShow: false });
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    fireEvent.change(screen.getByPlaceholderText(/search dogs, people, shows/i), {
      target: { value: 'mail-in' },
    });

    const row = option('show-add-mail-in-entry');
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).toHaveTextContent('Trial secretary access only');
  });
});

describe('the launcher sheet on a phone (MYK9-3055)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      (query: string): MediaQueryList =>
        ({
          matches: query.includes('max-width: 639px'),
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          onchange: null,
          dispatchEvent: () => false,
        }) as MediaQueryList
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
  });

  it('folds the six show groups, opening the first, with Close the show and the show name in reach', async () => {
    showPage();
    state.showName = 'Fall Scent Weekend';
    const { user } = render(<CommandPalette open onOpenChange={vi.fn()} />);

    const headings = [
      'Entries and payments',
      'Show day',
      'Messages',
      'Show setup',
      'Printing and reports',
      'Logistics',
    ];
    const buttons = headings.map(name => screen.getByRole('button', { name }));
    expect(buttons.map(button => button.getAttribute('aria-expanded'))).toEqual([
      'true',
      'false',
      'false',
      'false',
      'false',
      'false',
    ]);
    // A folded group renders no rows, so the arrow keys never land on a hidden one.
    expect(screen.getByTestId('launcher-action-show-add-mail-in-entry')).toBeInTheDocument();
    expect(screen.queryByTestId('launcher-action-show-tool-access-codes')).toBeNull();
    // Each heading is a touch target of at least 44px.
    for (const button of buttons) expect(button).toHaveClass('min-h-11');

    await user.click(screen.getByRole('button', { name: 'Show day' }));
    expect(screen.getByRole('button', { name: 'Show day' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByTestId('launcher-action-show-tool-access-codes')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show day' }));
    expect(screen.queryByTestId('launcher-action-show-tool-access-codes')).toBeNull();

    // The name sits above the scrolling list, so no row shows through it (MYK9-3120); the Close
    // block stays in reach: it is sticky.
    expect(
      screen.getByTestId('launcher-show-name').compareDocumentPosition(screen.getByRole('listbox'))
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const close = screen.getByTestId('header-action-group-tools-close');
    expect(close.className).toContain('max-sm:sticky');
    expect(launcherRowLabels(close)).toEqual(['Close the show']);
  });

  it('folds and opens a group from the keyboard without choosing a row, and names the group', async () => {
    showPage();
    const onOpenChange = vi.fn();
    const { user } = render(<CommandPalette open onOpenChange={onOpenChange} />);

    // The launcher puts the cursor in the search field as it opens: let that settle first, or it
    // takes the focus back from the button under a slow run.
    await waitFor(() => expect(searchInput()).toHaveFocus());
    const button = screen.getByRole('button', { name: 'Show day' });
    button.focus();
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'true'));
    await user.keyboard(' ');
    await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'false'));
    // Enter and Space belong to the fold button, not to the highlighted row behind it.
    expect(onOpenChange).not.toHaveBeenCalled();

    await user.click(button);
    expect(screen.getByRole('group', { name: 'Show day' })).toBeInTheDocument();
  });

  it('keeps a group the user chose open when the list updates', async () => {
    showPage();
    const { user, rerender } = render(<CommandPalette open onOpenChange={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Show day' }));

    showPage();
    rerender(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Show day' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Messages' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('keeps typed search results unfolded', () => {
    showPage();
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    typeQuery('access');

    expect(screen.queryByRole('button', { name: 'Show day' })).toBeNull();
    expect(launcherRowLabels(screen.getByTestId('launcher-results')).includes('Access codes')).toBe(
      true
    );
  });
});
