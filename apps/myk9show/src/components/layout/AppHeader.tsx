import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from '@/hooks/useTheme';
import { useAuthContext } from '@/hooks/useAuthContext';
import { Search, ClipboardList, Menu, Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CommandPalette, type LauncherMode } from '@/components/common/CommandPalette';
import { shortcutHint } from '@/components/common/shortcutKeyLabels';
import { KeyboardShortcutsOverlay } from '@/components/common/KeyboardShortcutsOverlay';
import { useKeyboardShortcuts, getShortcutDisplays } from '@/hooks/useKeyboardShortcuts';
import { APP_SHORTCUTS, buildAppShortcuts } from '@/components/layout/appShortcuts';
import { useCartItemCount, useCartStore } from '@/store/cartStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useActiveCartItemCount } from '@/hooks/queries/useActiveCartItemCount';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';
import { AccountMenu } from '@/components/layout/AccountMenu';
import { AskQIcon } from '@/components/layout/AskQIcon';
import { AskQPanel } from '@/components/askq/AskQPanel';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { HeaderActions } from '@/components/layout/HeaderActions';
import { AddEntryShowPicker } from '@/features/actions/AddEntryShowPicker';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import { useAppShellMobileNav } from './useAppShellMobileNav';
import { useIsGuestLanding } from './useIsGuestLanding';

const MOBILE_SIDEBAR_QUERY = '(max-width: 767px)';

const LAUNCHER_KEYS = APP_SHORTCUTS.find(shortcut => shortcut.id === 'command-palette')?.keys ?? '';

function useIsMobileSidebarViewport() {
  const [isMobileSidebarViewport, setIsMobileSidebarViewport] = useState(() =>
    typeof window === 'undefined' || !window.matchMedia
      ? false
      : window.matchMedia(MOBILE_SIDEBAR_QUERY).matches
  );

  useEffect(() => {
    if (!window.matchMedia) return;

    const mediaQuery = window.matchMedia(MOBILE_SIDEBAR_QUERY);
    const updateViewport = () => setIsMobileSidebarViewport(mediaQuery.matches);

    updateViewport();
    mediaQuery.addEventListener('change', updateViewport);
    return () => mediaQuery.removeEventListener('change', updateViewport);
  }, []);

  return isMobileSidebarViewport;
}

const AppHeader: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const updateSettings = useSettingsStore(state => state.updateSettings);
  const { user } = useAuthContext();
  const navigate = useNavigate();
  const location = useLocation();
  const { isMobileNavOpen, openMobileNav } = useAppShellMobileNav();
  const isMobileSidebarViewport = useIsMobileSidebarViewport();
  // The marketing landing renders its own editorial sticky header
  // (LandingHeader). Suppressing this global app bar on `/` for guests
  // avoids two stacked headers.
  const isGuestLanding = useIsGuestLanding();
  const isOnboardingRoute =
    location.pathname === '/onboarding' || location.pathname.startsWith('/onboarding/');
  // At-show ringside is a full-screen judge view on a phone (mirrors myK9Q's
  // standalone ringside). Suppress this global app bar so it doesn't eat
  // vertical space above the ringside page's own header.
  const isAtShow = location.pathname === '/at-show' || location.pathname.startsWith('/at-show/');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [launcherMode, setLauncherMode] = useState<LauncherMode>('search');
  // "⌘K" on a Mac, "Ctrl K" elsewhere (MYK9-2755).
  const launcherHint = useMemo(() => shortcutHint(LAUNCHER_KEYS), []);
  const [shortcutsOverlayOpen, setShortcutsOverlayOpen] = useState(false);
  const storeCartItemCount = useCartItemCount();
  const { toggle: toggleAskQ } = useAskQPanelStore();

  // exhibitor-ux-remediation (cart-integrity): the cart badge only reflected
  // whatever the in-memory store happened to hold, which stayed empty
  // everywhere except /cart itself (the only place that hydrated it) — so a
  // cart drafted in a prior session was invisible on every other page.
  //
  // The badge is now driven by a READ-ONLY count query that never writes the
  // shared cart store. An earlier version had the header call `loadActiveCart`
  // (a store write); even route-guarded, an in-flight unscoped load started on
  // an ordinary route could resolve after the registration wizard's
  // show-scoped `loadCart`/`createCart` and overwrite the show-specific cart,
  // sending later `addItem` calls to the wrong cart (Codex review PR #1217).
  // When the store genuinely owns the cart (on /cart and in the registration
  // wizard, where it's loaded and updates optimistically) we prefer its count;
  // everywhere else the read-only query supplies the badge.
  const { profile: exhibitorProfile } = useExhibitorProfile();
  const storeCartLoaded = useCartStore(state => state.cart != null);
  const queryCartItemCount = useActiveCartItemCount(exhibitorProfile?.id);
  const cartItemCount = storeCartLoaded ? storeCartItemCount : queryCartItemCount;

  const handleGuestThemeToggle = () => {
    // The boot script and OS-change listener read this device setting.
    // Keep it aligned with ThemeContext, as the account Appearance selector does.
    updateSettings({ theme: theme === 'dark' ? 'light' : 'dark' });
    toggleTheme();
  };

  // The Search box and Ctrl K open the launcher with the cursor in its search field; the Actions
  // button opens the same launcher on this page's actions (MYK9-2754).
  const openCommandPalette = useCallback(() => {
    setLauncherMode('search');
    setCommandPaletteOpen(true);
  }, []);
  const openActionsLauncher = useCallback(() => {
    setLauncherMode('browse');
    setCommandPaletteOpen(true);
  }, []);
  // Shared by the `?` keyboard shortcut and the palette footer's
  // "All shortcuts" button — closes the palette (if open) first so only one
  // dialog is ever shown at once.
  const openShortcutsOverlay = useCallback(() => {
    setCommandPaletteOpen(false);
    setShortcutsOverlayOpen(true);
  }, []);

  // Central keyboard shortcuts — independent of nav UI. Bound from the
  // canonical shortcut table (appShortcuts.ts) so the palette's badges and
  // the shortcuts overlay can never advertise a shortcut that isn't actually
  // registered here.
  const shortcuts = useMemo(
    () =>
      buildAppShortcuts(
        { openCommandPalette, openShortcutsOverlay, navigate },
        { isOnboardingRoute }
      ),
    [isOnboardingRoute, navigate, openCommandPalette, openShortcutsOverlay]
  );

  useKeyboardShortcuts(shortcuts);
  const shortcutDisplays = useMemo(() => getShortcutDisplays(shortcuts), [shortcuts]);

  if (isGuestLanding) return null;
  if (isAtShow) return null;

  return (
    <nav className="fixed top-[var(--pwa-banner-height,0px)] left-0 right-0 z-50 border-b bg-background text-foreground border-border h-[var(--app-header-height,3rem)] shadow-[var(--shadow-header)]">
      <div className="px-1 min-[400px]:px-4 sm:px-6 h-full">
        <div className="flex items-center justify-between h-full">
          {/* Left: Mobile navigation + logo */}
          <div className="flex min-w-0 items-center gap-0 sm:gap-2">
            {user &&
              !isOnboardingRoute &&
              openMobileNav &&
              isMobileSidebarViewport &&
              !isMobileNavOpen && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={openMobileNav}
                  className="md:hidden -ml-1 min-[400px]:-ml-2 min-h-11 min-w-11 rounded-lg p-2"
                  aria-label="Open navigation"
                >
                  <Menu className="h-5 w-5" />
                </Button>
              )}
            <Link
              to="/"
              aria-label="myK9Show home"
              className={`flex min-h-11 min-w-0 items-center gap-2 ${
                cartItemCount > 0 ? 'max-[359px]:hidden' : ''
              }`}
            >
              <img
                src="/brand-mark-28.png"
                srcSet="/brand-mark-28.png 1x, /brand-mark-56.png 2x, /brand-mark-84.png 3x"
                alt=""
                aria-hidden="true"
                width="28"
                height="28"
                className="block min-[360px]:hidden sm:block h-7 w-7 shrink-0 object-contain dark:brightness-150 dark:saturate-50"
              />
              <span className="max-[359px]:hidden truncate text-base sm:text-lg font-bold text-foreground tracking-tight">
                myK9Show
              </span>
            </Link>
          </div>

          {/* Center: Search (desktop) */}
          {user && !isOnboardingRoute && (
            <div className="hidden md:flex items-center">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openCommandPalette()}
                className="text-primary hover:bg-primary/10 flex min-h-11 items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 transition-colors hover:bg-muted/80"
              >
                <Search className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="text-sm text-muted-foreground">Search...</span>
                <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-xs font-mono bg-background/50 rounded border text-muted-foreground">
                  {launcherHint}
                </kbd>
              </Button>
            </div>
          )}

          {/* Tighten gaps on small phones so a populated cart still leaves room
              for the wordmark without shrinking the 44px controls. */}
          <div className="flex items-center gap-0 min-[400px]:gap-1">
            {user ? (
              <>
                {/* Mobile Search */}
                {!isOnboardingRoute && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={openCommandPalette}
                    className="min-h-11 min-w-11 p-2 md:hidden"
                    aria-label="Search"
                  >
                    <Search className="h-4 w-4" />
                  </Button>
                )}

                {/* Actions: opens the one launcher on this page's actions (MYK9-630,
                    MYK9-2754), always immediately left of the bell, at every width. */}
                {!isOnboardingRoute && (
                  <HeaderActions
                    onOpen={openActionsLauncher}
                    open={commandPaletteOpen && launcherMode === 'browse'}
                  />
                )}

                {/* Notifications */}
                {!isOnboardingRoute && <NotificationBell />}

                {/* Cart Icon */}
                {!isOnboardingRoute && cartItemCount > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => navigate('/cart')}
                    className="relative min-h-11 min-w-11 p-2"
                    aria-label="Entry in progress"
                  >
                    <ClipboardList className="h-4 w-4" />
                    <span className="absolute -top-0.5 -right-0.5 h-4 w-4 rounded-full bg-primary text-primary-foreground text-[10px] font-medium flex items-center justify-center">
                      {cartItemCount > 9 ? '9+' : cartItemCount}
                    </span>
                  </Button>
                )}

                {/* Theme Toggle — desktop only. On phones the four icon
                    buttons left the wordmark 75px of the 114px it needs and
                    it rendered as "myK9S…"; the labeled Appearance item in
                    AccountMenuContent covers phone widths with the same
                    handler, matching how AskQ is already split. */}
                {!isOnboardingRoute && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={toggleTheme}
                    className="hidden md:flex min-h-11 min-w-11 rounded-lg p-2"
                    aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                  >
                    {theme === 'dark' ? (
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        fill="currentColor"
                        viewBox="0 0 24 24"
                        className="w-4 h-4"
                      >
                        <path d="M21 12.79A9 9 0 0112.79 3a1 1 0 00-1.06 1.28A7 7 0 1019.72 13.85a1 1 0 001.28-1.06z" />
                      </svg>
                    ) : (
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        fill="currentColor"
                        viewBox="0 0 24 24"
                        className="w-4 h-4"
                      >
                        <circle cx="12" cy="12" r="5" />
                        <g stroke="currentColor" strokeWidth="2">
                          <line x1="12" y1="1" x2="12" y2="3" />
                          <line x1="12" y1="21" x2="12" y2="23" />
                          <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                          <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                          <line x1="1" y1="12" x2="3" y2="12" />
                          <line x1="21" y1="12" x2="23" y2="12" />
                          <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                          <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                        </g>
                      </svg>
                    )}
                  </Button>
                )}

                {/* Ask for help (AskQ) — desktop only below md; the labeled item in
                    AccountMenuContent covers phone widths with the same handler. */}
                {!isOnboardingRoute && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={toggleAskQ}
                    className="hidden md:flex min-h-11 min-w-11 rounded-lg p-2"
                    aria-label="Ask for help"
                    title="Ask for help (AskQ)"
                  >
                    <AskQIcon className="h-4 w-4" />
                  </Button>
                )}

                {/* Account access lives in the sidebar on desktop. Routes
                    without a registered sidebar keep this trigger at every
                    width so Account and Sign out are never stranded. */}
                <AccountMenu variant="header" {...(openMobileNav && { className: 'md:hidden' })} />
              </>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleGuestThemeToggle}
                  className="min-h-11 min-w-11 rounded-lg p-2"
                  aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                >
                  {theme === 'dark' ? (
                    <Moon className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Sun className="h-4 w-4" aria-hidden="true" />
                  )}
                </Button>
                {/* size="touch", and via Button rather than a hand-rolled
                    <Link>. These measured 36px on 7 routes: `px-3 py-1.5`
                    around 14px text lands well under the 44px floor
                    docs/INTENT.md § 3 sets for every screen, and being outside
                    the Button variants meant no shared fix could ever reach
                    them (MYK9-277).

                    The old sign-in classes also carried both `text-primary`
                    and `text-foreground`; whichever won was down to stylesheet
                    order, not intent. `ghost` states it once. */}
                <Button asChild variant="ghost" size="touch">
                  <Link to="/sign-in">Sign In</Link>
                </Button>
                {/* MYK9-1857: "Create account" is wider than the old "Sign Up" and squeezed the
                    wordmark at phone widths (header-wordmark-fits). Phones reach account
                    creation from the Sign In page, which links to it. */}
                <Button asChild size="touch" className="hidden sm:inline-flex">
                  <Link to="/sign-up">Create account</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* The launcher: Actions, Search and Ctrl K all open it */}
      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        mode={launcherMode}
        onShowShortcuts={openShortcutsOverlay}
      />

      {/* Keyboard Shortcuts Overlay */}
      <KeyboardShortcutsOverlay
        open={shortcutsOverlayOpen}
        onOpenChange={setShortcutsOverlayOpen}
        shortcuts={shortcutDisplays}
      />

      {/* Opened by Add Entry from the Actions menu or the palette */}
      {user && <AddEntryShowPicker />}

      <AskQPanel />
    </nav>
  );
};

export default AppHeader;
