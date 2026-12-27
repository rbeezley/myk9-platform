import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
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
import { EMPTY_FAVORITES } from '@/features/command-menu/showToolFavorites';
import {
  readDeviceFavorites,
  resetFavoritesSyncForTests,
  useShowToolFavoritesStore,
} from '@/features/command-menu/showToolFavoritesStore';

const state = vi.hoisted(() => ({
  actions: [] as unknown[],
  userId: 'ann',
  online: false,
  account: vi.fn(),
}));

vi.mock('@/services/preferences/userPreferencesService', () => ({
  userPreferencesService: {
    loadPreferences: state.account,
    updatePreferences: vi.fn().mockResolvedValue(undefined),
  },
}));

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
      showDates: undefined,
      isShowToolsMenu: true,
    };
  },
}));

vi.mock('@/components/common/useCommandPaletteData', () => ({
  useCommandPaletteData: () => [],
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: state.userId },
    userWithRoles: { roles: ['secretary'] },
    hasRole: () => true,
    hasPermission: () => true,
  }),
}));

// Offline unless a test says otherwise; the store has its own sync test.
vi.mock('@/lib/networkUtils', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/networkUtils')>()),
  useOnlineStatus: () => state.online,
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

function Probe() {
  const { pathname } = useLocation();
  return <output data-testid="probe">{pathname}</output>;
}

function saveFavorites(userId: string, ids: string[]) {
  localStorage.setItem(
    `myk9-show-tool-favorites:${userId}`,
    JSON.stringify({ ids, changedAt: 1, pending: false, starredOnce: true })
  );
}

const star = (id: string) => screen.getByTestId(`launcher-action-${id}-star`);
const strip = () => screen.queryByTestId('header-action-group-my-tools');
const searchInput = () => screen.getByPlaceholderText(/search dogs, people, shows/i);
const favoriteButton = () => screen.getByTestId('launcher-favorite-button');

function renderLauncher() {
  const onOpenChange = vi.fn();
  const view = render(
    <>
      <CommandPalette open onOpenChange={onOpenChange} />
      <Probe />
    </>
  );
  const reopen = () => {
    view.rerender(
      <>
        <CommandPalette open={false} onOpenChange={onOpenChange} />
        <Probe />
      </>
    );
    view.rerender(
      <>
        <CommandPalette open onOpenChange={onOpenChange} />
        <Probe />
      </>
    );
  };
  return { onOpenChange, reopen };
}

beforeEach(() => {
  localStorage.clear();
  state.userId = 'ann';
  state.online = false;
  resetFavoritesSyncForTests();
  state.account.mockReset();
  useShowToolFavoritesStore.setState({ userId: null, favorites: EMPTY_FAVORITES });
  Element.prototype.scrollIntoView = vi.fn();
  showPage();
});

afterEach(() => {
  localStorage.clear();
  useShowToolFavoritesStore.setState({ userId: null, favorites: EMPTY_FAVORITES });
});

describe('My Tools in Show tools (MYK9-3255)', () => {
  it('shows the usual menu plus stars and a tip until the first star, with no strip', () => {
    renderLauncher();
    expect(strip()).toBeNull();
    expect(screen.getByTestId('launcher-tip')).toHaveTextContent(
      'Star a tool to keep it at the top.'
    );
    expect(star('show-tool-check-in-desk')).toHaveAttribute('data-starred', 'false');
    // Close the show is never a favorite.
    expect(screen.queryByTestId('launcher-action-show-close-out-star')).toBeNull();
  });

  it('stars without opening the tool or closing the menu, and confirms in words', () => {
    const { onOpenChange } = renderLauncher();
    fireEvent.click(star('show-tool-check-in-desk'));

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('probe')).toHaveTextContent('/');
    expect(star('show-tool-check-in-desk')).toHaveAttribute('data-starred', 'true');
    expect(screen.getByTestId('launcher-favorite-status')).toHaveTextContent(
      'Check-in desk added to My Tools'
    );
    expect(readDeviceFavorites('ann').ids).toEqual(['show-tool-check-in-desk']);
  });

  it('adds a new star to the strip on the next open, so nothing moves under the pointer', () => {
    const { reopen } = renderLauncher();
    fireEvent.click(star('show-tool-access-codes'));
    expect(strip()).toBeNull();

    reopen();
    expect(launcherRowLabels(strip() as HTMLElement)).toEqual(['Access codes']);
    expect(screen.queryByTestId('launcher-tip')).toBeNull();
    // The original row stays in its group, starred.
    expect(star('show-tool-access-codes')).toHaveAttribute('data-starred', 'true');
  });

  /** An account read that answers only when the test says so. */
  function slowAccount() {
    let answer: (ids: string[]) => void = () => {};
    state.online = true;
    state.account.mockReturnValue(
      new Promise(resolve => {
        answer = ids => resolve({ data: { showToolFavorites: { ids, changedAt: 5 } } });
      })
    );
    return (ids: string[]) => act(async () => answer(ids));
  }

  it('shows My Tools on the first open of a new device, once the account answers', async () => {
    const answer = slowAccount();
    renderLauncher();
    await waitFor(() => expect(state.account).toHaveBeenCalledWith('ann'));
    expect(strip()).toBeNull();

    await answer(['show-tool-access-codes']);
    await waitFor(() => expect(strip()).not.toBeNull());
    expect(launcherRowLabels(strip() as HTMLElement)).toEqual(['Access codes']);
  });

  it('does not move the menu for a tool starred before the account answers', async () => {
    const answer = slowAccount();
    renderLauncher();
    await waitFor(() => expect(state.account).toHaveBeenCalledWith('ann'));
    fireEvent.click(star('show-tool-check-in-desk'));

    await answer(['show-tool-access-codes']);
    await waitFor(() => expect(readDeviceFavorites('ann').pending).toBe(false));
    expect(strip()).toBeNull();
  });

  it('lists favorites in starred order, with the same badge, and starts the highlight there', async () => {
    saveFavorites('ann', ['show-tool-incident-log', 'show-tool-check-in-desk']);
    renderLauncher();

    const myTools = strip() as HTMLElement;
    expect(launcherRowLabels(myTools)).toEqual(['Incident log', 'Check-in desk']);
    expect(screen.getByTestId('launcher-my-tools-show-tool-incident-log-badge')).toHaveTextContent(
      '2 urgent'
    );
    await waitFor(() =>
      expect(screen.getByTestId('launcher-my-tools-show-tool-incident-log')).toHaveAttribute(
        'aria-selected',
        'true'
      )
    );
    expect(favoriteButton()).toHaveTextContent('Remove “Incident log” from My Tools');
  });

  it('opens the same place from My Tools as from the usual row', () => {
    saveFavorites('ann', ['show-tool-check-in-desk']);
    renderLauncher();
    fireEvent.click(screen.getByTestId('launcher-my-tools-show-tool-check-in-desk'));
    const original = (state.actions as AppAction[]).find(a => a.id === 'show-tool-check-in-desk');
    expect(screen.getByTestId('probe')).toHaveTextContent(original?.href?.split('?')[0] ?? '-');
  });

  it('removes a favorite at once and moves the highlight to the next one', async () => {
    saveFavorites('ann', ['show-tool-incident-log', 'show-tool-check-in-desk']);
    renderLauncher();
    await waitFor(() =>
      expect(screen.getByTestId('launcher-my-tools-show-tool-incident-log')).toHaveAttribute(
        'aria-selected',
        'true'
      )
    );
    fireEvent.click(screen.getByTestId('launcher-my-tools-show-tool-incident-log-star'));

    expect(launcherRowLabels(strip() as HTMLElement)).toEqual(['Check-in desk']);
    await waitFor(() =>
      expect(screen.getByTestId('launcher-my-tools-show-tool-check-in-desk')).toHaveAttribute(
        'aria-selected',
        'true'
      )
    );
  });

  it('moves the highlight to the one before when the last of several is removed', async () => {
    saveFavorites('ann', [
      'show-tool-incident-log',
      'show-tool-access-codes',
      'show-tool-check-in-desk',
    ]);
    renderLauncher();
    const copy = (id: string) => screen.getByTestId(`launcher-my-tools-${id}`);
    await waitFor(() =>
      expect(copy('show-tool-incident-log')).toHaveAttribute('aria-selected', 'true')
    );
    fireEvent.keyDown(searchInput(), { key: 'ArrowDown' });
    fireEvent.keyDown(searchInput(), { key: 'ArrowDown' });
    await waitFor(() =>
      expect(copy('show-tool-check-in-desk')).toHaveAttribute('aria-selected', 'true')
    );
    fireEvent.click(screen.getByTestId('launcher-my-tools-show-tool-check-in-desk-star'));
    // The one before, not the first of the list.
    await waitFor(() =>
      expect(copy('show-tool-access-codes')).toHaveAttribute('aria-selected', 'true')
    );
  });

  it('opens with a star another tab saved while this menu was closed', () => {
    const { reopen } = renderLauncher();
    expect(strip()).toBeNull();
    const saved = JSON.stringify({
      ids: ['show-tool-volunteers'],
      changedAt: Date.now() + 1000,
      pending: false,
      starredOnce: true,
    });
    localStorage.setItem('myk9-show-tool-favorites:ann', saved);
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'myk9-show-tool-favorites:ann', newValue: saved })
      );
    });
    reopen();
    expect(launcherRowLabels(strip() as HTMLElement)).toEqual(['Volunteers']);
  });

  it('moves the highlight to the tool in its group when the only favorite is removed', async () => {
    saveFavorites('ann', ['show-tool-access-codes']);
    renderLauncher();
    await waitFor(() =>
      expect(screen.getByTestId('launcher-my-tools-show-tool-access-codes')).toHaveAttribute(
        'aria-selected',
        'true'
      )
    );
    // Pressed on the tool's usual row while its My Tools copy is highlighted.
    fireEvent.click(star('show-tool-access-codes'));
    expect(strip()).toBeNull();
    await waitFor(() =>
      expect(screen.getByTestId('launcher-action-show-tool-access-codes')).toHaveAttribute(
        'aria-selected',
        'true'
      )
    );
    expect(favoriteButton()).toHaveTextContent('Add “Access codes” to My Tools');
  });

  it('a tool starred again before closing joins My Tools on the next open', () => {
    saveFavorites('ann', ['show-tool-check-in-desk', 'show-tool-access-codes']);
    const { reopen } = renderLauncher();
    fireEvent.click(star('show-tool-check-in-desk'));
    fireEvent.click(star('show-tool-check-in-desk'));
    expect(launcherRowLabels(strip() as HTMLElement)).toEqual(['Access codes']);
    reopen();
    expect(launcherRowLabels(strip() as HTMLElement)).toEqual(['Access codes', 'Check-in desk']);
  });

  it('removing the last favorite restores the usual menu', () => {
    saveFavorites('ann', ['show-tool-check-in-desk']);
    renderLauncher();
    fireEvent.click(screen.getByTestId('launcher-my-tools-show-tool-check-in-desk-star'));
    expect(strip()).toBeNull();
  });

  it('stars the highlighted tool with Alt+S and with the button beside search', async () => {
    saveFavorites('ann', ['show-tool-check-in-desk']);
    renderLauncher();
    await waitFor(() => expect(searchInput()).toHaveFocus());

    fireEvent.keyDown(searchInput(), { key: 'ß', code: 'KeyS', altKey: true });
    expect(readDeviceFavorites('ann').ids).toEqual([]);
    expect(screen.getByTestId('launcher-favorite-status')).toHaveTextContent(
      'Check-in desk removed from My Tools'
    );

    fireEvent.change(searchInput(), { target: { value: 'access' } });
    await waitFor(() =>
      expect(favoriteButton()).toHaveTextContent('Add “Access codes” to My Tools')
    );
    fireEvent.click(favoriteButton());
    expect(readDeviceFavorites('ann').ids).toEqual(['show-tool-access-codes']);
  });

  it('lists a starred tool once in search results, with its filled star', () => {
    saveFavorites('ann', ['show-tool-check-in-desk']);
    renderLauncher();
    fireEvent.change(searchInput(), { target: { value: 'check-in desk' } });

    expect(strip()).toBeNull();
    const results = screen.getByTestId('launcher-results');
    expect(within(results).getAllByText('Check-in desk')).toHaveLength(1);
    expect(star('show-tool-check-in-desk')).toHaveAttribute('data-starred', 'true');
  });

  it('hides a favorite her role cannot use here, and keeps it saved', () => {
    saveFavorites('ann', ['show-tool-volunteers', 'show-tool-check-in-desk']);
    showPage({ canOperateShow: false });
    renderLauncher();

    expect(launcherRowLabels(strip() as HTMLElement)).toEqual(['Check-in desk']);
    // The greyed row has no star, so it cannot be starred or unstarred here.
    expect(screen.queryByTestId('launcher-action-show-tool-volunteers-star')).toBeNull();
    expect(readDeviceFavorites('ann').ids).toEqual([
      'show-tool-volunteers',
      'show-tool-check-in-desk',
    ]);
  });

  it('shows each person only their own My Tools', () => {
    saveFavorites('ann', ['show-tool-check-in-desk']);
    state.userId = 'bea';
    renderLauncher();
    expect(strip()).toBeNull();
  });
});

describe('a row found by typing only (MYK9-3660)', () => {
  const searchOnly = () => {
    showPage();
    state.actions = (state.actions as AppAction[]).map(action =>
      action.id === 'show-tool-volunteers' ? { ...action, typedOnly: true as const } : action
    );
  };

  it('is out of the menu, found by typing, and joins My Tools when starred there', async () => {
    searchOnly();
    const { reopen } = renderLauncher();
    expect(screen.queryByTestId('launcher-action-show-tool-volunteers')).not.toBeInTheDocument();

    fireEvent.change(searchInput(), { target: { value: 'volunteers' } });
    fireEvent.click(star('show-tool-volunteers'));
    reopen();

    await waitFor(() => expect(strip()).not.toBeNull());
    expect(within(strip()!).getByText('Volunteers')).toBeInTheDocument();
  });

  it('sits in My Tools once starred', async () => {
    searchOnly();
    saveFavorites('ann', ['show-tool-volunteers']);
    renderLauncher();

    await waitFor(() => expect(strip()).not.toBeNull());
    expect(within(strip()!).getByText('Volunteers')).toBeInTheDocument();
  });
});
