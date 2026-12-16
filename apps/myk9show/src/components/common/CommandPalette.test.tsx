import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import { CommandPalette } from './CommandPalette';
import { PERMISSIONS, UserRole } from '@/types/auth-types';
import { PERMISSIONS as RBAC_PERMISSIONS } from '@/services/auth/rbacService';
import { useAuthContext } from '@/hooks/useAuthContext';
import {
  registerCommandMenuContext,
  useCommandMenuContextStore,
} from '@/features/command-menu/commandMenuContextStore';
import type { CommandMenuContext } from '@/features/command-menu/commandMenuTypes';
import { getShortcutKeysForCommand } from '@/components/layout/appShortcuts';
import { resolveActions, type AppAction } from '@/features/actions/actionRegistry';

const currentActions = vi.hoisted(() => ({
  value: { route: { kind: 'global' }, actions: [] } as { route: unknown; actions: unknown[] },
}));

// Entry results have their own test (launcher/__tests__/useLauncherEntryRows.test.tsx).
const entryStatus = vi.hoisted(() => ({
  value: 'idle' as 'idle' | 'incomplete' | 'ready',
}));
vi.mock('@/components/common/launcher/useLauncherEntryRows', () => ({
  ENTRY_ROW_PREFIX: 'launcher-entry-',
  useLauncherEntryRows: () => ({ rows: [], status: entryStatus.value }),
}));

vi.mock('@/features/actions/useCurrentActions', async importOriginal => {
  // The registry -> palette contract has its own test
  // (features/command-menu/__tests__/commandMenuRegistryActions.test.tsx).
  // Stubbed here so this file's per-test useAuthContext mocks do not each have
  // to carry the show-management RBAC the registry reads. A test that needs
  // show actions sets `currentActions.value` from the real `resolveActions`.
  //
  // The Create group is appended from the REAL registry and the REAL gates, under the
  // viewer `mockAuth` set, because the palette's create commands now come from it.
  const actual = await importOriginal<typeof import('@/features/actions/useCurrentActions')>();
  const { resolveCreateGates } = await vi.importActual<
    typeof import('@/features/actions/createGates')
  >('@/features/actions/createGates');
  const { groupActions } = await vi.importActual<typeof import('@/features/actions/actionGroups')>(
    '@/features/actions/actionGroups'
  );
  const registry = await vi.importActual<typeof import('@/features/actions/actionRegistry')>(
    '@/features/actions/actionRegistry'
  );
  const auth = await import('@/hooks/useAuthContext');
  return {
    ...actual,
    useCurrentActions: () => {
      const gates = resolveCreateGates(auth.useAuthContext());
      const creates = registry
        .resolveActions(
          { kind: 'global' },
          { canManageShow: false, canOperateShow: false, ...gates }
        )
        .filter(action => action.group === 'create');
      const actions = [...(currentActions.value.actions as AppAction[]), ...creates];
      return {
        ...currentActions.value,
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
      };
    },
  };
});

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: vi.fn(),
}));

type MockDog = { id: string; name: string | null; callName?: string; registrations?: unknown[] };
let mockDogs: MockDog[] = [];

vi.mock('@/store/dogStore', () => ({
  // The deprecated store stays empty in production, even on the Dogs page.
  useDogStore: (selector: (state: { dogs: MockDog[] }) => unknown) => selector({ dogs: [] }),
}));

vi.mock('@/hooks/queries/useDogsDatabase', () => ({
  useDogsQuery: () => ({
    data: mockDogs.map(dog => ({ ...dog, call_name: dog.callName })),
    isLoading: false,
    error: null,
  }),
}));

vi.mock('@/store/userStore', () => ({
  useUserStore: (
    selector: (state: {
      people: Array<{ id: string; firstName: string; lastName: string }>;
    }) => unknown
  ) => selector({ people: [{ id: 'person-1', firstName: 'Alice', lastName: 'Handler' }] }),
}));

vi.mock('@/store/showStore', () => ({
  useShowStore: (
    selector: (state: {
      shows: Array<{ id: string; name: string; location: string; organization: string }>;
    }) => unknown
  ) =>
    selector({
      shows: [
        {
          id: 'show-1',
          name: 'Spring Trial',
          location: 'Denver',
          organization: 'AKC',
        },
      ],
    }),
}));

vi.mock('@/store/clubStore', () => ({
  useClubStore: (selector: (state: { clubs: unknown[] }) => unknown) =>
    selector({
      clubs: ['Heartland Scent Club', 'E2E Club 174'].map((name, i) => ({
        id: `club-${i}`,
        name,
        email: '',
        phone: '',
        description: '',
        logo: '',
        coverImage: '',
        accentColor: '',
        upcomingShows: [],
        pastShows: [],
        address: { street: '', city: 'Austin', state: 'TX', zipCode: '', country: 'US' },
      })),
    }),
}));

function mockAuth(roles: UserRole[], permissions: string[] = []) {
  vi.mocked(useAuthContext).mockReturnValue({
    user: { id: 'viewer', is_anonymous: false },
    loading: false,
    userWithRoles: { roles },
    hasRole: (role: UserRole) => roles.includes(role),
    hasPermission: (permission: string) => permissions.includes(permission),
  } as ReturnType<typeof useAuthContext>);
}

function registerEntryManagementContext(overrides: Partial<CommandMenuContext> = {}): () => void {
  return registerCommandMenuContext({
    surface: 'entry-management',
    showId: 'show-1',
    ...overrides,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockDogs = [];
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  // Reset the real zustand context store between tests.
  useCommandMenuContextStore.setState({ context: null, token: 0 });
  currentActions.value = { route: { kind: 'global' }, actions: [] };
});

describe('CommandPalette show-action aliases (MYK9-672)', () => {
  function renderOnShowPage() {
    mockAuth([UserRole.SECRETARY]);
    currentActions.value = {
      route: { kind: 'show', showId: 'show-1', shellMounted: true },
      actions: resolveActions(
        { kind: 'show', showId: 'show-1', shellMounted: true },
        {
          canManageShow: true,
          canOperateShow: true,
          canCreateShows: true,
          canCreateDogs: true,
          canCreatePeople: true,
          canCreateClubs: true,
        }
      ),
    };
    render(<CommandPalette open onOpenChange={vi.fn()} />);
  }

  it.each(['mail', 'paper', 'phone', 'walk-up', 'on behalf'])(
    'typing "%s" finds the single Add entry action',
    term => {
      renderOnShowPage();
      fireEvent.change(screen.getByPlaceholderText(/search dogs, people, shows/i), {
        target: { value: term },
      });

      expect(screen.getByRole('option', { name: /^add entry(?! for my dog)/i })).toBeVisible();
    }
  );

  it('keeps the visible label free of the aliases', () => {
    renderOnShowPage();

    const option = screen.getByRole('option', { name: /^add entry(?! for my dog)/i });
    // The label stays plain; the second line (MYK9-3120) says what the row is for.
    const label = option.querySelector('[data-slot="launcher-row-label"]');
    expect(label).toHaveTextContent(/^Add entry$/);
  });
});

/** Type into the launcher's search field. */
function type(term: string) {
  fireEvent.change(screen.getByPlaceholderText(/search dogs, people, shows/i), {
    target: { value: term },
  });
}

describe('CommandPalette stacking', () => {
  it('sits above the fixed install banner (z-60) so its search box and close button are clear', () => {
    mockAuth([UserRole.SECRETARY], [PERMISSIONS.SHOW_CREATE]);

    render(<CommandPalette open onOpenChange={vi.fn()} />);

    const panel = screen.getByTestId('launcher');
    expect(panel).toHaveClass('z-[70]');
    expect(panel).not.toHaveClass('z-50');
    // The backdrop must also clear the banner, or the banner paints undimmed over the scrim.
    expect(document.body.querySelector('.z-\\[65\\]')).not.toBeNull();
  });
});

describe('CommandPalette role scoping', () => {
  it('excludes people and user-management commands for exhibitor-only sessions', () => {
    // An exhibitor holds dog:create (DEFAULT_ROLE_PERMISSIONS), so Add dog stays.
    mockAuth([UserRole.EXHIBITOR], [PERMISSIONS.DOG_CREATE]);

    render(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(screen.queryByText('Add person')).not.toBeInTheDocument();
    expect(screen.getByText('Add dog')).toBeInTheDocument();
    type('people');
    expect(screen.queryByText('People')).not.toBeInTheDocument();
    type('alice');
    expect(screen.queryByText('Alice Handler')).not.toBeInTheDocument();
  });

  it('keeps staff-authorized people and creation commands available', () => {
    mockAuth([UserRole.SECRETARY], [RBAC_PERMISSIONS.PEOPLE_CREATE, PERMISSIONS.SHOW_CREATE]);

    render(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(screen.getByText('Add person')).toBeInTheDocument();
    expect(screen.getByText('Add show')).toBeInTheDocument();
    type('people');
    expect(screen.getByText('People')).toBeInTheDocument();
    type('alice');
    expect(screen.getByText('Alice Handler')).toBeInTheDocument();
  });

  it('treats mixed exhibitor and staff sessions as staff when permissions allow it', () => {
    mockAuth([UserRole.EXHIBITOR, UserRole.SECRETARY], [RBAC_PERMISSIONS.PEOPLE_CREATE]);

    render(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(screen.getByText('Add person')).toBeInTheDocument();
    type('people');
    expect(screen.getByText('People')).toBeInTheDocument();
  });
});

describe('CommandPalette contextual commands', () => {
  it('offers no Entry Forms lists when no context is registered', () => {
    mockAuth([UserRole.SECRETARY]);

    render(<CommandPalette open onOpenChange={vi.fn()} />);
    type('Open Entry Forms');

    expect(screen.queryByText(/Open Entry Forms/)).not.toBeInTheDocument();
  });

  it("finds a registered page's filtered lists by typing, never before (MYK9-2754)", () => {
    mockAuth([UserRole.SECRETARY]);
    registerEntryManagementContext();

    render(<CommandPalette open onOpenChange={vi.fn()} />);
    expect(screen.queryByText(/Open Entry Forms/)).not.toBeInTheDocument();

    type('Open Entry Forms');
    expect(screen.getByText('Open Entry Forms — needs review')).toBeInTheDocument();
    expect(screen.getByText('Open Entry Forms — payment due')).toBeInTheDocument();
    expect(screen.getByText('Open Entry Forms — needs check-in')).toBeInTheDocument();
    // MYK9-630: the unfiltered "all entries" preset was replaced by the action registry's own
    // item, so the launcher has one row for that destination.
    expect(screen.queryByText('Open Entry Forms — all entries')).not.toBeInTheDocument();
  });

  it('finds a filtered list by words in order, with text between them', () => {
    mockAuth([UserRole.SECRETARY]);
    registerEntryManagementContext();

    render(<CommandPalette open onOpenChange={vi.fn()} />);
    type('entry payment');

    expect(screen.getByText('Open Entry Forms — payment due')).toBeInTheDocument();
  });

  it('offers no Class Management command: the page is now Setup → Classes', () => {
    mockAuth([UserRole.SECRETARY]);
    registerEntryManagementContext({ trialId: 'trial-1' });

    render(<CommandPalette open onOpenChange={vi.fn()} />);
    type('class');

    expect(screen.queryByText(/Open Class Management/)).not.toBeInTheDocument();
  });
});

describe('CommandPalette Entry Management context', () => {
  it('does not add Entry Management mutations', () => {
    mockAuth([UserRole.SECRETARY], [RBAC_PERMISSIONS.PEOPLE_CREATE, PERMISSIONS.SHOW_CREATE]);
    registerEntryManagementContext();

    render(<CommandPalette open onOpenChange={vi.fn()} />);

    for (const title of ['Add person', 'Add show', 'Add club']) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    for (const forbidden of [
      'Check in',
      'Approve',
      'Reject',
      'Move to waitlist',
      'Withdraw',
      'Make free',
    ]) {
      expect(screen.queryByText(forbidden)).not.toBeInTheDocument();
    }
  });
});

function CurrentPath() {
  return <output>{useLocation().pathname}</output>;
}

describe('CommandPalette dog search', () => {
  it('finds a current roster dog by call name and opens its profile', () => {
    mockAuth([UserRole.SECRETARY]);
    // Modern dog records have a call_name and no legacy name.
    mockDogs = [{ id: 'coco-id', name: null, callName: 'COCO', registrations: [] }];
    const onOpenChange = vi.fn();
    render(
      <>
        <CommandPalette open onOpenChange={onOpenChange} />
        <CurrentPath />
      </>
    );

    type('coco');

    fireEvent.click(screen.getByText('COCO'));
    expect(screen.getByText('/dogs/coco-id')).toBeInTheDocument();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('CommandPalette entry lookup state (MYK9-2890)', () => {
  afterEach(() => {
    entryStatus.value = 'idle';
  });

  it('says entries could not be searched yet instead of "No results found"', () => {
    mockAuth([UserRole.SECRETARY]);
    entryStatus.value = 'incomplete';
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    type('zzzzqq');

    const note =
      'Entries in this show could not be searched yet. They may still be loading, or you may be offline.';
    expect(screen.getByTestId('launcher-entries-status')).toHaveTextContent(note);
    expect(screen.getByText(note, { selector: '[aria-hidden]' })).toBeInTheDocument();
    expect(screen.queryByText('No results found.')).not.toBeInTheDocument();
  });

  it('shows the note beside other matching rows too', () => {
    mockAuth([UserRole.SECRETARY]);
    mockDogs = [{ id: 'coco-id', name: null, callName: 'COCO', registrations: [] }];
    entryStatus.value = 'incomplete';
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    type('coco');

    expect(screen.getByText('COCO')).toBeInTheDocument();
    expect(screen.getByTestId('launcher-entries-note')).toBeInTheDocument();
    expect(screen.getByTestId('launcher-entries-status')).not.toBeEmptyDOMElement();
  });

  it('still says "No results found" once the entries have loaded', () => {
    mockAuth([UserRole.SECRETARY]);
    entryStatus.value = 'ready';
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    type('zzzzqq');

    expect(screen.getByText('No results found.')).toBeInTheDocument();
  });
});

describe('CommandPalette other record searches', () => {
  it.each([
    ['ALICE', 'Alice Handler', '/people/person-1'],
    ['handler', 'Alice Handler', '/people/person-1'],
    ['alice handler', 'Alice Handler', '/people/person-1'],
    ['spring', 'Spring Trial', '/shows/show-1'],
    ['DENVER', 'Spring Trial', '/shows/show-1'],
    ['akc', 'Spring Trial', '/shows/show-1'],
    ['HEARTLAND', 'Heartland Scent Club', '/clubs/club-0'],
  ])('searching %s opens %s at %s', (term, label, path) => {
    mockAuth([UserRole.SECRETARY]);
    const onOpenChange = vi.fn();
    render(
      <>
        <CommandPalette open onOpenChange={onOpenChange} />
        <CurrentPath />
      </>
    );
    type(term);
    fireEvent.click(screen.getByText(label));
    expect(screen.getByText(path)).toBeInTheDocument();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it.each([UserRole.EXHIBITOR, UserRole.SECRETARY, UserRole.SITE_ADMIN])(
    'preserves directory visibility for %s',
    role => {
      mockAuth([role]);
      render(<CommandPalette open onOpenChange={vi.fn()} />);
      type('E2E Club');
      expect(Boolean(screen.queryByText('E2E Club 174'))).toBe(role === UserRole.SITE_ADMIN);
    }
  );

  it('does not expose cached club records to a passcode session', () => {
    mockAuth([UserRole.SECRETARY]);
    vi.mocked(useAuthContext).mockReturnValue({
      ...useAuthContext(),
      user: { id: 'passcode', is_anonymous: true },
    } as ReturnType<typeof useAuthContext>);
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    type('Heartland');
    expect(screen.queryByText('Heartland Scent Club')).not.toBeInTheDocument();
  });
});

describe('CommandPalette before typing (owner, 2026-12-03)', () => {
  it('lists no records, no places and no recent searches: it opens on the page actions', () => {
    mockAuth([UserRole.SECRETARY], [PERMISSIONS.DOG_CREATE]);
    mockDogs = [{ id: 'dog-1', name: 'Rover', registrations: [] }];

    render(<CommandPalette open onOpenChange={vi.fn()} />);

    // Positive control: the Create new group is there.
    expect(screen.getByText('Add dog')).toBeInTheDocument();
    for (const absent of ['Rover', 'Spring Trial', 'Dogs', 'Shows', 'Clubs', 'People', 'Home']) {
      expect(screen.queryByText(absent), absent).not.toBeInTheDocument();
    }
    expect(screen.queryByText(/recent searches/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Navigation')).not.toBeInTheDocument();
    expect(screen.queryByText('Go to')).not.toBeInTheDocument();
  });

  it('heads the bottom group "Create new"', () => {
    mockAuth([UserRole.SECRETARY], [PERMISSIONS.DOG_CREATE]);
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    expect(
      within(screen.getByTestId('header-action-group-create')).getByText('Create new')
    ).toBeInTheDocument();
  });
});

describe('CommandPalette bounded results', () => {
  it('caps data results at MAX_DATA_RESULTS', () => {
    mockAuth([UserRole.EXHIBITOR]);
    mockDogs = Array.from({ length: 10 }, (_, i) => ({
      id: `dog-${i}`,
      name: `Rover ${i}`,
      registrations: [],
    }));

    render(<CommandPalette open onOpenChange={vi.fn()} />);
    type('Rover');

    const rendered = screen.getAllByText(/^Rover \d+$/);
    expect(rendered).toHaveLength(5);
  });
});

describe('CommandPalette shortcut badges (task 3.1)', () => {
  it('every palette command with a shortcut badge resolves to a real, registered shortcut', () => {
    // Guards against provenance drift: every id the launcher looks a shortcut up by must exist
    // in the canonical appShortcuts.ts table, and the check-in mutation (no shortcut) must not.
    const paletteCommandIds = [
      'nav-dogs',
      'nav-people',
      'nav-shows',
      'nav-clubs',
      'add-dog',
      'add-person',
      'add-show',
    ];

    for (const commandId of paletteCommandIds) {
      expect(getShortcutKeysForCommand(commandId)).toBeDefined();
    }
    expect(getShortcutKeysForCommand('check-in')).toBeUndefined();
  });

  it('draws no key badges on the rows, browsing or searching (MYK9-3119)', () => {
    mockAuth([UserRole.SECRETARY], [RBAC_PERMISSIONS.PEOPLE_CREATE, PERMISSIONS.SHOW_CREATE]);

    render(<CommandPalette open onOpenChange={vi.fn()} />);

    // Only the footer's hints are keycaps; chord shortcuts live in "All shortcuts".
    const footerHints = screen.getByTestId('launcher').querySelectorAll('kbd').length;
    const addPerson = screen.getByTestId('launcher-action-create-person');
    expect(addPerson.querySelector('kbd')).toBeNull();
    type('dogs');
    expect(screen.getByTestId('launcher').querySelectorAll('kbd')).toHaveLength(footerHints);
    for (const row of screen.getAllByRole('option')) expect(row.querySelector('kbd')).toBeNull();
  });
});

describe('CommandPalette keyboard and selection behavior (task 3.2)', () => {
  it('closes on Escape when nothing is typed', async () => {
    mockAuth([UserRole.EXHIBITOR]);
    const onOpenChange = vi.fn();

    const { user } = render(<CommandPalette open onOpenChange={onOpenChange} />);

    await user.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
  });

  it('clears a typed query on the first Escape and closes on the second (MYK9-2754)', async () => {
    mockAuth([UserRole.EXHIBITOR]);
    const onOpenChange = vi.fn();

    const { user } = render(<CommandPalette open onOpenChange={onOpenChange} />);
    const input = screen.getByPlaceholderText(/search dogs, people, shows/i);
    await user.click(input);
    await user.keyboard('rov');
    expect(input).toHaveValue('rov');

    await user.keyboard('{Escape}');
    expect(input).toHaveValue('');
    expect(onOpenChange).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
  });

  it('closes from the × beside the search field, with a query or without', async () => {
    mockAuth([UserRole.EXHIBITOR]);
    const onOpenChange = vi.fn();

    const { user } = render(<CommandPalette open onOpenChange={onOpenChange} />);
    type('rov');
    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
  });

  it('navigating to a place found by typing closes the palette', () => {
    mockAuth([UserRole.EXHIBITOR]);
    const onOpenChange = vi.fn();

    render(<CommandPalette open onOpenChange={onOpenChange} />);
    type('dogs');

    fireEvent.click(screen.getByText('Dogs'));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('selecting a data result (a dog) closes the palette', () => {
    mockAuth([UserRole.EXHIBITOR]);
    mockDogs = [{ id: 'dog-1', name: 'Rover', registrations: [] }];
    const onOpenChange = vi.fn();

    render(<CommandPalette open onOpenChange={onOpenChange} />);
    type('rover');

    fireEvent.click(screen.getByText('Rover'));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('CommandPalette shortcuts-help footer (task 3.1/3.2)', () => {
  it('clicking the "All shortcuts" footer button closes the palette and opens the overlay', () => {
    mockAuth([UserRole.EXHIBITOR]);
    const onOpenChange = vi.fn();
    const onShowShortcuts = vi.fn();

    render(<CommandPalette open onOpenChange={onOpenChange} onShowShortcuts={onShowShortcuts} />);

    fireEvent.click(screen.getByRole('button', { name: /all shortcuts/i }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onShowShortcuts).toHaveBeenCalledTimes(1);
  });

  it('hides the footer hint entirely when no onShowShortcuts handler is provided', () => {
    mockAuth([UserRole.EXHIBITOR]);

    render(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(screen.queryByText('All shortcuts')).not.toBeInTheDocument();
  });

  it('typing "?" into the palette search input does not trigger the shortcuts handler', async () => {
    mockAuth([UserRole.EXHIBITOR]);
    const onShowShortcuts = vi.fn();

    const { user } = render(
      <CommandPalette open onOpenChange={vi.fn()} onShowShortcuts={onShowShortcuts} />
    );

    const input = screen.getByPlaceholderText(/search dogs, people, shows/i);
    input.focus();
    await user.keyboard('?');

    expect(onShowShortcuts).not.toHaveBeenCalled();
    expect((input as HTMLInputElement).value).toBe('?');
  });
});

describe('CommandPalette permission suppression role matrix (task 3.2)', () => {
  it('exhibitor: no People place, no people data, no Add person action', () => {
    mockAuth([UserRole.EXHIBITOR]);
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(screen.queryByText('Add person')).not.toBeInTheDocument();
    expect(screen.queryByText('Add show')).not.toBeInTheDocument();
    type('people');
    expect(screen.queryByText('People')).not.toBeInTheDocument();
  });

  it('secretary without PEOPLE_CREATE/SHOW_CREATE: browses people but cannot create people/shows', () => {
    mockAuth([UserRole.SECRETARY]);
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(screen.queryByText('Add person')).not.toBeInTheDocument();
    expect(screen.queryByText('Add show')).not.toBeInTheDocument();
    type('people');
    expect(screen.getByText('People')).toBeInTheDocument();
  });

  it('titles the people list "People", never "Users" (MYK9-2755)', () => {
    mockAuth([UserRole.SECRETARY]);
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    type('users');

    const row = screen.getByRole('option', { name: /^People/ });
    expect(row).toHaveTextContent('View all people');
    expect(screen.queryByText('Users')).not.toBeInTheDocument();
  });

  it('offers Home (the secretary dashboard) to a secretary or site admin, never to an exhibitor', () => {
    for (const [roles, expected] of [
      [[UserRole.SECRETARY], true],
      [[UserRole.SITE_ADMIN], true],
      [[UserRole.EXHIBITOR], false],
    ] as const) {
      mockAuth([...roles]);
      const { unmount } = render(<CommandPalette open onOpenChange={vi.fn()} />);
      type('home');
      expect(screen.queryByText('Home') !== null, roles.join()).toBe(expected);
      unmount();
    }
  });

  it('site admin: sees every gated surface', () => {
    // Add person follows people:create, the gate BrowsePeoplePage's own button uses; site
    // admins hold it (migration 140).
    mockAuth([UserRole.SITE_ADMIN], [PERMISSIONS.USER_READ, RBAC_PERMISSIONS.PEOPLE_CREATE]);
    render(<CommandPalette open onOpenChange={vi.fn()} />);

    expect(screen.getByText('Add person')).toBeInTheDocument();
    type('people');
    expect(screen.getByText('People')).toBeInTheDocument();
  });
});
