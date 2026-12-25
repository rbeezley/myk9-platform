import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import AppHeader from '@/components/layout/AppHeader';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import { AppShellMobileNavProvider } from '@/components/layout/AppShellMobileNavProvider';
import { useRegisterAppShellMobileNav } from '@/components/layout/useAppShellMobileNav';

vi.mock('@/hooks/useTheme', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'test-user', email: 'test@example.com' },
    hasRole: () => false,
    signOut: vi.fn(),
    userWithRoles: null,
    getUserRoles: () => [],
  }),
}));

vi.mock('@/hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => ({ isOnline: true }),
}));

vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => ({ status: 'synced' }),
}));

vi.mock('@/hooks/useKeyboardShortcuts', () => ({
  useKeyboardShortcuts: vi.fn(),
  getShortcutDisplays: () => [],
}));

vi.mock('@/store/cartStore', () => ({
  useCartItemCount: () => 0,
  useCartStore: (selector: (s: { cart: unknown }) => unknown) => selector({ cart: null }),
}));

vi.mock('@/hooks/queries/useActiveCartItemCount', () => ({
  useActiveCartItemCount: () => 0,
}));

vi.mock('@/hooks/useExhibitorProfile', () => ({
  useExhibitorProfile: () => ({ profile: null }),
}));

vi.mock('@/components/common/CommandPalette', () => ({
  CommandPalette: () => null,
}));

vi.mock('@/components/common/KeyboardShortcutsOverlay', () => ({
  KeyboardShortcutsOverlay: () => null,
}));

vi.mock('@/components/common/AboutDialog', () => ({
  AboutDialog: () => null,
}));

vi.mock('@/components/askq/AskQPanel', () => ({
  AskQPanel: () => <div data-testid="askq-panel-host" />,
}));

vi.mock('@/components/layout/HeaderActions', () => ({
  // Covered by AppHeader.headerActions.test.tsx; stubbed here so this file's
  // narrow useAuthContext mock does not have to carry RBAC.
  HeaderActions: () => null,
}));

vi.mock('@/components/notifications/NotificationBell', () => ({
  NotificationBell: () => null,
}));

function mockMobileSidebarViewport(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('AppHeader AskQ integration', () => {
  beforeEach(() => {
    useAskQPanelStore.getState().close();
    mockMobileSidebarViewport(false);
  });

  it('renders the AskQ button in the header, labelled Help (MYK9-2764)', () => {
    render(<AppHeader />);
    const askQButton = screen.getByRole('button', { name: 'Help' });
    expect(askQButton).toHaveTextContent(/^Help$/);
    expect(askQButton).toBeInTheDocument();
    expect(askQButton).toHaveAttribute('title', 'Help');
    expect(askQButton).not.toHaveClass('hidden');
    // The circled question mark, not a speech bubble (MYK9-3561).
    expect(askQButton.querySelector('.lucide-circle-question-mark')).toBeInTheDocument();
  });

  it('does not emit the Base UI native button warning for the account menu trigger', () => {
    render(<AppHeader />);

    expect(console.error).not.toHaveBeenCalledWith(
      expect.stringContaining('A component that acts as a button was rendered as a native <button>')
    );
  });

  it('opens the panel when the AskQ button is clicked', async () => {
    const { user } = render(<AppHeader />);

    await user.click(screen.getByRole('button', { name: 'Help' }));

    // Synchronous store toggle with the panel already mounted: no lazy chunk
    // or network wait stands between the click and the panel (300ms criterion).
    expect(useAskQPanelStore.getState().isOpen).toBe(true);
    expect(screen.getByTestId('askq-panel-host')).toBeInTheDocument();
  });

  it('shows mobile navigation in the app bar when a sidebar registers it', async () => {
    mockMobileSidebarViewport(true);
    const openMobileNav = vi.fn();

    function RegisterMobileNav() {
      useRegisterAppShellMobileNav(openMobileNav, false);
      return null;
    }

    const { user } = render(
      <AppShellMobileNavProvider>
        <RegisterMobileNav />
        <AppHeader />
      </AppShellMobileNavProvider>
    );

    await user.click(screen.getByLabelText('Open navigation'));

    expect(openMobileNav).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText('Open navigation')).not.toBeInTheDocument();
  });

  it('hides mobile navigation in the app bar when the sidebar is already open', () => {
    mockMobileSidebarViewport(true);
    const openMobileNav = vi.fn();

    function RegisterOpenMobileNav() {
      useRegisterAppShellMobileNav(openMobileNav, true);
      return null;
    }

    render(
      <AppShellMobileNavProvider>
        <RegisterOpenMobileNav />
        <AppHeader />
      </AppShellMobileNavProvider>
    );

    expect(screen.queryByLabelText('Open navigation')).not.toBeInTheDocument();
  });

  it('hides mobile navigation in the app bar on desktop-width viewports', () => {
    mockMobileSidebarViewport(false);
    const openMobileNav = vi.fn();

    function RegisterDesktopNav() {
      useRegisterAppShellMobileNav(openMobileNav, false);
      return null;
    }

    render(
      <AppShellMobileNavProvider>
        <RegisterDesktopNav />
        <AppHeader />
      </AppShellMobileNavProvider>
    );

    expect(screen.queryByLabelText('Open navigation')).not.toBeInTheDocument();
  });
});
